import { randomUUID, createPublicKey } from 'node:crypto'
import * as serverRepository from '@/repositories/server.repository'
import * as domainRepository from '@/repositories/domain.repository'
import * as inboxRepository from '@/repositories/inbox.repository'
import * as clientRepository from '@/repositories/client.repository'
import {
  provisionMailbox,
  deprovisionMailbox,
  ensureMailboxProvisioningCommands,
  describeMailboxCommandLookup,
} from '@/services/provision.service'
import {
  provisionDomain as provisionDomainDns,
  deprovisionDomain as deprovisionDomainDns,
} from '@/services/dns-provision.service'
import {
  ensureHetznerMailFirewallForIp,
  publishPlatformARecord,
  setHetznerReverseDnsForIp,
  updatePorkbunDomainNameservers,
} from '@/services/infrastructure.service'
import {
  MAIL_HEALTH_SCRIPT,
  MAIL_SERVER_PACKAGES,
  buildMailSecurityScript,
} from '@/services/mail-server-bootstrap'
import { resolveMailServerNameservers } from '@/services/nameserver-topology'
import * as reputationRepository from '@/repositories/reputation.repository'
import { createLog } from '@/repositories/log.repository'
import {
  addIpBlacklistCheck,
  addSmartleadInboxRegistration,
  addSmartleadMailboxSync,
} from '@/queues'
import { execSsh } from '@/integrations/ssh.integration'
import { decryptInboxCredentials } from '@/lib/inbox-credentials'
import {
  provisionMailboxAuth,
  deprovisionMailboxAuth,
} from '@/services/mailbox-auth.service'
import * as powerdns from '@/integrations/powerdns.integration'
import { config } from '@/config'
import {
  CreateServerRequest,
  UpdateServerRequest,
  CreateDomainRequest,
  UpdateDomainRequest,
  CreateInboxRequest,
  UpdateInboxRequest,
  BulkDomainOperationRequest,
  BulkImportDomainsRequest,
  BulkImportInboxesRequest,
  BulkRegisterSmartleadRequest,
  ExportSmartleadCsvRequest,
  BootstrapExistingServerRequest,
} from '@shared/types/src/requests/servers'
import { isDedicatedMailServerNameserverHost } from '@shared/types'
import * as smtpSendService from '@/services/smtp-send.service'
import * as uniboxService from '@/services/unibox.service'
import * as smartleadIntegration from '@/integrations/smartlead.integration'
import * as smartleadSyncService from '@/services/smartlead-sync.service'
import * as settingsService from '@/services/settings.service'
import { logServerConnection } from '@/services/log.service'
import logger from '@/lib/logger'
import nodemailer from 'nodemailer'
import { ImapFlow } from 'imapflow'
import { createSocket } from 'dgram'
import dns from 'dns/promises'
import { parse } from 'csv-parse/sync'
import type { RegisterSmartleadInboxesEvent } from '@/types/queues'
import type { ProvisionResult as DomainProvisionResult } from '@/services/dns-provision.service'
import type { InsertDBLog } from '@shared/types/src'

type CsvRow = Record<string, string>

type CsvImportStatus = 'created' | 'skipped' | 'failed'

type LocalPartSchema =
  | 'first'
  | 'firstlast'
  | 'first.last'
  | 'first_last'
  | 'f.last'
  | 'firstl'

type ParsedImportRow = {
  rowNumber: number
  row: Record<string, unknown>
}

type ParsedSshConfig = {
  host?: string
  port?: number
  username?: string
  pdnsApiKey?: string
  dnsAuthority?: 'shared' | 'local'
  nameservers?: Array<{ host: string; ip?: string; ipv6?: string }>
  mailboxAddCommand?: string
  mailboxRemoveCommand?: string
}

export interface ServerProvisioningTestStep {
  step:
    | 'ssh'
    | 'sudo'
    | 'mailbox_add_script'
    | 'mailbox_remove_script'
    | 'mail_health'
    | 'powerdns'
    | 'authoritative_dns'
  success: boolean
  detail?: string
  error?: string
}

export interface ServerProvisioningTestResult {
  success: boolean
  target: {
    host: string
    port: number
  }
  nameservers: Array<{ host: string; ip?: string; ipv6?: string }>
  steps: ServerProvisioningTestStep[]
}

export interface ServerBootstrapStep {
  step:
    | 'ssh'
    | 'sudo'
    | 'platform_dns'
    | 'reverse_dns'
    | 'mail_firewall'
    | 'mail_bootstrap'
    | 'provisioning_test'
  success: boolean
  detail?: string
  error?: string
}

export interface ServerBootstrapResult {
  success: boolean
  target: {
    host: string
    port: number
  }
  steps: ServerBootstrapStep[]
  server?: Awaited<ReturnType<typeof serverRepository.findById>>
  provisioning?: ServerProvisioningTestResult
}

export interface ServerMailHealthResult {
  success: boolean
  healthy: boolean
  target: {
    host: string
    port: number
  }
  exitCode?: number
  health?: unknown
  raw?: string
  error?: string
}

interface LocalSmtpProbeResult {
  success: boolean
  target: {
    host: string
    port: number
  }
  detail?: string
  error?: string
}

interface ServerSmtpProbeOverSshResult {
  success: boolean
  target: {
    host: string
    port: number
    username?: string
  }
  host?: string
  port: number
  secure: boolean
  attempts?: Array<{ host: string; error?: string }>
  latencyMs?: number
  tlsEstablished?: boolean
  authAdvertised?: boolean
  detail?: string
  error?: string
}

interface InboxConnectionProbeResult {
  success: boolean
  latencyMs?: number
  error?: string
  /**
   * Which vantage point produced this result. 'direct' is a probe from the
   * backend itself; 'ssh' is a probe run on the mail server because the
   * backend's egress to submission ports is blocked.
   */
  via?: 'direct' | 'ssh'
  /**
   * 'unknown' means the probe could not be carried out at all — not that the
   * mailbox is broken. Collapsing the two is what let a blocked egress port
   * read as 360 failing mailboxes. Callers must not treat unknown as failed
   * without saying so.
   */
  state?: 'ok' | 'failed' | 'unknown'
  checkedAt?: string
}

type InboxRecord = NonNullable<
  Awaited<ReturnType<typeof inboxRepository.findById>>
>
type ServerRecord = NonNullable<
  Awaited<ReturnType<typeof serverRepository.findById>>
>
type DomainRecord = NonNullable<
  Awaited<ReturnType<typeof domainRepository.findById>>
>
type ClientRecord = Awaited<ReturnType<typeof clientRepository.findAll>>[number]

type DnsLookupError = Error & {
  code?: string
  hostname?: string
  syscall?: string
}

const DNS_VERIFICATION_RETRY_DELAYS_MS = [
  15_000, 30_000, 60_000, 120_000, 300_000,
]
const scheduledDnsVerificationRetries = new Map<
  string,
  ReturnType<typeof setTimeout>
>()

type DnsAuthRecordStatus = {
  verified: boolean
  record?: string
  error?: string
  code?: string
  query?: string
  checkedAt: string
  selector?: string
}

type DnsDelegationStatus = {
  verified: boolean
  nameservers?: string[]
  expectedNameservers?: string[]
  error?: string
  code?: string
  checkedAt: string
}

type DomainDnsVerificationStatus = {
  spf: DnsAuthRecordStatus
  dkim: DnsAuthRecordStatus
  dmarc: DnsAuthRecordStatus
  delegation: DnsDelegationStatus
  publicDnsVerified: boolean
  publicDnsCheckedAt: string
}

type DomainInboxActivationState = 'ready' | 'pending' | 'failed'

type DomainInboxActivationStatus = {
  state: DomainInboxActivationState
  detail?: string
}

interface ResolvedImapCredentials {
  host: string
  port: number
  user: string
  password: string
  secure: boolean
}

export interface BulkDomainImportResult {
  rowNumber: number
  domain?: string
  serverId?: string
  status: CsvImportStatus
  detail: string
  provisioning?: DomainProvisionResult
  inboxes?: {
    created: number
    skipped: number
    failed: number
    results: BulkInboxImportResult[]
  }
}

export interface BulkInboxImportResult {
  rowNumber: number
  email?: string
  status: CsvImportStatus
  detail: string
  provisioning?: InboxProvisioningResult
  connectionTest?: {
    smtp: InboxConnectionProbeResult
    imap: InboxConnectionProbeResult
  }
}

export interface BulkInboxImportDomainResult {
  domain: string
  status: 'created' | 'skipped' | 'failed'
  detail: string
  publicDnsVerified?: boolean
  dnsRecords?: DomainProvisionResult['dnsRecords']
  dnsSteps?: DomainProvisionResult['steps']
  inboxes?: {
    created: number
    skipped: number
    failed: number
    emails: string[]
    results: BulkInboxImportResult[]
  }
}

export interface BulkInboxImportSummary {
  success: boolean
  domains: {
    created: number
    skipped: number
    failed: number
  }
  inboxes: {
    created: number
    skipped: number
    failed: number
  }
  results: BulkInboxImportDomainResult[]
}

export type BulkInboxImportJobStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'

export interface BulkInboxImportJob {
  id: string
  organizationId: string
  serverId?: string
  clientId?: string
  status: BulkInboxImportJobStatus
  createdAt: string
  updatedAt: string
  startedAt?: string
  completedAt?: string
  totalDomains: number
  plannedInboxes: number
  completedDomains: number
  activeDomains: string[]
  summary: BulkInboxImportSummary
  error?: string
}

export interface BulkSmartleadRegistrationResult {
  inboxId: string
  email?: string
  status: 'registered' | 'failed'
  detail: string
  smartleadAccountId?: number
}

export interface QueuedBulkSmartleadRegistrationResult {
  inboxId: string
  email?: string
  status: 'queued' | 'failed'
  detail: string
}

type SmartleadRegistrationSyncStatus =
  | 'queued'
  | 'syncing'
  | 'synced'
  | 'failed'

const PROVISIONING_PLACEHOLDER_PASSWORD = '__provisioning__'
const SMARTLEAD_CSV_HEADERS = [
  'from_name',
  'from_email',
  'user_name',
  'password',
  'smtp_host',
  'smtp_port',
  'imap_host',
  'imap_port',
  'max_email_per_day',
  'custom_tracking_url',
  'warmup_enabled',
  'total_warmup_per_day',
  'daily_rampup',
  'reply_rate_percentage',
  'bcc',
  'signature',
  'different_reply_to_address',
  'imap_user_name',
  'imap_password',
] as const
const SMARTLEAD_CSV_DEFAULT_MAX_EMAIL_PER_DAY = 50
const SMARTLEAD_CSV_DEFAULT_TOTAL_WARMUP_PER_DAY = 15
const SMARTLEAD_CSV_DEFAULT_DAILY_RAMP_UP = 5
const SMARTLEAD_CSV_DEFAULT_REPLY_RATE_PERCENTAGE = 30
const INITIAL_MANAGED_PROVISIONING_WINDOW_MS = 30 * 60 * 1000
const BULK_INBOX_IMPORT_JOB_CONCURRENCY = 3
const BULK_INBOX_IMPORT_JOB_RETENTION_MS = 24 * 60 * 60 * 1000
const SMARTLEAD_CSV_EXPORT_PREFLIGHT_CONCURRENCY = 4

const bulkInboxImportJobs = new Map<string, BulkInboxImportJob>()

function parseObject<T>(value: unknown): T | null {
  if (!value) return null
  if (typeof value === 'string') {
    return JSON.parse(value) as T
  }
  if (typeof value === 'object') {
    return value as T
  }
  return null
}

function parseRecordObject(value: unknown): Record<string, unknown> {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {}
    } catch {
      return {}
    }
  }
  return typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function buildSmartleadRegistrationSyncState(
  previousSync: Record<string, unknown>,
  runId: string,
  status: SmartleadRegistrationSyncStatus,
  overrides: Record<string, unknown> = {},
) {
  return {
    ...previousSync,
    source: 'manual',
    runId,
    status,
    updatedAt: new Date().toISOString(),
    ...overrides,
  }
}

async function patchInboxSmartleadStats(
  inbox: Pick<InboxRecord, 'id' | 'organizationId' | 'stats'>,
  patch: Record<string, unknown>,
) {
  const currentStats = parseRecordObject(inbox.stats)
  const currentSmartlead = parseRecordObject(currentStats.smartlead)
  const nextStats = {
    ...currentStats,
    smartlead: {
      ...currentSmartlead,
      ...patch,
    },
  }

  await inboxRepository.update(inbox.organizationId, inbox.id, {
    stats: nextStats,
  })

  inbox.stats = nextStats
}

async function setInboxSmartleadRegistrationState(
  inbox: Pick<InboxRecord, 'id' | 'organizationId' | 'stats'>,
  runId: string,
  status: SmartleadRegistrationSyncStatus,
  overrides: Record<string, unknown> = {},
) {
  const currentStats = parseRecordObject(inbox.stats)
  const currentSmartlead = parseRecordObject(currentStats.smartlead)
  const previousSync = parseRecordObject(currentSmartlead.sync)

  await patchInboxSmartleadStats(inbox, {
    sync: buildSmartleadRegistrationSyncState(
      previousSync,
      runId,
      status,
      overrides,
    ),
  })
}

function getStoredRequestForwardingPrimaryDomain(
  dnsRecords: Record<string, unknown>,
): string | undefined {
  const forwarding = dnsRecords.urlForwarding
  if (!forwarding || typeof forwarding !== 'object') return undefined

  const record = forwarding as { source?: unknown; target?: unknown }
  if (record.source !== 'request' || typeof record.target !== 'string') {
    return undefined
  }

  return record.target
}

function parseSshConfig(value: unknown): ParsedSshConfig | null {
  return parseObject<ParsedSshConfig>(value)
}

function summarizeNameservers(value: unknown, hostname?: string | null) {
  const sshConfig = parseSshConfig(value)
  const nameservers =
    hostname && hostname.trim()
      ? (resolveMailServerNameservers(hostname, null, sshConfig?.nameservers) ??
        [])
      : (sshConfig?.nameservers ?? [])
  if (nameservers.length === 0) {
    return config.powerdns.nameservers.length > 0
      ? config.powerdns.nameservers.join(', ')
      : 'Platform defaults'
  }
  return nameservers.map((nameserver) => nameserver.host).join(', ')
}

function normalizeNameserverHost(value: string) {
  return value.trim().toLowerCase().replace(/\.+$/, '')
}

function uniqueNameserverHosts(values: Array<string | null | undefined>) {
  return Array.from(
    new Set(
      values
        .map((value) => (typeof value === 'string' ? value : undefined))
        .filter(Boolean)
        .map((value) => normalizeNameserverHost(value!)),
    ),
  )
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function hasDedicatedServerNameservers(nameservers: string[]) {
  if (nameservers.length === 0) return false

  return nameservers.every((host) =>
    isDedicatedMailServerNameserverHost(host, config.platformDns.zone),
  )
}

function serverUsesLocalAuthoritativeDns(
  server:
    | Pick<ServerRecord, 'hostname' | 'ipAddress' | 'sshConfig'>
    | { hostname: string; ipAddress?: string | null; sshConfig?: unknown },
) {
  const sshConfig = parseSshConfig(server.sshConfig)

  if (sshConfig?.dnsAuthority === 'local') return true
  if (sshConfig?.dnsAuthority === 'shared') return false

  const nameservers =
    resolveMailServerNameservers(
      server.hostname,
      server.ipAddress ?? null,
      sshConfig?.nameservers,
    ) ?? []

  return hasDedicatedServerNameservers(
    uniqueNameserverHosts(nameservers.map((nameserver) => nameserver.host)),
  )
}

function getStoredDomainNameserverHosts(domain: {
  dnsRecords?: unknown
  dnsStatus?: unknown
}) {
  const dnsRecords = parseRecordObject(domain.dnsRecords)
  const recordNameservers = Array.isArray(dnsRecords.nameservers)
    ? dnsRecords.nameservers
    : []
  const storedNameservers = recordNameservers
    .map((nameserver) =>
      nameserver &&
      typeof nameserver === 'object' &&
      typeof (nameserver as { host?: unknown }).host === 'string'
        ? (nameserver as { host: string }).host
        : undefined,
    )
    .filter(Boolean) as string[]

  if (storedNameservers.length > 0) {
    return uniqueNameserverHosts(storedNameservers)
  }

  const dnsStatus = parseRecordObject(domain.dnsStatus)
  const delegation = getNestedStatus(dnsStatus.delegation)
  const expectedNameservers = Array.isArray(delegation.expectedNameservers)
    ? delegation.expectedNameservers
    : []

  return uniqueNameserverHosts(
    expectedNameservers.filter(
      (nameserver): nameserver is string => typeof nameserver === 'string',
    ),
  )
}

function resolveExpectedServerNameservers(
  server?: Pick<ServerRecord, 'hostname' | 'ipAddress' | 'sshConfig'> | null,
) {
  if (!server) return []

  const sshConfig = parseSshConfig(server.sshConfig)
  const nameservers =
    resolveMailServerNameservers(
      server.hostname,
      server.ipAddress ?? null,
      sshConfig?.nameservers,
    ) ?? []

  return uniqueNameserverHosts(nameservers.map((nameserver) => nameserver.host))
}

function resolveExpectedDomainNameservers(
  domain: { dnsRecords?: unknown; dnsStatus?: unknown },
  server?: Pick<ServerRecord, 'hostname' | 'ipAddress' | 'sshConfig'> | null,
) {
  const storedNameservers = getStoredDomainNameserverHosts(domain)
  if (storedNameservers.length > 0) return storedNameservers
  return resolveExpectedServerNameservers(server)
}

const DNS_PROBE_TIMEOUT_MS = 3000

const DNS_RCODE_LABELS: Record<number, string> = {
  0: 'NOERROR',
  1: 'FORMERR',
  2: 'SERVFAIL',
  3: 'NXDOMAIN',
  4: 'NOTIMP',
  5: 'REFUSED',
}

type NameserverProbeTarget = {
  target: string
  labels: string[]
}

type DnsProbeResult = {
  target: string
  address?: string
  success: boolean
  detail?: string
  error?: string
}

function buildDnsProbeQuery() {
  const id = Math.floor(Math.random() * 0xffff)
  const message = Buffer.alloc(17)

  message.writeUInt16BE(id, 0)
  message.writeUInt16BE(0, 2)
  message.writeUInt16BE(1, 4)
  message.writeUInt16BE(0, 6)
  message.writeUInt16BE(0, 8)
  message.writeUInt16BE(0, 10)
  message.writeUInt8(0, 12)
  message.writeUInt16BE(6, 13)
  message.writeUInt16BE(1, 15)

  return { id, message }
}

function describeDnsProbeResponse(message: Buffer) {
  const rcode = message.readUInt16BE(2) & 0x000f
  return DNS_RCODE_LABELS[rcode] ?? `RCODE ${rcode}`
}

async function probeUdpDnsPort(
  target: string,
  timeoutMs = DNS_PROBE_TIMEOUT_MS,
): Promise<DnsProbeResult> {
  let lookup: Awaited<ReturnType<typeof dns.lookup>>
  try {
    lookup = await dns.lookup(target)
  } catch (error) {
    return {
      target,
      success: false,
      error: `Could not resolve ${target}: ${
        error instanceof Error ? error.message : 'lookup failed'
      }`,
    }
  }

  const { id, message } = buildDnsProbeQuery()

  return new Promise((resolve) => {
    const socket = createSocket(lookup.family === 6 ? 'udp6' : 'udp4')
    let settled = false
    let timeout: NodeJS.Timeout | undefined

    const finish = (result: DnsProbeResult) => {
      if (settled) return
      settled = true
      if (timeout) clearTimeout(timeout)
      try {
        socket.close()
      } catch {
        // Socket may already be closed after an early send error.
      }
      resolve(result)
    }

    timeout = setTimeout(() => {
      finish({
        target,
        address: lookup.address,
        success: false,
        error: `No UDP DNS response from ${lookup.address}:53 within ${timeoutMs}ms`,
      })
    }, timeoutMs)

    socket.once('message', (response) => {
      if (response.length < 4) {
        finish({
          target,
          address: lookup.address,
          success: false,
          error: `Malformed DNS response from ${lookup.address}:53`,
        })
        return
      }

      const responseId = response.readUInt16BE(0)
      if (responseId !== id) return

      finish({
        target,
        address: lookup.address,
        success: true,
        detail: `UDP 53 answered from ${lookup.address} (${describeDnsProbeResponse(
          response,
        )})`,
      })
    })

    socket.once('error', (error) => {
      finish({
        target,
        address: lookup.address,
        success: false,
        error: `UDP DNS probe failed for ${lookup.address}:53: ${error.message}`,
      })
    })

    socket.send(message, 53, lookup.address, (error) => {
      if (!error) return
      finish({
        target,
        address: lookup.address,
        success: false,
        error: `UDP DNS probe failed for ${lookup.address}:53: ${error.message}`,
      })
    })
  })
}

function getNameserverProbeTargets(
  nameservers: Array<{ host: string; ip?: string; ipv6?: string }>,
) {
  const targets = new Map<string, NameserverProbeTarget>()

  for (const nameserver of nameservers) {
    const host = nameserver.host.trim()
    const addresses = [nameserver.ip, nameserver.ipv6]
      .map((ip) => ip?.trim())
      .filter((ip): ip is string => Boolean(ip))
    const probeTargets = addresses.length > 0 ? addresses : [host]

    for (const target of probeTargets) {
      if (!host || !target) continue
      const label = target === host ? host : `${host} (${target})`
      const existing = targets.get(target)
      if (existing) {
        existing.labels.push(label)
      } else {
        targets.set(target, { target, labels: [label] })
      }
    }
  }

  return [...targets.values()]
}

async function checkAdvertisedNameserverReachability(
  nameservers: Array<{ host: string; ip?: string; ipv6?: string }>,
): Promise<ServerProvisioningTestStep | null> {
  const targets = getNameserverProbeTargets(nameservers)
  if (targets.length === 0) return null

  const probes = await Promise.all(
    targets.map(async (probeTarget) => ({
      probeTarget,
      result: await probeUdpDnsPort(probeTarget.target),
    })),
  )
  const failures = probes.filter(({ result }) => !result.success)

  if (failures.length > 0) {
    return {
      step: 'authoritative_dns',
      success: false,
      error: `${failures
        .map(
          ({ probeTarget, result }) =>
            `${probeTarget.labels.join(', ')}: ${
              result.error ?? 'DNS probe failed'
            }`,
        )
        .join(
          '; ',
        )}. Open inbound UDP/TCP 53 and confirm PowerDNS listens on the public interface.`,
    }
  }

  return {
    step: 'authoritative_dns',
    success: true,
    detail: probes
      .map(
        ({ probeTarget, result }) =>
          `${probeTarget.labels.join(', ')}: ${
            result.detail ?? `UDP 53 answered from ${result.address}`
          }`,
      )
      .join('; '),
  }
}

async function checkServerAuthoritativeDnsForProvisioning(
  organizationId: string,
  serverId: string,
): Promise<DomainProvisionResult['steps'][number] | null> {
  const server = await serverRepository.findById(organizationId, serverId)
  if (!server) return null

  const sshConfig = parseSshConfig(server.sshConfig)
  const nameservers =
    resolveMailServerNameservers(
      server.hostname,
      server.ipAddress,
      sshConfig?.nameservers,
    ) ??
    (config.powerdns.nameservers.length > 0
      ? config.powerdns.nameservers.map((host) => ({ host }))
      : [])

  return checkAdvertisedNameserverReachability(nameservers)
}

async function updateRegistrarNameserversForProvisioning(
  organizationId: string,
  domainName: string,
  nameservers: Array<{ host: string }>,
): Promise<DomainProvisionResult['steps'][number] | null> {
  const hosts = uniqueNameserverHosts(
    nameservers.map((nameserver) => nameserver.host),
  )
  if (hosts.length === 0) return null

  try {
    const result = await updatePorkbunDomainNameservers(
      organizationId,
      domainName,
      hosts,
    )
    return {
      step: 'registrar_nameservers',
      success: true,
      detail: `Porkbun registrar nameservers updated to ${result.nameservers.join(', ')}`,
    }
  } catch (error) {
    return {
      step: 'registrar_nameservers',
      success: false,
      error:
        error instanceof Error
          ? error.message
          : 'Porkbun nameserver update failed',
    }
  }
}

function getStringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function getNumberValue(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return fallback
}

function getBooleanValue(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function formatProvisioningStepFailure(step: Record<string, unknown>) {
  const stepName = getStringValue(step.step) ?? 'provisioning'
  const target = getStringValue(step.target)
  const message =
    getStringValue(step.error) ?? getStringValue(step.detail) ?? 'failed'

  return target
    ? `${target}: ${stepName}: ${message}`
    : `${stepName}: ${message}`
}

function getFailedProvisioningStepDetails(stepsValue: unknown) {
  if (!Array.isArray(stepsValue)) return []

  return stepsValue
    .filter(
      (step): step is Record<string, unknown> =>
        Boolean(step) && typeof step === 'object' && !Array.isArray(step),
    )
    .filter((step) => step.success === false)
    .map(formatProvisioningStepFailure)
}

function describeProvisioningFailure(provisioning?: DomainProvisionResult) {
  if (!provisioning || provisioning.success) return undefined

  const failures = getFailedProvisioningStepDetails(provisioning.steps)
  return failures.length > 0
    ? failures.join('; ')
    : 'DNS provisioning did not complete'
}

function getNestedStatus(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function isDomainPublicDnsVerified(domain: { dnsStatus?: unknown }) {
  const dnsStatus = parseRecordObject(domain.dnsStatus)
  const delegation = getNestedStatus(dnsStatus.delegation)
  const delegationSatisfied =
    Object.keys(delegation).length === 0 || delegation.verified === true

  return Boolean(
    delegationSatisfied &&
      getNestedStatus(dnsStatus.spf).verified === true &&
      getNestedStatus(dnsStatus.dkim).verified === true &&
      getNestedStatus(dnsStatus.dmarc).verified === true,
  )
}

function domainDnsVerificationRetryKey(
  organizationId: string,
  domainId: string,
) {
  return `${organizationId}:${domainId}`
}

function scheduleDomainDnsVerificationRetry(
  organizationId: string,
  domainId: string,
  domainName: string,
  attempt = 0,
  delayMs?: number,
) {
  const key = domainDnsVerificationRetryKey(organizationId, domainId)
  if (scheduledDnsVerificationRetries.has(key)) return
  if (attempt >= DNS_VERIFICATION_RETRY_DELAYS_MS.length) return

  const delay =
    delayMs ?? DNS_VERIFICATION_RETRY_DELAYS_MS[Math.max(attempt, 0)]
  const timeout = setTimeout(async () => {
    scheduledDnsVerificationRetries.delete(key)

    try {
      const verifiedDomain = await verifyDomainDns(organizationId, domainId)
      if (verifiedDomain && isDomainPublicDnsVerified(verifiedDomain)) {
        logger.info(
          {
            organizationId,
            domainId,
            domain: domainName,
            attempt: Math.max(attempt, 0) + 1,
          },
          'Background DNS verification succeeded',
        )
        return
      }
    } catch (error) {
      logger.warn(
        { error, organizationId, domainId, domain: domainName },
        'Background DNS verification attempt failed',
      )
    }

    scheduleDomainDnsVerificationRetry(
      organizationId,
      domainId,
      domainName,
      attempt < 0 ? 0 : attempt + 1,
    )
  }, delay)

  timeout.unref?.()
  scheduledDnsVerificationRetries.set(key, timeout)
}

async function refreshDomainDnsStatusAfterProvisioning(
  organizationId: string,
  domainId: string,
  domainName: string,
) {
  try {
    const verifiedDomain = await verifyDomainDns(organizationId, domainId)
    if (verifiedDomain && isDomainPublicDnsVerified(verifiedDomain)) return
  } catch (error) {
    logger.warn(
      { error, organizationId, domainId, domain: domainName },
      'Immediate post-provision DNS verification failed',
    )
  }

  scheduleDomainDnsVerificationRetry(organizationId, domainId, domainName)
}

function schedulePendingDomainDnsStatusRefreshes(
  organizationId: string,
  domains: Array<{
    id: string
    name: string
    dnsStatus?: unknown
    verifiedAt?: unknown
  }>,
) {
  domains.forEach((domain, index) => {
    if (isDomainPublicDnsVerified(domain)) return

    scheduleDomainDnsVerificationRetry(
      organizationId,
      domain.id,
      domain.name,
      -1,
      Math.min(1_000 + index * 250, 15_000),
    )
  })
}

function getStoredDomainProvisioningFailure(domain: { dnsStatus?: unknown }) {
  const dnsStatus = parseRecordObject(domain.dnsStatus)
  const provisionError = getStringValue(dnsStatus.provisionError)
  const failedSteps = getFailedProvisioningStepDetails(dnsStatus.provisionSteps)

  if (provisionError) return provisionError
  if (failedSteps.length > 0) return failedSteps.join('; ')
  if (dnsStatus.provisioned === false)
    return 'DNS provisioning did not complete'

  return undefined
}

function getDomainProvisioningBlockReason(
  domain: { dnsStatus?: unknown },
  provisioning?: DomainProvisionResult,
) {
  const provisioningFailure = describeProvisioningFailure(provisioning)
  if (provisioningFailure) return provisioningFailure

  const storedFailure = getStoredDomainProvisioningFailure(domain)
  if (storedFailure && !isDomainPublicDnsVerified(domain)) {
    return storedFailure
  }

  return undefined
}

function summarizePublicDnsFailure(domain: { dnsStatus?: unknown }) {
  const dnsStatus = parseRecordObject(domain.dnsStatus)
  const messages: string[] = []

  const delegation = getNestedStatus(dnsStatus.delegation)
  const delegationError =
    getStringValue(delegation.error) ?? getStringValue(delegation.code)
  if (delegation.verified === false && delegationError) {
    return `Delegation: ${delegationError}`
  }

  for (const key of ['spf', 'dkim', 'dmarc'] as const) {
    const record = getNestedStatus(dnsStatus[key])
    const error = getStringValue(record.error) ?? getStringValue(record.code)
    if (record.verified === false && error) {
      messages.push(`${key.toUpperCase()}: ${error}`)
    }
  }

  const provisioningFailure = getStoredDomainProvisioningFailure(domain)
  if (provisioningFailure) messages.push(`Provisioning: ${provisioningFailure}`)

  return messages.join('; ')
}

function describeDomainInboxActivationPending(
  domain: { dnsRecords?: unknown; dnsStatus?: unknown },
  server?: Pick<ServerRecord, 'hostname' | 'ipAddress' | 'sshConfig'> | null,
) {
  const nameservers = resolveExpectedDomainNameservers(domain, server)
  const nameserverInstruction =
    nameservers.length > 0
      ? `Waiting for registrar nameserver delegation to ${nameservers.join(', ')}.`
      : 'Waiting for registrar nameserver delegation and public DNS propagation.'
  const publicDnsDetail = summarizePublicDnsFailure(domain)

  if (!publicDnsDetail) return nameserverInstruction
  if (publicDnsDetail.startsWith('Delegation:')) {
    return `${nameserverInstruction} ${publicDnsDetail}`
  }

  return `${nameserverInstruction} ${publicDnsDetail}`
}

function getDomainInboxActivationStatus(
  domain: { dnsRecords?: unknown; dnsStatus?: unknown },
  server?: Pick<ServerRecord, 'hostname' | 'ipAddress' | 'sshConfig'> | null,
  provisioning?: DomainProvisionResult,
): DomainInboxActivationStatus {
  const provisioningFailure = getDomainProvisioningBlockReason(
    domain,
    provisioning,
  )
  if (provisioningFailure) {
    return {
      state: 'failed',
      detail: provisioningFailure,
    }
  }

  if (isDomainPublicDnsVerified(domain)) {
    return { state: 'ready' }
  }

  return {
    state: 'pending',
    detail: describeDomainInboxActivationPending(domain, server),
  }
}

function shouldRefreshDomainProvisioning(
  domain: { dnsRecords?: unknown; dnsStatus?: unknown },
  server?: Pick<ServerRecord, 'hostname' | 'ipAddress' | 'sshConfig'> | null,
) {
  const dnsRecords = parseRecordObject(domain.dnsRecords)
  const dnsStatus = parseRecordObject(domain.dnsStatus)
  const hasNameservers =
    Array.isArray(dnsRecords.nameservers) && dnsRecords.nameservers.length > 0

  if (dnsStatus.provisioned !== true || !hasNameservers) {
    return true
  }

  return Boolean(
    server &&
      serverUsesLocalAuthoritativeDns(server) &&
      !isDomainPublicDnsVerified(domain),
  )
}

async function ensureDomainDnsReadyForSmartlead(
  organizationId: string,
  domainId: string,
) {
  let domain = await domainRepository.findById(organizationId, domainId)
  if (!domain) {
    throw new Error('Domain not found for inbox')
  }

  try {
    domain = (await verifyDomainDns(organizationId, domainId)) ?? domain
  } catch (error) {
    throw new Error(
      `Domain DNS verification failed before Smartlead registration for ${domain.name}: ${
        error instanceof Error ? error.message : 'verification failed'
      }`,
    )
  }

  if (!isDomainPublicDnsVerified(domain)) {
    const detail = summarizePublicDnsFailure(domain)
    throw new Error(
      `Domain DNS is not publicly verified for ${domain.name}; Smartlead registration skipped.${
        detail
          ? ` ${detail}`
          : ' Verify DNS before pushing this inbox to Smartlead.'
      }`,
    )
  }
}

function resolveImapCredentials(
  inbox: InboxRecord,
  server: ServerRecord,
): ResolvedImapCredentials {
  // Inbox credentials are encrypted at rest; unwrap before use.
  const inboxImap = parseObject<Record<string, unknown>>(
    decryptInboxCredentials(inbox.imapCredentials),
  )
  const serverImap = parseObject<Record<string, unknown>>(server.imapConfig)
  const serverSmtp = parseObject<Record<string, unknown>>(server.smtpConfig)

  const host =
    getStringValue(inboxImap?.host) ??
    getStringValue(serverImap?.host) ??
    getStringValue(serverSmtp?.host) ??
    server.hostname
  const port = getNumberValue(inboxImap?.port ?? serverImap?.port, 993)
  const secure = getBooleanValue(
    inboxImap?.tls ??
      inboxImap?.secure ??
      serverImap?.tls ??
      serverImap?.secure,
    true,
  )

  const inboxUser =
    getStringValue(inboxImap?.username) ?? getStringValue(inboxImap?.user)
  const inboxPass =
    getStringValue(inboxImap?.password) ?? getStringValue(inboxImap?.pass)

  if (inboxUser && inboxPass) {
    return {
      host,
      port,
      user: inboxUser,
      password: inboxPass,
      secure,
    }
  }

  const masterUser = getStringValue(serverImap?.username)
  const masterPass = getStringValue(serverImap?.password)
  if (masterUser && masterPass) {
    return {
      host,
      port,
      user: `${inbox.email}*${masterUser}`,
      password: masterPass,
      secure,
    }
  }

  throw new Error('IMAP credentials are not configured for this inbox')
}

function resolveSmartleadAccountConnection(
  inbox: InboxRecord,
  server: ServerRecord,
) {
  const resolvedInbox = smtpSendService.mergeInboxWithServer(
    inbox as Parameters<typeof smtpSendService.mergeInboxWithServer>[0],
    server,
  )
  // Smartlead needs the real password, so decrypt at this boundary.
  const smtpCredentials = parseRecordObject(
    decryptInboxCredentials(resolvedInbox.smtpCredentials),
  )
  const smtpPort = getNumberValue(smtpCredentials.port, 587)
  const smtpSecure = getBooleanValue(smtpCredentials.secure, smtpPort === 465)
  const smtpHost = getStringValue(smtpCredentials.host)
  const smtpUsername =
    getStringValue(smtpCredentials.username) ??
    getStringValue(smtpCredentials.user)
  const smtpPassword =
    getStringValue(smtpCredentials.password) ??
    getStringValue(smtpCredentials.pass)

  if (!smtpHost) {
    throw new Error('SMTP host is missing for this inbox server')
  }

  if (!smtpUsername || !smtpPassword) {
    throw new Error('SMTP credentials are missing for this inbox')
  }

  let imapCredentials: ResolvedImapCredentials
  try {
    imapCredentials = resolveImapCredentials(inbox, server)
  } catch {
    throw new Error(
      'IMAP credentials are missing for this inbox. Re-run mailbox provisioning or configure IMAP before pushing to Smartlead.',
    )
  }

  return {
    smtp: {
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      username: smtpUsername,
      password: smtpPassword,
    },
    imap: {
      host: imapCredentials.host,
      port: imapCredentials.port,
      secure: imapCredentials.secure,
      username: imapCredentials.user,
      password: imapCredentials.password,
    },
  }
}

function escapeCsvCell(value: string | number | boolean) {
  return `"${String(value).replace(/"/g, '""')}"`
}

function buildSmartleadCsvRow(inbox: InboxRecord, server: ServerRecord) {
  const { smtp, imap } = resolveSmartleadAccountConnection(inbox, server)
  const warmupConfig = parseObject<Record<string, unknown>>(inbox.warmupConfig)
  const smartleadWarmupEnabled =
    getBooleanValue(warmupConfig?.enabled, false) &&
    (((warmupConfig?.provider as string | undefined) ?? 'seed_pool') ===
      'smartlead' ||
      typeof warmupConfig?.smartleadAccountId === 'number')
  const usesDifferentImap =
    imap.username !== smtp.username || imap.password !== smtp.password
  const totalWarmupPerDay = smartleadWarmupEnabled
    ? getNumberValue(
        warmupConfig?.totalWarmupPerDay,
        SMARTLEAD_CSV_DEFAULT_TOTAL_WARMUP_PER_DAY,
      )
    : ''
  const dailyRampUp = smartleadWarmupEnabled
    ? getNumberValue(
        warmupConfig?.dailyRampUp,
        SMARTLEAD_CSV_DEFAULT_DAILY_RAMP_UP,
      )
    : ''
  const replyRatePercent = smartleadWarmupEnabled
    ? getNumberValue(
        warmupConfig?.replyRatePercent,
        SMARTLEAD_CSV_DEFAULT_REPLY_RATE_PERCENTAGE,
      )
    : ''

  return [
    inbox.displayName,
    inbox.email,
    smtp.username,
    smtp.password,
    smtp.host,
    smtp.port,
    imap.host,
    imap.port,
    SMARTLEAD_CSV_DEFAULT_MAX_EMAIL_PER_DAY,
    '',
    smartleadWarmupEnabled ? 'TRUE' : 'FALSE',
    totalWarmupPerDay,
    dailyRampUp,
    replyRatePercent,
    '',
    '',
    '',
    usesDifferentImap ? imap.username : '',
    usesDifferentImap ? imap.password : '',
  ] as const
}

type SmartleadCsvExportReadyInbox = {
  inbox: InboxRecord
  server: ServerRecord
  repaired: boolean
}

function formatInboxConnectionProbeFailures(result: {
  smtp: InboxConnectionProbeResult
  imap: InboxConnectionProbeResult
}) {
  const describe = (
    protocol: string,
    probe: InboxConnectionProbeResult,
  ): string | undefined => {
    if (probe.success) return undefined
    // Say plainly that the check could not run. Reporting "authentication
    // failed" for an unverifiable mailbox sends operators after the wrong bug.
    const prefix =
      probe.state === 'unknown' ? `${protocol} could not be verified` : protocol
    return `${prefix}: ${probe.error ?? 'authentication failed'}`
  }

  const failures = [
    describe('SMTP', result.smtp),
    describe('IMAP', result.imap),
  ].filter(Boolean)

  return failures.length ? failures.join('; ') : undefined
}

function assertInboxConnectionReadyForExport(
  inbox: InboxRecord,
  result: {
    smtp: InboxConnectionProbeResult
    imap: InboxConnectionProbeResult
  },
) {
  const failure = formatInboxConnectionProbeFailures(result)
  if (failure) {
    throw new Error(`${inbox.email}: ${failure}`)
  }
}

async function getInboxAndServerForSmartleadExport(
  organizationId: string,
  inboxId: string,
) {
  const inbox = await inboxRepository.findById(organizationId, inboxId)
  if (!inbox) {
    throw new Error(`Inbox not found for export: ${inboxId}`)
  }

  const server = await serverRepository.findById(organizationId, inbox.serverId)
  if (!server) {
    throw new Error(`Server not found for inbox ${inbox.email}`)
  }

  return { inbox, server }
}

async function ensureInboxReadyForSmartleadCsvExport(
  organizationId: string,
  inboxId: string,
  repairBeforeExport: boolean,
): Promise<SmartleadCsvExportReadyInbox> {
  let { inbox, server } = await getInboxAndServerForSmartleadExport(
    organizationId,
    inboxId,
  )

  const initialTest = await testInboxConnection(organizationId, inbox.id)
  if (initialTest.smtp.success && initialTest.imap.success) {
    server =
      (await serverRepository.findById(organizationId, inbox.serverId)) ??
      server
    return { inbox, server, repaired: false }
  }

  if (!repairBeforeExport) {
    assertInboxConnectionReadyForExport(inbox, initialTest)
  }

  logger.warn(
    {
      inboxId: inbox.id,
      email: inbox.email,
      failure: formatInboxConnectionProbeFailures(initialTest),
    },
    'Smartlead CSV export preflight failed; repairing mailbox credentials',
  )

  const smtpCredentials = parseRecordObject(
    decryptInboxCredentials(inbox.smtpCredentials),
  )
  const imapCredentials = parseRecordObject(
    decryptInboxCredentials(inbox.imapCredentials),
  )
  const smtpUsername = getStringValue(smtpCredentials.username)
  const smtpPassword = getStringValue(smtpCredentials.password)
  const imapUsername = getStringValue(imapCredentials.username)
  const imapPassword = getStringValue(imapCredentials.password)

  const provisioning = await completeInboxProvisioning(inbox.id, {
    organizationId,
    serverId: inbox.serverId,
    email: inbox.email,
    ...(smtpUsername && smtpPassword
      ? { smtpCredentials: { username: smtpUsername, password: smtpPassword } }
      : {}),
    ...(imapUsername && imapPassword
      ? { imapCredentials: { username: imapUsername, password: imapPassword } }
      : {}),
  })

  if (!provisioning.success) {
    throw new Error(
      `${inbox.email}: credential repair failed: ${
        provisioning.error ?? 'mailbox provisioning failed'
      }`,
    )
  }

  const refreshed = await getInboxAndServerForSmartleadExport(
    organizationId,
    inbox.id,
  )
  inbox = refreshed.inbox
  server = refreshed.server

  const repairedTest = await testInboxConnection(organizationId, inbox.id)
  assertInboxConnectionReadyForExport(inbox, repairedTest)

  return { inbox, server, repaired: true }
}

async function testImapConnection(
  inbox: InboxRecord,
  server: ServerRecord,
): Promise<InboxConnectionProbeResult> {
  const startTime = Date.now()
  let client: ImapFlow | null = null

  try {
    const credentials = resolveImapCredentials(inbox, server)
    client = new ImapFlow({
      host: credentials.host,
      port: credentials.port,
      secure: credentials.secure,
      auth: {
        user: credentials.user,
        pass: credentials.password,
      },
      tls: {
        rejectUnauthorized: false,
      },
      logger: false,
    })

    await client.connect()
    await client.mailboxOpen('INBOX')
    await client.logout()

    return {
      success: true,
      latencyMs: Date.now() - startTime,
    }
  } catch (error) {
    if (client) {
      await client.logout().catch(() => undefined)
    }

    return {
      success: false,
      error: error instanceof Error ? error.message : 'IMAP connection failed',
      latencyMs: Date.now() - startTime,
    }
  }
}

function isAuthConnectionError(error: string | undefined) {
  if (!error) return false
  const normalized = error.toLowerCase()
  return [
    'auth',
    'authentication',
    'credential',
    'login',
    'password',
    'username',
    'invalid user',
  ].some((needle) => normalized.includes(needle))
}

async function syncInboxConnectionIssues(
  organizationId: string,
  inboxId: string,
  result: {
    smtp: InboxConnectionProbeResult
    imap: InboxConnectionProbeResult
  },
) {
  const issueTypesToResolve = ['connection_failed', 'auth_error']
  const failures = [
    { protocol: 'SMTP', result: result.smtp },
    { protocol: 'IMAP', result: result.imap },
  ].filter((probe) => !probe.result.success)

  if (failures.length === 0) {
    await inboxRepository.resolveIssuesByType(
      organizationId,
      inboxId,
      issueTypesToResolve,
    )
    return
  }

  const authFailures = failures.filter((failure) =>
    isAuthConnectionError(failure.result.error),
  )
  const transportFailures = failures.filter(
    (failure) => !isAuthConnectionError(failure.result.error),
  )

  if (authFailures.length > 0) {
    await inboxRepository.upsertIssue({
      organizationId,
      inboxId,
      type: 'auth_error',
      severity: 'error',
      message: authFailures
        .map(
          (failure) =>
            `${failure.protocol} authentication failed: ${failure.result.error}`,
        )
        .join(' | '),
      details: result,
    })
  } else {
    await inboxRepository.resolveIssuesByType(organizationId, inboxId, [
      'auth_error',
    ])
  }

  if (transportFailures.length > 0) {
    await inboxRepository.upsertIssue({
      organizationId,
      inboxId,
      type: 'connection_failed',
      severity: 'warning',
      message: transportFailures
        .map(
          (failure) =>
            `${failure.protocol} connection failed: ${failure.result.error}`,
        )
        .join(' | '),
      details: result,
    })
  } else {
    await inboxRepository.resolveIssuesByType(organizationId, inboxId, [
      'connection_failed',
    ])
  }
}

/**
 * Flag a mailbox whose server-side provisioning failed after the inbox row was
 * already created. Best-effort: never throws, since callers are fire-and-forget.
 */
async function recordInboxProvisioningFailure(
  organizationId: string,
  inboxId: string,
  email: string,
  error?: string,
) {
  try {
    await inboxRepository.upsertIssue({
      organizationId,
      inboxId,
      type: 'provisioning_failed',
      severity: 'error',
      message: `Mailbox provisioning failed on the mail server: ${
        error ?? 'unknown error'
      }. The mailbox exists in SMTP INFRA but not on the server, so sending will fail until it is repaired.`,
      details: { email, error },
    })
  } catch (issueError) {
    logger.warn(
      { err: issueError, inboxId, email },
      'Failed to record mailbox provisioning issue',
    )
  }
}

function isSmtpReachabilityError(message: string) {
  const normalized = message.toLowerCase()
  return [
    'timeout',
    'timed out',
    'etimedout',
    'econnrefused',
    'ehostunreach',
    'enetunreach',
    'esocket',
    'greeting never received',
  ].some((needle) => normalized.includes(needle))
}

const SMTP_STATUS_ERROR_PREFIX = 'SMTP connection failed'
const SMTP_STATUS_WARNING_PREFIX =
  'Provisioning ready, but backend SMTP is not reachable'

function formatSmtpStatusError(errorMessage: string) {
  return `${SMTP_STATUS_ERROR_PREFIX}: ${errorMessage}`
}

function formatSmtpStatusWarning(errorMessage: string) {
  return `${SMTP_STATUS_WARNING_PREFIX}: ${errorMessage}. Open/allow the configured SMTP submission port before sending mail through this server.`
}

function hasUnresolvedSmtpStatus(
  server: NonNullable<Awaited<ReturnType<typeof serverRepository.findById>>>,
) {
  const errorMessage =
    typeof server.errorMessage === 'string' ? server.errorMessage : ''

  return (
    server.status === 'warning' ||
    errorMessage.startsWith(SMTP_STATUS_ERROR_PREFIX) ||
    errorMessage.startsWith(SMTP_STATUS_WARNING_PREFIX)
  )
}

function isInitialManagedProvisioningWindow(server: ServerRecord) {
  const provider =
    typeof server.provider === 'string' ? server.provider.toLowerCase() : ''
  if (provider !== 'hetzner' && provider !== 'vultr') return false

  const createdAt =
    server.createdAt instanceof Date
      ? server.createdAt.getTime()
      : new Date(server.createdAt).getTime()
  if (!Number.isFinite(createdAt)) return false

  return Date.now() - createdAt <= INITIAL_MANAGED_PROVISIONING_WINDOW_MS
}

function isTransientSshProvisioningError(error?: string) {
  const normalized = (error ?? '').toLowerCase()
  return [
    'econnrefused',
    'connection refused',
    'timed out',
    'timeout',
    'etimedout',
    'ehostunreach',
    'enetunreach',
    'no route to host',
    'network is unreachable',
  ].some((needle) => normalized.includes(needle))
}

function shouldKeepInitialProvisioningChecking(
  server: ServerRecord,
  result: ServerProvisioningTestResult,
) {
  if (result.success || !isInitialManagedProvisioningWindow(server)) {
    return false
  }

  const sshStep = result.steps.find((step) => step.step === 'ssh')
  return Boolean(
    sshStep &&
      !sshStep.success &&
      isTransientSshProvisioningError(sshStep.error),
  )
}

async function probeLocalSmtpListener(
  server: NonNullable<Awaited<ReturnType<typeof serverRepository.findById>>>,
  port: number,
): Promise<LocalSmtpProbeResult | null> {
  if (!config.ssh.provisionPrivateKey) {
    return null
  }

  const sshConfig = parseSshConfig(server.sshConfig)
  const target = {
    host: sshConfig?.host ?? server.ipAddress ?? server.hostname,
    port: sshConfig?.port ?? 22,
    username: sshConfig?.username,
  }
  const command = `
if command -v ss >/dev/null 2>&1; then
  ss -H -ltn 2>/dev/null | awk '{print $4}' | grep -E '(^|[.:])${port}$' >/dev/null
elif command -v netstat >/dev/null 2>&1; then
  netstat -ltn 2>/dev/null | awk '{print $4}' | grep -E '(^|[.:])${port}$' >/dev/null
elif command -v nc >/dev/null 2>&1; then
  nc -z 127.0.0.1 ${port} >/dev/null 2>&1
else
  timeout 3 bash -c '</dev/tcp/127.0.0.1/${port}' >/dev/null 2>&1
fi
`.trim()

  try {
    const result = await execSsh(target, command)
    if (result.code === 0) {
      return {
        success: true,
        target,
        detail: `SMTP listener is reachable locally on port ${port}`,
      }
    }

    return {
      success: false,
      target,
      error:
        result.stderr ||
        result.stdout ||
        `No local SMTP listener detected on port ${port}`,
    }
  } catch (error) {
    return {
      success: false,
      target,
      error:
        error instanceof Error
          ? error.message
          : 'Local SMTP listener probe failed',
    }
  }
}

const SSH_SERVER_SMTP_REACHABILITY_SCRIPT = `
import json
import smtplib
import ssl
import sys
import time

with open(sys.argv[1]) as handle:
    cfg = json.load(handle)

hosts = cfg["hosts"]
port = int(cfg["port"])
secure = bool(cfg.get("secure"))
require_starttls = bool(cfg.get("requireStarttls"))
timeout = float(cfg.get("timeoutSeconds", 15))

context = ssl.create_default_context()
context.check_hostname = False
context.verify_mode = ssl.CERT_NONE

started = time.time()
result = {
    "success": False,
    "port": port,
    "secure": secure,
    "attempts": [],
}

for host in hosts:
    client = None
    attempt = {"host": host}
    try:
        if secure:
            client = smtplib.SMTP_SSL(host, port, timeout=timeout, context=context)
            result["tlsEstablished"] = True
        else:
            client = smtplib.SMTP(host, port, timeout=timeout)

        client.ehlo()
        if not secure:
            if client.has_extn("starttls"):
                client.starttls(context=context)
                result["tlsEstablished"] = True
                client.ehlo()
            elif require_starttls:
                raise RuntimeError("STARTTLS not advertised")
            else:
                result["tlsEstablished"] = False

        result["success"] = True
        result["host"] = host
        result["authAdvertised"] = client.has_extn("auth")
        result["detail"] = "SMTP submission probe succeeded from the mail server via SSH"
        result["attempts"].append(attempt)
        break
    except Exception as exc:
        attempt["error"] = "{}: {}".format(type(exc).__name__, exc)
        result["attempts"].append(attempt)
    finally:
        if client is not None:
            try:
                client.quit()
            except Exception:
                pass

if not result["success"]:
    errors = ["{}: {}".format(item["host"], item.get("error", "failed")) for item in result["attempts"]]
    result["error"] = "SMTP submission probe failed from the mail server" + (" (tested: " + " | ".join(errors) + ")" if errors else "")

result["latencyMs"] = int((time.time() - started) * 1000)
print(json.dumps(result))
`.trim()

async function probeServerSmtpOverSsh(
  server: ServerRecord,
  options: {
    hosts: string[]
    port: number
    secure: boolean
  },
): Promise<ServerSmtpProbeOverSshResult | null> {
  if (!config.ssh.provisionPrivateKey || options.hosts.length === 0) {
    return null
  }

  const sshConfig = parseSshConfig(server.sshConfig)
  const target = {
    host: sshConfig?.host ?? server.ipAddress ?? server.hostname,
    port: sshConfig?.port ?? 22,
    username: sshConfig?.username,
  }
  const payload = JSON.stringify({
    hosts: options.hosts,
    port: options.port,
    secure: options.secure,
    requireStarttls: !options.secure && options.port === 587,
    timeoutSeconds: Math.ceil(config.smtp.connectionTimeout / 1000),
  })
  const command = `
set -eu
probe_input=$(mktemp)
probe_script=$(mktemp)
chmod 600 "$probe_input"
trap 'rm -f "$probe_input" "$probe_script"' EXIT
cat > "$probe_input" <<'SMTPINFRA_SERVER_PROBE_INPUT'
${payload}
SMTPINFRA_SERVER_PROBE_INPUT
cat > "$probe_script" <<'SMTPINFRA_SERVER_PROBE_SCRIPT'
${SSH_SERVER_SMTP_REACHABILITY_SCRIPT}
SMTPINFRA_SERVER_PROBE_SCRIPT
python3 "$probe_script" "$probe_input"
`.trim()

  try {
    const result = await execSsh(target, command)
    const parsed = JSON.parse(result.stdout) as {
      success?: boolean
      host?: string
      attempts?: Array<{ host: string; error?: string }>
      latencyMs?: number
      tlsEstablished?: boolean
      authAdvertised?: boolean
      detail?: string
      error?: string
    }

    return {
      success: Boolean(parsed.success),
      target,
      host: parsed.host,
      port: options.port,
      secure: options.secure,
      attempts: parsed.attempts,
      latencyMs: parsed.latencyMs,
      tlsEstablished: parsed.tlsEstablished,
      authAdvertised: parsed.authAdvertised,
      detail: parsed.detail,
      error: parsed.success
        ? undefined
        : (parsed.error ?? 'SMTP submission probe failed from the mail server'),
    }
  } catch (error) {
    logger.warn(
      {
        serverId: server.id,
        hosts: options.hosts,
        port: options.port,
        err: error,
      },
      'SSH server SMTP reachability probe failed',
    )
    return null
  }
}

/**
 * Full SMTP submission probe (TCP + TLS + SASL AUTH) executed *on the mail
 * server itself* over SSH.
 *
 * The backend runs on a host that blocks outbound submission ports (Railway
 * blocks 25/465/587), so probing from here reports a connection timeout for
 * every mailbox even when submission is perfectly healthy. Running the probe
 * from the mail server against its own *public* SMTP hostname still validates
 * DNS resolution, public port reachability, TLS and the mailbox credentials —
 * only the backend's own egress is taken out of the picture.
 */
const SSH_SMTP_PROBE_SCRIPT = `
import json
import smtplib
import ssl
import sys
import time

with open(sys.argv[1]) as handle:
    cfg = json.load(handle)

host = cfg["host"]
port = int(cfg["port"])
secure = bool(cfg.get("secure"))
timeout = float(cfg.get("timeoutSeconds", 15))

context = ssl.create_default_context()
context.check_hostname = False
context.verify_mode = ssl.CERT_NONE

started = time.time()
result = {"success": False, "host": host, "port": port, "secure": secure}

try:
    if secure:
        client = smtplib.SMTP_SSL(host, port, timeout=timeout, context=context)
    else:
        client = smtplib.SMTP(host, port, timeout=timeout)
    try:
        client.ehlo()
        if not secure:
            client.starttls(context=context)
            client.ehlo()
        client.login(cfg["username"], cfg["password"])
        result["success"] = True
    finally:
        try:
            client.quit()
        except Exception:
            pass
except Exception as exc:
    result["error"] = "{}: {}".format(type(exc).__name__, exc)

result["latencyMs"] = int((time.time() - started) * 1000)
print(json.dumps(result))
`.trim()

async function probeInboxSmtpOverSsh(
  server: ServerRecord,
  credentials: {
    host: string
    port: number
    secure: boolean
    username: string
    password: string
  },
): Promise<InboxConnectionProbeResult | null> {
  if (!config.ssh.provisionPrivateKey) {
    return null
  }

  const sshConfig = parseSshConfig(server.sshConfig)
  const target = {
    host: sshConfig?.host ?? server.ipAddress ?? server.hostname,
    port: sshConfig?.port ?? 22,
    username: sshConfig?.username,
  }

  // Credentials travel through heredocs rather than argv so the mailbox
  // password never appears in the remote process list.
  const payload = JSON.stringify({
    ...credentials,
    timeoutSeconds: Math.ceil(config.smtp.connectionTimeout / 1000),
  })

  const command = `
set -eu
probe_input=$(mktemp)
probe_script=$(mktemp)
chmod 600 "$probe_input"
trap 'rm -f "$probe_input" "$probe_script"' EXIT
cat > "$probe_input" <<'SMTPINFRA_PROBE_INPUT'
${payload}
SMTPINFRA_PROBE_INPUT
cat > "$probe_script" <<'SMTPINFRA_PROBE_SCRIPT'
${SSH_SMTP_PROBE_SCRIPT}
SMTPINFRA_PROBE_SCRIPT
python3 "$probe_script" "$probe_input"
`.trim()

  try {
    const result = await execSsh(target, command)
    const parsed = JSON.parse(result.stdout) as {
      success?: boolean
      error?: string
      latencyMs?: number
    }

    return {
      success: Boolean(parsed.success),
      error: parsed.success ? undefined : (parsed.error ?? 'SMTP AUTH failed'),
      latencyMs: parsed.latencyMs,
      via: 'ssh',
    }
  } catch (error) {
    logger.warn(
      {
        serverId: server.id,
        host: credentials.host,
        port: credentials.port,
        err: error,
      },
      'SSH SMTP probe failed',
    )
    return null
  }
}

function normalizeKey(key: string): string {
  return key.replace(/[^a-z0-9]/gi, '').toLowerCase()
}

function normalizeRow(row: Record<string, unknown>): CsvRow {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      normalizeKey(key),
      String(value ?? '').trim(),
    ]),
  )
}

function pickField(row: CsvRow, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = row[normalizeKey(key)]
    if (value) return value
  }
  return undefined
}

function pickForwardingPrimaryDomain(
  row: CsvRow,
  fallback?: string,
): string | undefined {
  return (
    pickField(row, [
      'primaryDomain',
      'mainDomain',
      'forwardTo',
      'forwardingDomain',
    ]) ?? fallback
  )
}

const DOMAIN_IMPORT_COLUMNS = [
  'domain',
  'domainName',
  'name',
  'serverId',
  'server',
  'serverHostname',
  'hostname',
  'clientId',
  'client',
  'clientSlug',
  'primaryDomain',
  'mainDomain',
  'forwardTo',
  'forwardingDomain',
  'firstName',
  'first',
  'lastName',
  'last',
  'inboxFirstName',
  'inboxLastName',
  'displayName',
  'fullName',
  'senderName',
] as const

const INBOX_IMPORT_COLUMNS = [
  'email',
  'emailAddress',
  'fromEmail',
  'firstName',
  'first',
  'lastName',
  'last',
  'fromName',
  'localPart',
  'mailbox',
  'alias',
  'domainId',
  'domain',
  'domainName',
  'serverId',
  'server',
  'serverHostname',
  'hostname',
  'clientId',
  'client',
  'clientSlug',
  'displayName',
  'name',
  'fullName',
  'smtpUsername',
  'userName',
  'username',
  'smtpHost',
  'smtpPort',
  'smtpPassword',
  'password',
  'imapHost',
  'imapPort',
  'imapUserName',
  'imapUsername',
  'imapPassword',
  'maxEmailPerDay',
  'customTrackingUrl',
  'warmupEnabled',
  'totalWarmupPerDay',
  'dailyRampup',
  'replyRatePercentage',
  'bcc',
  'signature',
  'differentReplyToAddress',
  'dailyLimit',
  'hourlyLimit',
  'minDelay',
  'maxDelay',
] as const

function parseImportRecords(csvContent: string): string[][] {
  return (
    parse(csvContent, {
      bom: true,
      relax_column_count: true,
      skip_empty_lines: true,
      trim: true,
    }) as unknown[][]
  )
    .map((row) => row.map((value) => String(value ?? '').trim()))
    .filter((row) => row.some(Boolean))
}

function isHeaderRow(row: string[], knownColumns: readonly string[]) {
  const knownColumnSet = new Set(knownColumns.map(normalizeKey))
  return row.some((value) => knownColumnSet.has(normalizeKey(value)))
}

function parseImportRows(
  csvContent: string,
  knownColumns: readonly string[],
  mapHeaderlessRow: (values: string[]) => Record<string, unknown>,
): ParsedImportRow[] {
  const records = parseImportRecords(csvContent)

  if (records.length === 0) {
    throw new Error('CSV has no data rows')
  }

  if (isHeaderRow(records[0], knownColumns)) {
    const headers = records[0].map(normalizeKey)
    const rows = records.slice(1).map((values, index) => ({
      rowNumber: index + 2,
      row: Object.fromEntries(
        headers.map((header, headerIndex) => [
          header,
          values[headerIndex] ?? '',
        ]),
      ),
    }))

    if (rows.length === 0) {
      throw new Error('CSV has no data rows')
    }

    return rows
  }

  return records.map((values, index) => ({
    rowNumber: index + 1,
    row: mapHeaderlessRow(values),
  }))
}

function mapHeaderlessDomainRow(values: string[]): Record<string, unknown> {
  const [domain, server, client, primaryDomain] = values

  return {
    domain,
    ...(server ? { server } : {}),
    ...(client ? { client } : {}),
    ...(primaryDomain ? { primaryDomain } : {}),
  }
}

function looksLikeDomain(value: string | undefined) {
  return Boolean(
    value && value.includes('.') && !value.includes('@') && !/\s/.test(value),
  )
}

function mapHeaderlessInboxRow(values: string[]): Record<string, unknown> {
  const [firstValue, secondValue, thirdValue, fourthValue] = values

  if (!firstValue) return {}

  if (firstValue.includes('@')) {
    return {
      email: firstValue,
      ...(secondValue ? { displayName: secondValue } : {}),
    }
  }

  if (values.length === 1) {
    const nameParts = firstValue.split(/\s+/).filter(Boolean)
    if (nameParts.length > 1) {
      return {
        firstName: nameParts[0],
        lastName: nameParts.slice(1).join(' '),
      }
    }

    return { localPart: firstValue }
  }

  if (looksLikeDomain(secondValue)) {
    const nameParts = firstValue.split(/\s+/).filter(Boolean)
    if (nameParts.length > 1) {
      return {
        firstName: nameParts[0],
        lastName: nameParts.slice(1).join(' '),
        domain: secondValue,
        ...(thirdValue ? { displayName: thirdValue } : {}),
      }
    }

    return {
      localPart: firstValue,
      domain: secondValue,
      ...(thirdValue ? { displayName: thirdValue } : {}),
    }
  }

  if (looksLikeDomain(thirdValue)) {
    return {
      firstName: firstValue,
      lastName: secondValue,
      domain: thirdValue,
      ...(fourthValue ? { displayName: fourthValue } : {}),
    }
  }

  return {
    firstName: firstValue,
    lastName: secondValue,
    ...(thirdValue ? { domain: thirdValue } : {}),
  }
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback
  const parsed = Number.parseInt(value, 10)
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`Invalid numeric value: ${value}`)
  }
  return parsed
}

function buildEmail(
  localPart: string | undefined,
  domainName: string | undefined,
) {
  if (!localPart || !domainName) return undefined
  return `${localPart}@${domainName}`.toLowerCase()
}

function sanitizeLocalPartSegment(value: string | undefined): string {
  if (!value) return ''
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '')
    .toLowerCase()
}

function buildLocalPartFromSchema(
  firstName: string | undefined,
  lastName: string | undefined,
  schema: LocalPartSchema,
): string | undefined {
  const first = sanitizeLocalPartSegment(firstName)
  const last = sanitizeLocalPartSegment(lastName)

  if (!first && !last) return undefined

  switch (schema) {
    case 'first':
      return first || last
    case 'firstlast':
      return `${first}${last}` || undefined
    case 'first.last':
      return [first, last].filter(Boolean).join('.') || undefined
    case 'first_last':
      return [first, last].filter(Boolean).join('_') || undefined
    case 'f.last':
      return [first.slice(0, 1), last].filter(Boolean).join('.') || undefined
    case 'firstl':
      return `${first}${last.slice(0, 1)}` || undefined
    default:
      return [first, last].filter(Boolean).join('.') || undefined
  }
}

function buildDisplayName(row: CsvRow, localPart: string): string {
  const explicit = pickField(row, [
    'displayName',
    'name',
    'fullName',
    'fromName',
  ])
  if (explicit) return explicit

  const derived = [
    pickField(row, ['firstName', 'first']),
    pickField(row, ['lastName', 'last']),
  ]
    .filter(Boolean)
    .join(' ')
    .trim()

  return derived || localPart
}

function getInboxImportEmailCandidate(row: CsvRow) {
  const explicitEmail = pickField(row, ['email', 'emailAddress', 'fromEmail'])
  if (explicitEmail) return explicitEmail.toLowerCase()

  const username = pickField(row, ['userName', 'username'])
  return username?.includes('@') ? username.toLowerCase() : undefined
}

function getInboxImportDomainName(row: CsvRow, email?: string) {
  return (
    pickField(row, ['domainId', 'domain', 'domainName']) ??
    email?.split('@')[1]?.toLowerCase()
  )
}

function getInboxImportSmtpUsername(
  row: CsvRow,
  fallbackEmail: string,
  server?: ServerRecord,
) {
  const explicit = pickField(row, ['smtpUsername', 'userName', 'username'])
  if (explicit) return explicit

  const smtpConfig = server
    ? parseObject<Record<string, unknown>>(server.smtpConfig)
    : null
  const fallback =
    typeof smtpConfig?.username === 'string'
      ? smtpConfig.username
      : typeof smtpConfig?.user === 'string'
        ? smtpConfig.user
        : ''

  return fallback.trim() || fallbackEmail
}

function getInboxImportSmtpPassword(row: CsvRow, server?: ServerRecord) {
  const explicit = pickField(row, ['smtpPassword', 'password'])
  if (explicit) return explicit

  const smtpConfig = server
    ? parseObject<Record<string, unknown>>(server.smtpConfig)
    : null
  const fallback =
    typeof smtpConfig?.password === 'string'
      ? smtpConfig.password
      : typeof smtpConfig?.pass === 'string'
        ? smtpConfig.pass
        : ''

  return fallback.trim()
}

function getInboxImportImapUsername(
  row: CsvRow,
  smtpUsername: string,
  fallbackEmail: string,
) {
  return (
    pickField(row, [
      'imapUserName',
      'imapUsername',
      'differentReplyToAddress',
    ]) ??
    smtpUsername ??
    fallbackEmail
  )
}

function getInboxImportImapPassword(row: CsvRow, smtpPassword: string) {
  return pickField(row, ['imapPassword']) ?? smtpPassword
}

type BulkDomainInboxNameInput = {
  firstName?: string
  lastName?: string
  displayName?: string
}

type BulkDomainInboxIdentity = {
  firstName: string
  lastName: string
  displayName: string
}

type BulkDomainInboxLocalPart = {
  localPart: string
  displayName: string
}

const BULK_DOMAIN_LOCAL_PART_BUILDERS = [
  (identity: BulkDomainInboxIdentity) =>
    `${identity.firstName.slice(0, 1)}${identity.lastName}`,
  (identity: BulkDomainInboxIdentity) =>
    [identity.firstName, identity.lastName].filter(Boolean).join('.'),
  (identity: BulkDomainInboxIdentity) => identity.firstName,
  (identity: BulkDomainInboxIdentity) =>
    `${identity.firstName}${identity.lastName}`,
] as const

function formatDisplayNameSegment(value: string | undefined): string {
  if (!value) return ''
  return value
    .replace(/[._-]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`)
    .join(' ')
}

function createBulkDomainInboxIdentity(
  input: BulkDomainInboxNameInput,
): BulkDomainInboxIdentity | null {
  const rawFirstName = input.firstName?.trim()
  const rawLastName = input.lastName?.trim()
  const firstName = sanitizeLocalPartSegment(rawFirstName)
  const lastName = sanitizeLocalPartSegment(rawLastName)

  if (!firstName || !lastName) return null

  return {
    firstName,
    lastName,
    displayName:
      input.displayName?.trim() ||
      [
        formatDisplayNameSegment(rawFirstName),
        formatDisplayNameSegment(rawLastName),
      ]
        .filter(Boolean)
        .join(' '),
  }
}

function dedupeBulkDomainInboxIdentities(
  identities: BulkDomainInboxIdentity[],
) {
  const seen = new Set<string>()

  return identities.filter((identity) => {
    const key = `${identity.firstName}:${identity.lastName}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function resolveRequestBulkDomainInboxIdentities(data: {
  inboxNames?: BulkDomainInboxNameInput[]
  inboxFirstName?: string
  inboxLastName?: string
}) {
  const inputs =
    data.inboxNames && data.inboxNames.length > 0
      ? data.inboxNames
      : data.inboxFirstName || data.inboxLastName
        ? [
            {
              firstName: data.inboxFirstName,
              lastName: data.inboxLastName,
            },
          ]
        : []

  return dedupeBulkDomainInboxIdentities(
    inputs
      .map((input) => createBulkDomainInboxIdentity(input))
      .filter((identity): identity is BulkDomainInboxIdentity =>
        Boolean(identity),
      ),
  ).slice(0, 4)
}

function resolveBulkDomainInboxIdentities(
  row: CsvRow,
  data: {
    inboxNames?: BulkDomainInboxNameInput[]
    inboxFirstName?: string
    inboxLastName?: string
  },
) {
  const rowFirstName = pickField(row, ['inboxFirstName', 'firstName', 'first'])
  const rowLastName = pickField(row, ['inboxLastName', 'lastName', 'last'])
  const rowDisplayName = pickField(row, [
    'displayName',
    'senderName',
    'fullName',
  ])

  if (rowFirstName || rowLastName) {
    const identity = createBulkDomainInboxIdentity({
      firstName: rowFirstName,
      lastName: rowLastName,
      displayName: rowDisplayName,
    })

    if (!identity) {
      throw new Error(
        'Rows with inbox name overrides must include both firstName and lastName',
      )
    }

    return [identity]
  }

  const identities = resolveRequestBulkDomainInboxIdentities(data)
  if (identities.length === 0) {
    throw new Error(
      'Add at least one inbox name or include firstName and lastName columns',
    )
  }

  if (rowDisplayName) {
    return identities.map((identity) => ({
      ...identity,
      displayName: rowDisplayName,
    }))
  }

  return identities
}

function buildStandardBulkDomainLocalParts(
  identities: BulkDomainInboxIdentity[],
): BulkDomainInboxLocalPart[] {
  if (identities.length === 0) return []

  const localParts = BULK_DOMAIN_LOCAL_PART_BUILDERS.map((build, index) => {
    const identity = identities[index % identities.length]
    return {
      localPart: build(identity),
      displayName: identity.displayName,
    }
  }).filter((entry) => entry.localPart)

  const seen = new Set<string>()

  return localParts.filter((entry) => {
    if (seen.has(entry.localPart)) return false
    seen.add(entry.localPart)
    return true
  })
}

function formatCountLabel(
  count: number,
  singular: string,
  plural = `${singular}s`,
): string {
  return `${count} ${count === 1 ? singular : plural}`
}

function appendInboxSummary(
  detail: string,
  inboxes?: BulkDomainImportResult['inboxes'],
) {
  if (!inboxes) return detail

  const parts = [
    inboxes.created > 0
      ? `${formatCountLabel(inboxes.created, 'inbox', 'inboxes')} provisioned`
      : undefined,
    inboxes.skipped > 0
      ? `${formatCountLabel(
          inboxes.skipped,
          'existing inbox',
          'existing inboxes',
        )} skipped`
      : undefined,
    inboxes.failed > 0
      ? `${formatCountLabel(inboxes.failed, 'inbox', 'inboxes')} failed`
      : undefined,
  ].filter(Boolean)

  return parts.length ? `${detail}; ${parts.join(', ')}` : detail
}

function summarizeInboxConnectionTest(result: {
  smtp: InboxConnectionProbeResult
  imap: InboxConnectionProbeResult
}) {
  if (result.smtp.success && result.imap.success) {
    return 'SMTP and IMAP tested'
  }

  if (result.smtp.success && !result.imap.success) {
    return `SMTP tested; IMAP failed: ${result.imap.error ?? 'unknown error'}`
  }

  if (!result.smtp.success && result.imap.success) {
    return `IMAP tested; SMTP failed: ${result.smtp.error ?? 'unknown error'}`
  }

  return `SMTP failed: ${result.smtp.error ?? 'unknown error'}; IMAP failed: ${
    result.imap.error ?? 'unknown error'
  }`
}

async function testCreatedInboxConnection(
  organizationId: string,
  inboxId: string,
) {
  try {
    const connectionTest = await testInboxConnection(organizationId, inboxId)
    return {
      connectionTest,
      summary: summarizeInboxConnectionTest(connectionTest),
    }
  } catch (error) {
    const summary =
      error instanceof Error ? error.message : 'Connection test failed'
    return {
      connectionTest: undefined,
      summary: `Connection test failed: ${summary}`,
    }
  }
}

function normalizeRef(value: string): string {
  return value.trim().toLowerCase()
}

function createClientResolver(
  clients: Awaited<ReturnType<typeof clientRepository.findAll>>,
) {
  return (ref?: string) => {
    if (!ref) return undefined

    const normalized = normalizeRef(ref)
    const matches = clients.filter(
      (client) =>
        client.id === ref ||
        client.slug === normalized ||
        client.name.toLowerCase() === normalized,
    )

    if (matches.length > 1) {
      throw new Error(`Client reference is ambiguous: ${ref}`)
    }

    return matches[0]
  }
}

async function ensureClientExists(
  organizationId: string,
  clientId?: string | null,
): Promise<string | null> {
  if (!clientId) return null

  const client = await clientRepository.findById(organizationId, clientId)
  if (!client) {
    throw new Error('Client not found')
  }

  return client.id
}

async function createLogSafe(data: Omit<InsertDBLog, 'id'>) {
  try {
    await createLog(data)
  } catch (error) {
    logger.warn(
      {
        error,
        organizationId: data.organizationId,
        category: data.category,
        message: data.message,
      },
      'Failed to persist log entry',
    )
  }
}

function summarizeProvisioningSteps(steps: ServerProvisioningTestStep[]) {
  const failedSteps = steps.filter((step) => !step.success)

  if (failedSteps.length === 0) {
    return undefined
  }

  return failedSteps
    .map((step) => `${step.step}: ${step.error ?? step.detail ?? 'failed'}`)
    .join(' | ')
}

async function logServerConnectionSafe(
  organizationId: string,
  data: {
    serverId?: string
    connectionType: string
    status: 'success' | 'failed'
    responseTime?: number
    errorMessage?: string
    metadata?: Record<string, unknown>
  },
) {
  try {
    await logServerConnection(organizationId, data)
  } catch (error) {
    logger.warn(
      {
        error,
        organizationId,
        serverId: data.serverId,
        connectionType: data.connectionType,
      },
      'Failed to create server connection log',
    )
  }
}

function buildExistingServerBootstrapScript(hostname: string): string {
  const fqdn = hostname.trim().toLowerCase().replace(/\.+$/, '')
  const shortHostname = fqdn.split('.')[0]

  return `set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

hostnamectl set-hostname '${shortHostname}' || true
grep -q '^127.0.1.1' /etc/hosts && sed -i 's/^127.0.1.1.*/127.0.1.1 ${fqdn} ${shortHostname}/' /etc/hosts || printf '127.0.1.1 %s %s\\n' '${fqdn}' '${shortHostname}' >> /etc/hosts

printf 'postfix postfix/mailname string ${fqdn}\\npostfix postfix/main_mailer_type string Internet Site\\n' | debconf-set-selections
apt-get update
apt-get install -y software-properties-common || true
if command -v add-apt-repository >/dev/null 2>&1; then
  add-apt-repository -y universe || true
  apt-get update
fi
apt-get install -y ${MAIL_SERVER_PACKAGES.join(' ')}

pdns_api_key_file=/etc/powerdns/smtpinfra-api-key
if [ ! -s "$pdns_api_key_file" ]; then
  install -m 0600 -o root -g root /dev/null "$pdns_api_key_file"
  openssl rand -hex 24 > "$pdns_api_key_file"
fi
pdns_api_key="$(tr -d '\\n' < "$pdns_api_key_file")"
pdns_local_address="0.0.0.0"

install -d -m 0755 /etc/powerdns/pdns.d
install -d -m 0755 /var/lib/powerdns
if [ ! -s /var/lib/powerdns/pdns.sqlite3 ]; then
  pdns_schema_path="$(find /usr/share/doc /usr/share/pdns-backend-sqlite3 /usr/share/pdns -path '*schema.sqlite3.sql*' -type f 2>/dev/null | head -1 || true)"
  if [ -n "$pdns_schema_path" ]; then
    zcat -f "$pdns_schema_path" | sqlite3 /var/lib/powerdns/pdns.sqlite3
  else
    sqlite3 /var/lib/powerdns/pdns.sqlite3 <<'SMTPINFRA_PDNS_SCHEMA'
CREATE TABLE IF NOT EXISTS domains (id INTEGER PRIMARY KEY, name VARCHAR(255) NOT NULL COLLATE NOCASE, master VARCHAR(128) DEFAULT NULL, last_check INTEGER DEFAULT NULL, type VARCHAR(6) NOT NULL, notified_serial INTEGER DEFAULT NULL, options VARCHAR(65535) DEFAULT NULL, catalog VARCHAR(255) DEFAULT NULL, account VARCHAR(40) DEFAULT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS name_index ON domains(name);
CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY, domain_id INTEGER DEFAULT NULL, name VARCHAR(255) DEFAULT NULL, type VARCHAR(10) DEFAULT NULL, content VARCHAR(65535) DEFAULT NULL, ttl INTEGER DEFAULT NULL, prio INTEGER DEFAULT NULL, disabled BOOLEAN DEFAULT 0, ordername VARCHAR(255), auth BOOL DEFAULT 1);
CREATE INDEX IF NOT EXISTS rec_name_index ON records(name);
CREATE INDEX IF NOT EXISTS nametype_index ON records(name,type);
CREATE INDEX IF NOT EXISTS domain_id ON records(domain_id);
CREATE TABLE IF NOT EXISTS supermasters (ip VARCHAR(64) NOT NULL, nameserver VARCHAR(255) NOT NULL COLLATE NOCASE, account VARCHAR(40) NOT NULL);
CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY, domain_id INTEGER NOT NULL, name VARCHAR(255) NOT NULL, type VARCHAR(10) NOT NULL, modified_at INTEGER NOT NULL, account VARCHAR(40) DEFAULT NULL, comment VARCHAR(65535) NOT NULL);
CREATE INDEX IF NOT EXISTS comments_name_type_idx ON comments(name, type);
CREATE INDEX IF NOT EXISTS comments_order_idx ON comments(domain_id, modified_at);
CREATE TABLE IF NOT EXISTS domainmetadata (id INTEGER PRIMARY KEY, domain_id INT NOT NULL, kind VARCHAR(32), content TEXT);
CREATE INDEX IF NOT EXISTS domainmetadata_idx ON domainmetadata(domain_id, kind);
CREATE TABLE IF NOT EXISTS cryptokeys (id INTEGER PRIMARY KEY, domain_id INT NOT NULL, flags INT NOT NULL, active BOOL, published BOOL DEFAULT 1, content TEXT);
CREATE INDEX IF NOT EXISTS domainidindex ON cryptokeys(domain_id);
CREATE TABLE IF NOT EXISTS tsigkeys (id INTEGER PRIMARY KEY, name VARCHAR(255), algorithm VARCHAR(50), secret VARCHAR(255));
CREATE UNIQUE INDEX IF NOT EXISTS namealgoindex ON tsigkeys(name, algorithm);
SMTPINFRA_PDNS_SCHEMA
  fi
fi
sqlite3 /var/lib/powerdns/pdns.sqlite3 "ALTER TABLE domains ADD COLUMN options VARCHAR(65535) DEFAULT NULL;" 2>/dev/null || true
sqlite3 /var/lib/powerdns/pdns.sqlite3 "ALTER TABLE domains ADD COLUMN catalog VARCHAR(255) DEFAULT NULL;" 2>/dev/null || true
chown -R pdns:pdns /var/lib/powerdns

for pdns_conf in /etc/powerdns/pdns.conf /etc/powerdns/pdns.d/*.conf; do
  [ "$pdns_conf" = "/etc/powerdns/pdns.d/smtpinfra.conf" ] && continue
  [ -f "$pdns_conf" ] || continue
  sed -i -E 's/^[[:space:]]*launch[+]*[[:space:]]*=/# smtpinfra disabled: &/' "$pdns_conf"
done

cat > /etc/powerdns/pdns.d/smtpinfra.conf <<SMTPINFRA_PDNS_CONF
launch=gsqlite3
gsqlite3-database=/var/lib/powerdns/pdns.sqlite3
local-address=$pdns_local_address
local-port=53
webserver=yes
webserver-address=127.0.0.1
webserver-port=8081
webserver-allow-from=127.0.0.1,::1
api=yes
api-key=$pdns_api_key
SMTPINFRA_PDNS_CONF

cat > /usr/local/sbin/smtpinfra-configure-mail-security <<'SMTPINFRA_MAIL_SECURITY'
${buildMailSecurityScript(fqdn)}
SMTPINFRA_MAIL_SECURITY
chmod 0755 /usr/local/sbin/smtpinfra-configure-mail-security

cat > /usr/local/bin/smtpinfra-mail-health <<'SMTPINFRA_MAIL_HEALTH'
${MAIL_HEALTH_SCRIPT}
SMTPINFRA_MAIL_HEALTH
chmod 0755 /usr/local/bin/smtpinfra-mail-health

groupadd -g 5000 vmail 2>/dev/null || true
id -u vmail >/dev/null 2>&1 || useradd -u 5000 -g vmail -s /usr/sbin/nologin -d /var/mail/vhosts vmail
install -d -m 0750 -o vmail -g vmail /var/mail/vhosts
install -d /etc/postfix/virtual
touch /etc/postfix/virtual/domains /etc/postfix/virtual/mailboxes /etc/dovecot/users
chown root:dovecot /etc/dovecot/users
chmod 0640 /etc/dovecot/users

cat > /usr/local/bin/dovecot-add-mailbox <<'SMTPINFRA_ADD_MAILBOX'
#!/usr/bin/env bash
set -euo pipefail
email="$1"
local_part="\${email%@*}"
domain="\${email#*@}"
password="$(openssl rand -base64 18 | tr -d '\\n')"
hash="$(doveadm pw -s SHA512-CRYPT -p "$password")"

lock_file=/var/lock/smtpinfra-mailbox.lock
install -d /var/lock
exec 9>"$lock_file"
flock 9

install -d -m 0750 -o vmail -g vmail "/var/mail/vhosts/$domain/$local_part"
touch /etc/dovecot/users
users_tmp="$(mktemp /etc/dovecot/users.XXXXXX)"
awk -F: -v email="$email" '$1 != email { print }' /etc/dovecot/users > "$users_tmp" || true
printf '%s:%s::::::\\n' "$email" "$hash" >> "$users_tmp"
mv "$users_tmp" /etc/dovecot/users
chown root:dovecot /etc/dovecot/users
chmod 0640 /etc/dovecot/users
mkdir -p /etc/postfix/virtual
touch /etc/postfix/virtual/domains /etc/postfix/virtual/mailboxes
grep -qxF "$domain OK" /etc/postfix/virtual/domains || printf '%s OK\\n' "$domain" >> /etc/postfix/virtual/domains
mailboxes_tmp="$(mktemp /etc/postfix/virtual/mailboxes.XXXXXX)"
awk -v email="$email" '$1 != email { print }' /etc/postfix/virtual/mailboxes > "$mailboxes_tmp" || true
printf '%s %s/%s/\\n' "$email" "$domain" "$local_part" >> "$mailboxes_tmp"
mv "$mailboxes_tmp" /etc/postfix/virtual/mailboxes
postmap /etc/postfix/virtual/domains
postmap /etc/postfix/virtual/mailboxes
systemctl reload postfix || true
systemctl reload dovecot || true
printf 'PROVISIONED_PASS:%s\\n' "$password"
SMTPINFRA_ADD_MAILBOX
chmod 0755 /usr/local/bin/dovecot-add-mailbox

cat > /usr/local/bin/dovecot-remove-mailbox <<'SMTPINFRA_REMOVE_MAILBOX'
#!/usr/bin/env bash
set -euo pipefail
email="$1"
local_part="\${email%@*}"
domain="\${email#*@}"

lock_file=/var/lock/smtpinfra-mailbox.lock
install -d /var/lock
exec 9>"$lock_file"
flock 9

if [ -f /etc/dovecot/users ]; then
  users_tmp="$(mktemp /etc/dovecot/users.XXXXXX)"
  awk -F: -v email="$email" '$1 != email { print }' /etc/dovecot/users > "$users_tmp" || true
  mv "$users_tmp" /etc/dovecot/users
  chown root:dovecot /etc/dovecot/users
  chmod 0640 /etc/dovecot/users
fi
if [ -f /etc/postfix/virtual/mailboxes ]; then
  mailboxes_tmp="$(mktemp /etc/postfix/virtual/mailboxes.XXXXXX)"
  awk -v email="$email" '$1 != email { print }' /etc/postfix/virtual/mailboxes > "$mailboxes_tmp" || true
  mv "$mailboxes_tmp" /etc/postfix/virtual/mailboxes
  postmap /etc/postfix/virtual/mailboxes || true
fi
if [ -d "/var/mail/vhosts/$domain/$local_part" ]; then
  mv "/var/mail/vhosts/$domain/$local_part" "/var/mail/vhosts/$domain/$local_part.archived.$(date +%s)"
fi
systemctl reload postfix || true
systemctl reload dovecot || true
SMTPINFRA_REMOVE_MAILBOX
chmod 0755 /usr/local/bin/dovecot-remove-mailbox

cat > /etc/dovecot/conf.d/99-smtpinfra-auth.conf <<'SMTPINFRA_DOVECOT_AUTH'
service auth {
  unix_listener /var/spool/postfix/private/auth {
    mode = 0660
    user = postfix
    group = postfix
  }
}
SMTPINFRA_DOVECOT_AUTH

cat > /etc/dovecot/conf.d/auth-passwdfile.conf.ext <<'SMTPINFRA_DOVECOT_PASSDB'
passdb {
  driver = passwd-file
  args = scheme=SHA512-CRYPT username_format=%u /etc/dovecot/users
}
userdb {
  driver = static
  args = uid=vmail gid=vmail home=/var/mail/vhosts/%d/%n
}
SMTPINFRA_DOVECOT_PASSDB

grep -qxF '!include auth-passwdfile.conf.ext' /etc/dovecot/conf.d/10-auth.conf || printf '\\n!include auth-passwdfile.conf.ext\\n' >> /etc/dovecot/conf.d/10-auth.conf
grep -q '^mail_location =' /etc/dovecot/conf.d/10-mail.conf && sed -i 's#^mail_location =.*#mail_location = maildir:/var/mail/vhosts/%d/%n#' /etc/dovecot/conf.d/10-mail.conf || printf '\\nmail_location = maildir:/var/mail/vhosts/%%d/%%n\\n' >> /etc/dovecot/conf.d/10-mail.conf

touch /etc/opendkim/signing.table /etc/opendkim/key.table /etc/opendkim/trusted.hosts
chown -R opendkim:opendkim /etc/opendkim
grep -q '^Socket' /etc/opendkim.conf && sed -i 's#^Socket.*#Socket inet:8891@localhost#' /etc/opendkim.conf || printf '\\nSocket inet:8891@localhost\\n' >> /etc/opendkim.conf
grep -q '^KeyTable' /etc/opendkim.conf && sed -i 's#^KeyTable.*#KeyTable refile:/etc/opendkim/key.table#' /etc/opendkim.conf || printf '\\nKeyTable refile:/etc/opendkim/key.table\\n' >> /etc/opendkim.conf
grep -q '^SigningTable' /etc/opendkim.conf && sed -i 's#^SigningTable.*#SigningTable refile:/etc/opendkim/signing.table#' /etc/opendkim.conf || printf '\\nSigningTable refile:/etc/opendkim/signing.table\\n' >> /etc/opendkim.conf
grep -q '^ExternalIgnoreList' /etc/opendkim.conf && sed -i 's#^ExternalIgnoreList.*#ExternalIgnoreList refile:/etc/opendkim/trusted.hosts#' /etc/opendkim.conf || printf '\\nExternalIgnoreList refile:/etc/opendkim/trusted.hosts\\n' >> /etc/opendkim.conf
grep -q '^InternalHosts' /etc/opendkim.conf && sed -i 's#^InternalHosts.*#InternalHosts refile:/etc/opendkim/trusted.hosts#' /etc/opendkim.conf || printf '\\nInternalHosts refile:/etc/opendkim/trusted.hosts\\n' >> /etc/opendkim.conf

postconf -e "myhostname = ${fqdn}"
postconf -e "virtual_mailbox_domains = hash:/etc/postfix/virtual/domains"
postconf -e "virtual_mailbox_base = /var/mail/vhosts"
postconf -e "virtual_mailbox_maps = hash:/etc/postfix/virtual/mailboxes"
postconf -e "virtual_uid_maps = static:5000"
postconf -e "virtual_gid_maps = static:5000"
postconf -e "smtpd_sasl_type = dovecot"
postconf -e "smtpd_sasl_path = private/auth"
postconf -e "smtpd_sasl_auth_enable = yes"
postconf -e "smtpd_recipient_restrictions = permit_sasl_authenticated,reject_unauth_destination"
postconf -e "milter_default_action = accept"
postconf -e "milter_protocol = 6"
postconf -e "smtpd_milters = inet:127.0.0.1:8891"
postconf -e "non_smtpd_milters = inet:127.0.0.1:8891"

# --- Outbound pacing -------------------------------------------------------
# Postfix defaults to 20 parallel connections per destination with no delay
# between messages. On a cold IP that is a burst pattern receivers read as
# bot traffic. A non-zero rate delay also pins per-destination concurrency to
# 1, which is what we want while reputation is being established.
postconf -e "smtp_destination_rate_delay = 2s"
postconf -e "smtp_destination_concurrency_limit = 2"
postconf -e "smtp_destination_recipient_limit = 2"
postconf -e "default_destination_rate_delay = 2s"
# Give deferred mail time to drain instead of hard-failing during a ramp.
postconf -e "maximal_queue_lifetime = 3d"
postconf -e "bounce_queue_lifetime = 1d"

# --- Hygiene ---------------------------------------------------------------
# VRFY lets anyone enumerate valid addresses on the server and is treated as
# an abuse signal by several reputation systems.
postconf -e "disable_vrfy_command = yes"
postconf -e "smtpd_helo_required = yes"
# Default banner advertises "Postfix (Ubuntu)" and the OS build.
postconf -e "smtpd_banner = \$myhostname ESMTP"
# Surface TLS negotiation results so outbound TLS failures are visible.
postconf -e "smtp_tls_loglevel = 1"
postconf -e "smtp_tls_note_starttls_offer = yes"

# --- DKIM ------------------------------------------------------------------
# OpenDKIM defaults to simple/simple canonicalization, under which any
# whitespace or header change in transit invalidates the signature. relaxed
# tolerates the normalisation that real mail paths apply.
grep -q '^Canonicalization' /etc/opendkim.conf \
  && sed -i 's#^Canonicalization.*#Canonicalization relaxed/relaxed#' /etc/opendkim.conf \
  || printf '\\nCanonicalization relaxed/relaxed\\n' >> /etc/opendkim.conf
grep -q '^OversignHeaders' /etc/opendkim.conf \
  || printf '\\nOversignHeaders From\\n' >> /etc/opendkim.conf
grep -q '^SubDomains' /etc/opendkim.conf \
  || printf '\\nSubDomains yes\\n' >> /etc/opendkim.conf
systemctl restart opendkim || true
postconf -M submission/inet="submission inet n - y - - smtpd"
postconf -P "submission/inet/syslog_name=postfix/submission"
postconf -P "submission/inet/smtpd_tls_security_level=encrypt"
postconf -P "submission/inet/smtpd_sasl_auth_enable=yes"
postconf -P "submission/inet/smtpd_recipient_restrictions=permit_sasl_authenticated,reject"
ufw allow 80/tcp
ufw allow 443/tcp
/usr/local/sbin/smtpinfra-configure-mail-security

postmap /etc/postfix/virtual/domains
postmap /etc/postfix/virtual/mailboxes
systemctl enable postfix dovecot opendkim opendmarc pdns rspamd fail2ban rsyslog
systemctl restart postfix dovecot opendkim opendmarc pdns rspamd fail2ban rsyslog

ufw allow 22/tcp
ufw allow 53/tcp
ufw allow 53/udp
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 25/tcp
ufw allow 465/tcp
ufw allow 587/tcp
ufw allow 993/tcp
ufw --force enable
`
}

// Server operations
const normalizeServerHostname = (hostname: string) =>
  hostname.trim().toLowerCase().replace(/\.+$/, '')

const normalizeServerIpAddress = (ipAddress: string) => ipAddress.trim()

const ensureServerIdentityAvailable = async (
  organizationId: string,
  identity: {
    hostname?: string
    ipAddress?: string
  },
  excludeServerId?: string,
) => {
  const [existingHostname, existingIpAddress] = await Promise.all([
    identity.hostname
      ? serverRepository.findByHostname(
          organizationId,
          identity.hostname,
          excludeServerId,
        )
      : Promise.resolve(undefined),
    identity.ipAddress
      ? serverRepository.findByIpAddress(
          organizationId,
          identity.ipAddress,
          excludeServerId,
        )
      : Promise.resolve(undefined),
  ])

  if (existingHostname) {
    throw new Error('Server hostname already exists')
  }

  if (existingIpAddress) {
    throw new Error('Server IP address already exists')
  }
}

export const getServers = async (
  organizationId: string,
  clientId?: string,
  options?: {
    search?: string
    limit?: number
  },
) => {
  return await serverRepository.getAllServersWithCounts(
    organizationId,
    clientId,
    options,
  )
}

export const getServer = async (organizationId: string, serverId: string) => {
  return await serverRepository.getServerWithCounts(organizationId, serverId)
}

export const createServer = async (data: CreateServerRequest) => {
  const clientId = await ensureClientExists(
    data.organizationId,
    data.clientId ?? null,
  )
  const hostname = normalizeServerHostname(data.hostname)
  const ipAddress = normalizeServerIpAddress(data.ipAddress)

  await ensureServerIdentityAvailable(data.organizationId, {
    hostname,
    ipAddress,
  })

  const server = await serverRepository.create({
    organizationId: data.organizationId,
    clientId,
    name: data.name.trim(),
    hostname,
    ipAddress,
    provider: data.provider?.trim() || null,
    smtpConfig: data.smtpConfig,
    imapConfig: data.imapConfig ?? null,
    sshConfig: data.sshConfig ?? null,
    status: 'disconnected',
  })

  await createLogSafe({
    organizationId: data.organizationId,
    level: 'info',
    category: 'server',
    message: `Server "${data.name}" created`,
    metadata: { serverId: server.id },
  })

  // Register the IP and immediately queue a reputation check
  if (ipAddress) {
    try {
      const createdIpAddress = await reputationRepository.createIpAddress({
        organizationId: data.organizationId,
        serverId: server.id,
        address: server.ipAddress,
      })
      if (createdIpAddress) {
        await addIpBlacklistCheck(
          data.organizationId,
          createdIpAddress.id,
        ).catch((err) =>
          logger.warn({ err }, 'Failed to queue initial blacklist check'),
        )
      }
    } catch (error) {
      logger.warn(
        { error, serverId: server.id, ipAddress: server.ipAddress },
        'Failed to register server IP after server creation',
      )
    }
  }

  return server
}

export const updateServer = async (
  organizationId: string,
  serverId: string,
  data: Omit<UpdateServerRequest, 'organizationId' | 'serverId'>,
) => {
  const updateData: Record<string, unknown> = {}

  if (data.clientId !== undefined) {
    updateData.clientId = await ensureClientExists(
      organizationId,
      data.clientId ?? null,
    )
  }

  if (data.name) updateData.name = data.name.trim()
  if (data.hostname) {
    const hostname = normalizeServerHostname(data.hostname)
    await ensureServerIdentityAvailable(organizationId, { hostname }, serverId)
    updateData.hostname = hostname
  }
  if (data.ipAddress) {
    const ipAddress = normalizeServerIpAddress(data.ipAddress)
    await ensureServerIdentityAvailable(organizationId, { ipAddress }, serverId)
    updateData.ipAddress = ipAddress
  }
  if (data.provider !== undefined) {
    updateData.provider = data.provider?.trim() || null
  }
  if (data.smtpConfig) updateData.smtpConfig = data.smtpConfig
  if (data.imapConfig) updateData.imapConfig = data.imapConfig
  if (data.sshConfig !== undefined) updateData.sshConfig = data.sshConfig

  const server = await serverRepository.update(
    organizationId,
    serverId,
    updateData,
  )

  if (server) {
    await createLog({
      organizationId,
      level: 'info',
      category: 'server',
      message: `Server "${server.name}" updated`,
      metadata: { serverId },
    })
  }

  return server
}

export const deleteServer = async (
  organizationId: string,
  serverId: string,
) => {
  const server = await serverRepository.findById(organizationId, serverId)
  if (server?.provider === 'hetzner') {
    throw new Error(
      'Use Hetzner deprovisioning to remove managed Hetzner servers',
    )
  }
  const deleted = await serverRepository.remove(organizationId, serverId)

  if (deleted && server) {
    await createLog({
      organizationId,
      level: 'info',
      category: 'server',
      message: `Server "${server.name}" deleted`,
      metadata: { serverId },
    })
  }

  return deleted
}

export const updateServerStatus = async (
  organizationId: string,
  serverId: string,
  status: string,
  errorMessage?: string | null,
) => {
  return await serverRepository.updateStatus(
    organizationId,
    serverId,
    status,
    errorMessage,
  )
}

// Test server SMTP connection
export const testServerConnection = async (
  organizationId: string,
  serverId: string,
): Promise<{
  connected: boolean
  error?: string
  responseTime?: number
  smtpReachableExternally?: boolean
  smtpReachableLocally?: boolean
  provisioningCanContinue?: boolean
  warning?: string
}> => {
  const server = await serverRepository.findById(organizationId, serverId)
  if (!server) {
    return { connected: false, error: 'Server not found' }
  }

  const startTime = Date.now()
  let smtpMetadata: Record<string, unknown> | undefined
  let smtpPort: number | undefined
  let smtpSecure: boolean | undefined
  let smtpCandidateHosts: string[] = []
  let smtpConfiguredHost = ''

  try {
    // Parse SMTP config
    const smtpConfig =
      typeof server.smtpConfig === 'string'
        ? JSON.parse(server.smtpConfig)
        : server.smtpConfig

    const configuredHost =
      typeof smtpConfig?.host === 'string' ? smtpConfig.host.trim() : ''
    const candidateHosts = [
      configuredHost,
      server.hostname?.trim(),
      server.ipAddress?.trim(),
    ].filter((value, index, values): value is string => {
      return Boolean(value) && values.indexOf(value) === index
    })
    smtpConfiguredHost = configuredHost
    smtpCandidateHosts = candidateHosts

    if (!smtpConfig || candidateHosts.length === 0) {
      const errorMessage = 'SMTP configuration is missing'

      await serverRepository.updateStatus(
        organizationId,
        serverId,
        'error',
        formatSmtpStatusError(errorMessage),
      )

      await logServerConnectionSafe(organizationId, {
        serverId,
        connectionType: 'smtp',
        status: 'failed',
        errorMessage,
        metadata: { reason: 'missing_smtp_config' },
      })

      return {
        connected: false,
        error: errorMessage,
        smtpReachableExternally: false,
        provisioningCanContinue: false,
      }
    }

    // Create transporter with server's SMTP config
    // port 465 = implicit SSL/TLS (secure: true), port 587 = STARTTLS (secure: false)
    const port = Number(smtpConfig.port || 587)
    smtpPort = port
    const secure =
      port === 465 ? true : port === 587 ? false : (smtpConfig.secure ?? false)
    smtpSecure = secure
    const authUser =
      (smtpConfig.username as string | undefined) ??
      (smtpConfig.user as string | undefined)
    const authPass =
      (smtpConfig.password as string | undefined) ??
      (smtpConfig.pass as string | undefined)
    const attempts: Array<{ host: string; error?: string }> = []
    let connectedHost: string | null = null

    for (const host of candidateHosts) {
      try {
        const transporter = nodemailer.createTransport({
          host,
          port,
          secure,
          ...(authUser && authPass
            ? {
                auth: {
                  user: authUser,
                  pass: authPass,
                },
              }
            : {}),
          tls: {
            rejectUnauthorized: false, // Allow self-signed certs
          },
          connectionTimeout: config.smtp.connectionTimeout,
          greetingTimeout: config.smtp.connectionTimeout,
          socketTimeout: config.smtp.connectionTimeout,
        })

        await transporter.verify()
        connectedHost = host
        attempts.push({ host })
        break
      } catch (error) {
        attempts.push({
          host,
          error: error instanceof Error ? error.message : 'Unknown error',
        })
      }
    }

    if (!connectedHost) {
      smtpMetadata = {
        configuredHost: configuredHost || null,
        attemptedHosts: candidateHosts,
        attempts,
        port,
        secure,
        tls: smtpConfig.tls ?? null,
        authConfigured: Boolean(authUser && authPass),
        externalReachable: false,
      }
      const firstError = attempts.find((attempt) => attempt.error)?.error
      const attemptSummary = attempts
        .map((attempt) =>
          attempt.error ? `${attempt.host}: ${attempt.error}` : attempt.host,
        )
        .join(' | ')
      throw new Error(
        `${firstError || 'SMTP verification failed'}${attemptSummary ? ` (tested: ${attemptSummary})` : ''}`,
      )
    }

    if (connectedHost !== configuredHost) {
      await serverRepository.update(organizationId, serverId, {
        smtpConfig: {
          ...smtpConfig,
          host: connectedHost,
        },
      })
    }

    smtpMetadata = {
      configuredHost: configuredHost || null,
      host: connectedHost,
      attemptedHosts: candidateHosts,
      port,
      secure,
      tls: smtpConfig.tls ?? null,
      authConfigured: Boolean(authUser && authPass),
      autoHealedHost: connectedHost !== configuredHost,
    }

    const responseTime = Date.now() - startTime

    // Update server status to connected
    await serverRepository.updateStatus(
      organizationId,
      serverId,
      'connected',
      null,
    )

    await logServerConnectionSafe(organizationId, {
      serverId,
      connectionType: 'smtp',
      status: 'success',
      responseTime,
      metadata: smtpMetadata,
    })

    await createLog({
      organizationId,
      level: 'info',
      category: 'server',
      message: `Connection test successful for server "${server.name}"`,
      metadata: { serverId, responseTime },
    })

    return {
      connected: true,
      responseTime,
      smtpReachableExternally: true,
      provisioningCanContinue: true,
    }
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown error'
    const responseTime = Date.now() - startTime
    const isReachabilityFailure = isSmtpReachabilityError(errorMessage)
    const serverSmtpProbe =
      smtpPort && smtpSecure !== undefined && isReachabilityFailure
        ? await probeServerSmtpOverSsh(server, {
            hosts: smtpCandidateHosts,
            port: smtpPort,
            secure: smtpSecure,
          })
        : null

    if (serverSmtpProbe?.success) {
      const warning =
        'Backend direct SMTP probe failed, but SMTP submission was verified from the mail server via SSH. This usually means the backend runtime cannot open outbound SMTP submission sockets.'
      const recoveryMetadata = {
        ...(smtpMetadata ?? {}),
        configuredHost: smtpConfiguredHost || null,
        attemptedHosts: smtpCandidateHosts,
        backendDirectError: errorMessage,
        backendSmtpReachable: false,
        smtpVerifiedFromServer: true,
        serverSmtpProbe,
      }

      await serverRepository.updateStatus(
        organizationId,
        serverId,
        'connected',
        null,
      )

      await logServerConnectionSafe(organizationId, {
        serverId,
        connectionType: 'smtp',
        status: 'success',
        responseTime,
        metadata: recoveryMetadata,
      })

      await createLog({
        organizationId,
        level: 'info',
        category: 'server',
        message: `SMTP submission verified for server "${server.name}" from the mail server after backend direct probe failed`,
        metadata: {
          serverId,
          warning,
          responseTime,
          serverSmtpProbe,
          backendDirectError: errorMessage,
        },
      })

      return {
        connected: true,
        responseTime,
        smtpReachableExternally: true,
        smtpReachableLocally: true,
        provisioningCanContinue: true,
        warning,
      }
    }

    const localProbe =
      smtpPort && isReachabilityFailure
        ? await probeLocalSmtpListener(server, smtpPort)
        : null
    const provisioningCanContinue = Boolean(localProbe?.success)
    const warning = provisioningCanContinue
      ? 'External SMTP is not reachable from the backend, but the server has a local SMTP listener. Domain and inbox provisioning can continue; open the SMTP submission port before sending mail through this server.'
      : undefined
    const persistedStatusMessage = provisioningCanContinue
      ? formatSmtpStatusWarning(errorMessage)
      : formatSmtpStatusError(errorMessage)
    const failureMetadata = {
      ...(smtpMetadata ?? {}),
      ...(localProbe
        ? {
            localSmtpProbe: localProbe,
            provisioningCanContinue,
          }
        : {}),
    }

    await serverRepository.updateStatus(
      organizationId,
      serverId,
      provisioningCanContinue ? 'warning' : 'error',
      persistedStatusMessage,
    )

    await logServerConnectionSafe(organizationId, {
      serverId,
      connectionType: 'smtp',
      status: 'failed',
      responseTime,
      errorMessage,
      metadata: failureMetadata,
    })

    await createLog({
      organizationId,
      level: provisioningCanContinue ? 'warning' : 'error',
      category: 'server',
      message: provisioningCanContinue
        ? `External SMTP test failed for server "${server.name}", but local SMTP is listening`
        : `Connection test failed for server "${server.name}": ${errorMessage}`,
      metadata: {
        serverId,
        error: errorMessage,
        responseTime,
        warning,
        localSmtpProbe: localProbe,
      },
    })

    return {
      connected: false,
      error: errorMessage,
      responseTime,
      smtpReachableExternally: false,
      smtpReachableLocally: localProbe?.success,
      provisioningCanContinue,
      warning,
    }
  }
}

export const getServerMailHealth = async (
  organizationId: string,
  serverId: string,
): Promise<ServerMailHealthResult> => {
  const server = await serverRepository.findById(organizationId, serverId)
  if (!server) {
    throw new Error('Server not found')
  }

  const sshConfig = parseSshConfig(server.sshConfig)
  const target = {
    host: sshConfig?.host ?? server.ipAddress ?? server.hostname,
    port: sshConfig?.port ?? 22,
    username: sshConfig?.username,
  }
  const resultTarget = {
    host: target.host,
    port: target.port,
  }

  if (!config.ssh.provisionPrivateKey) {
    return {
      success: false,
      healthy: false,
      target: resultTarget,
      error:
        'SSH_PROVISION_PRIVATE_KEY is not configured in the backend environment',
    }
  }

  let result: Awaited<ReturnType<typeof execSsh>>
  try {
    result = await execSsh(
      target,
      'sudo -n /usr/local/bin/smtpinfra-mail-health',
    )
  } catch (error) {
    return {
      success: false,
      healthy: false,
      target: resultTarget,
      error:
        error instanceof Error ? error.message : 'Mail health probe failed',
    }
  }

  let health: unknown
  try {
    health = result.stdout ? JSON.parse(result.stdout) : undefined
  } catch {
    health = undefined
  }

  const probeRan = result.code === 0 || result.code === 2

  return {
    success: probeRan,
    healthy: result.code === 0,
    target: resultTarget,
    exitCode: result.code,
    ...(health !== undefined ? { health } : { raw: result.stdout }),
    ...(!probeRan
      ? {
          error:
            result.stderr ||
            result.stdout ||
            'Mail health probe is missing or failed',
        }
      : {}),
  }
}

export const testServerProvisioning = async (
  organizationId: string,
  serverId: string,
): Promise<ServerProvisioningTestResult> => {
  const server = await serverRepository.findById(organizationId, serverId)
  if (!server) {
    throw new Error('Server not found')
  }

  const sshConfig = parseSshConfig(server.sshConfig)
  const target = {
    host: sshConfig?.host ?? server.ipAddress ?? server.hostname,
    port: sshConfig?.port ?? 22,
    username: sshConfig?.username,
  }
  const nameservers =
    resolveMailServerNameservers(
      server.hostname,
      server.ipAddress,
      sshConfig?.nameservers,
    ) ??
    (config.powerdns.nameservers.length > 0
      ? config.powerdns.nameservers.map((host) => ({ host }))
      : [])
  const steps: ServerProvisioningTestStep[] = []

  const finalizeProvisioningResult = async (
    result: ServerProvisioningTestResult,
  ) => {
    const provisioningError = summarizeProvisioningSteps(result.steps)
    const latestServer =
      (await serverRepository.findById(organizationId, serverId)) ?? server
    const keepInitialProvisioningChecking =
      !result.success &&
      shouldKeepInitialProvisioningChecking(latestServer, result)
    const preserveSmtpStatus =
      result.success && hasUnresolvedSmtpStatus(latestServer)
    const nextStatus = result.success
      ? preserveSmtpStatus
        ? latestServer.status
        : 'connected'
      : keepInitialProvisioningChecking
        ? 'checking'
        : 'error'
    const nextErrorMessage = result.success
      ? preserveSmtpStatus
        ? latestServer.errorMessage
        : null
      : provisioningError

    await serverRepository.updateStatus(
      organizationId,
      serverId,
      nextStatus,
      nextErrorMessage,
    )

    await logServerConnectionSafe(organizationId, {
      serverId,
      connectionType: 'provisioning',
      status: result.success ? 'success' : 'failed',
      errorMessage: provisioningError,
      metadata: {
        target: result.target,
        nameservers: result.nameservers,
        steps: result.steps,
      },
    })

    return result
  }

  if (!config.ssh.provisionPrivateKey) {
    return finalizeProvisioningResult({
      success: false,
      target,
      nameservers,
      steps: [
        {
          step: 'ssh',
          success: false,
          error:
            'SSH_PROVISION_PRIVATE_KEY is not configured in the backend environment',
        },
      ],
    })
  }

  try {
    const whoami = await execSsh(target, 'whoami')
    steps.push({
      step: 'ssh',
      success: whoami.code === 0,
      detail: whoami.stdout || 'connected',
      ...(whoami.code !== 0
        ? { error: whoami.stderr || 'SSH connection failed' }
        : {}),
    })

    if (whoami.code !== 0) {
      return finalizeProvisioningResult({
        success: false,
        target,
        nameservers,
        steps,
      })
    }
  } catch (error) {
    steps.push({
      step: 'ssh',
      success: false,
      error: error instanceof Error ? error.message : 'SSH connection failed',
    })
    return finalizeProvisioningResult({
      success: false,
      target,
      nameservers,
      steps,
    })
  }

  try {
    const sudo = await execSsh(target, 'sudo -n true')
    steps.push({
      step: 'sudo',
      success: sudo.code === 0,
      detail: sudo.code === 0 ? 'Passwordless sudo available' : undefined,
      ...(sudo.code !== 0
        ? { error: sudo.stderr || 'Passwordless sudo is required' }
        : {}),
    })

    if (sudo.code !== 0) {
      return finalizeProvisioningResult({
        success: false,
        target,
        nameservers,
        steps,
      })
    }
  } catch (error) {
    steps.push({
      step: 'sudo',
      success: false,
      error: error instanceof Error ? error.message : 'Sudo check failed',
    })
    return finalizeProvisioningResult({
      success: false,
      target,
      nameservers,
      steps,
    })
  }

  const mailboxCommands = await ensureMailboxProvisioningCommands(
    target,
    sshConfig,
  )

  if (
    mailboxCommands.repaired &&
    mailboxCommands.addCommand &&
    mailboxCommands.removeCommand
  ) {
    await serverRepository.update(organizationId, serverId, {
      sshConfig: {
        ...(sshConfig ?? {}),
        mailboxAddCommand: mailboxCommands.addCommand,
        mailboxRemoveCommand: mailboxCommands.removeCommand,
      },
    })
  }

  const checks: Array<{
    step: ServerProvisioningTestStep['step']
    command: string
    detail: string
  }> = [
    {
      step: 'mailbox_add_script',
      command: mailboxCommands.addCommand
        ? `test -x ${mailboxCommands.addCommand}`
        : '',
      detail: mailboxCommands.addCommand
        ? `${mailboxCommands.addCommand} is executable${
            mailboxCommands.repaired ? ' (installed/updated)' : ''
          }`
        : '',
    },
    {
      step: 'mailbox_remove_script',
      command: mailboxCommands.removeCommand
        ? `test -x ${mailboxCommands.removeCommand}`
        : '',
      detail: mailboxCommands.removeCommand
        ? `${mailboxCommands.removeCommand} is executable${
            mailboxCommands.repaired ? ' (installed/updated)' : ''
          }`
        : '',
    },
    {
      step: 'mail_health',
      command: 'sudo -n /usr/local/bin/smtpinfra-mail-health',
      detail:
        'Postfix, Dovecot, OpenDKIM, OpenDMARC, Rspamd, Fail2ban, TLS, and queue probes are installed',
    },
  ]

  for (const check of checks) {
    if (check.step === 'mailbox_add_script' && !mailboxCommands.addCommand) {
      steps.push({
        step: check.step,
        success: false,
        error: `Could not locate mailbox add script. Checked: ${describeMailboxCommandLookup(
          sshConfig,
          'add',
        )}${
          mailboxCommands.repairError
            ? `. Repair failed: ${mailboxCommands.repairError}`
            : ''
        }`,
      })
      continue
    }

    if (
      check.step === 'mailbox_remove_script' &&
      !mailboxCommands.removeCommand
    ) {
      steps.push({
        step: check.step,
        success: false,
        error: `Could not locate mailbox remove script. Checked: ${describeMailboxCommandLookup(
          sshConfig,
          'remove',
        )}${
          mailboxCommands.repairError
            ? `. Repair failed: ${mailboxCommands.repairError}`
            : ''
        }`,
      })
      continue
    }

    try {
      const result = await execSsh(target, check.command)
      steps.push({
        step: check.step,
        success: result.code === 0,
        detail: result.code === 0 ? check.detail : undefined,
        ...(result.code !== 0
          ? {
              error:
                result.stderr ||
                result.stdout ||
                `Command failed: ${check.command}`,
            }
          : {}),
      })
    } catch (error) {
      steps.push({
        step: check.step,
        success: false,
        error: error instanceof Error ? error.message : 'Command failed',
      })
    }
  }

  const powerDnsTargets =
    config.powerdns.targets.length > 0
      ? config.powerdns.targets.map((dnsTarget, index) => ({
          name: dnsTarget.name || dnsTarget.host || `shared-dns-${index + 1}`,
          target: {
            host: dnsTarget.host,
            port: dnsTarget.port,
          },
          pdnsApiKey: dnsTarget.pdnsApiKey,
          shared: true,
        }))
      : [
          {
            name: `${target.host}:${target.port ?? 22}`,
            target,
            pdnsApiKey: sshConfig?.pdnsApiKey,
            shared: false,
          },
        ]

  for (const dnsTarget of powerDnsTargets) {
    try {
      const apiKey = await powerdns.getApiKey(
        dnsTarget.target,
        dnsTarget.pdnsApiKey ?? config.powerdns.apiKey,
      )
      const serverInfo = await powerdns.getLocalServer(dnsTarget.target, apiKey)
      steps.push({
        step: 'powerdns',
        success: true,
        detail:
          serverInfo?.version && serverInfo?.daemon_type
            ? `${dnsTarget.name}: ${serverInfo.daemon_type} ${serverInfo.version}`
            : `${dnsTarget.name}: PowerDNS API reachable`,
      })
    } catch (error) {
      steps.push({
        step: 'powerdns',
        success: false,
        error: `${dnsTarget.name}: ${
          error instanceof Error
            ? error.message
            : 'PowerDNS health check failed'
        }`,
      })
    }
  }

  const authoritativeDnsStep =
    await checkAdvertisedNameserverReachability(nameservers)
  if (authoritativeDnsStep) {
    steps.push(authoritativeDnsStep)
  }

  return finalizeProvisioningResult({
    success: steps.every((step) => step.success),
    target,
    nameservers,
    steps,
  })
}

export const bootstrapExistingServer = async (
  data: BootstrapExistingServerRequest,
): Promise<ServerBootstrapResult> => {
  const server = await serverRepository.findById(
    data.organizationId,
    data.serverId,
  )
  if (!server) {
    throw new Error('Server not found')
  }

  const sshConfig = parseSshConfig(server.sshConfig)
  const target = {
    host: sshConfig?.host ?? server.ipAddress ?? server.hostname,
    port: sshConfig?.port ?? 22,
    username: sshConfig?.username,
  }
  const steps: ServerBootstrapStep[] = []

  const finalize = async (
    result: Omit<ServerBootstrapResult, 'success' | 'target' | 'steps'> & {
      success?: boolean
    } = {},
  ): Promise<ServerBootstrapResult> => {
    const blockingSteps = steps.filter((step) =>
      [
        'ssh',
        'sudo',
        'mail_firewall',
        'mail_bootstrap',
        'provisioning_test',
      ].includes(step.step),
    )
    const success =
      result.success ??
      (blockingSteps.length > 0 && blockingSteps.every((step) => step.success))
    const errorMessage = steps
      .filter((step) => !step.success)
      .map((step) => `${step.step}: ${step.error ?? step.detail ?? 'failed'}`)
      .join(' | ')

    await logServerConnectionSafe(data.organizationId, {
      serverId: data.serverId,
      connectionType: 'bootstrap',
      status: success ? 'success' : 'failed',
      errorMessage: errorMessage || undefined,
      metadata: {
        target,
        steps,
        provisioning: result.provisioning,
      },
    })

    if (!success) {
      await serverRepository.updateStatus(
        data.organizationId,
        data.serverId,
        'error',
        errorMessage || 'Server bootstrap failed',
      )
    }

    return {
      success,
      target,
      steps,
      ...result,
    }
  }

  if (!config.ssh.provisionPrivateKey) {
    steps.push({
      step: 'ssh',
      success: false,
      error:
        'SSH_PROVISION_PRIVATE_KEY is not configured in the backend environment',
    })
    return finalize()
  }

  try {
    const whoami = await execSsh(target, 'whoami')
    steps.push({
      step: 'ssh',
      success: whoami.code === 0,
      detail: whoami.stdout.trim() || 'connected',
      ...(whoami.code !== 0
        ? { error: whoami.stderr || 'SSH connection failed' }
        : {}),
    })
    if (whoami.code !== 0) return finalize()
  } catch (error) {
    steps.push({
      step: 'ssh',
      success: false,
      error: error instanceof Error ? error.message : 'SSH connection failed',
    })
    return finalize()
  }

  try {
    const sudo = await execSsh(target, 'sudo -n true')
    steps.push({
      step: 'sudo',
      success: sudo.code === 0,
      detail: sudo.code === 0 ? 'Passwordless sudo available' : undefined,
      ...(sudo.code !== 0
        ? { error: sudo.stderr || 'Passwordless sudo is required' }
        : {}),
    })
    if (sudo.code !== 0) return finalize()
  } catch (error) {
    steps.push({
      step: 'sudo',
      success: false,
      error: error instanceof Error ? error.message : 'Sudo check failed',
    })
    return finalize()
  }

  if (data.publishPlatformDns) {
    const dnsSteps = await publishPlatformARecord(
      data.organizationId,
      server.hostname,
      server.ipAddress,
    )
    const failures = dnsSteps.filter((step) => !step.success)
    steps.push({
      step: 'platform_dns',
      success: failures.length === 0,
      detail:
        failures.length === 0
          ? `${server.hostname} A ${server.ipAddress} published`
          : undefined,
      ...(failures.length > 0
        ? {
            error: failures
              .map((step) =>
                step.target ? `${step.target}: ${step.error}` : step.error,
              )
              .filter(Boolean)
              .join('; '),
          }
        : {}),
    })
  }

  if (data.setReverseDns) {
    try {
      const ptr = await setHetznerReverseDnsForIp(
        data.organizationId,
        server.ipAddress,
        server.hostname,
      )
      steps.push({
        step: 'reverse_dns',
        success: ptr.success,
        detail: ptr.success
          ? `${server.ipAddress} PTR ${server.hostname}`
          : ptr.skipped
            ? 'Skipped'
            : undefined,
        ...(!ptr.success ? { error: ptr.error } : {}),
      })
    } catch (error) {
      steps.push({
        step: 'reverse_dns',
        success: false,
        error: error instanceof Error ? error.message : 'Reverse DNS failed',
      })
    }
  }

  if (data.installMailStack) {
    const provider = server.provider?.trim().toLowerCase()
    if (provider === 'hetzner' && server.ipAddress) {
      try {
        const firewall = await ensureHetznerMailFirewallForIp(
          data.organizationId,
          server.ipAddress,
          `${server.name || server.hostname}-mail`,
        )
        steps.push({
          step: 'mail_firewall',
          success: firewall.success,
          detail: firewall.success
            ? `Hetzner mail firewall applied to server ${firewall.hetznerServerId}`
            : firewall.skipped
              ? 'Skipped'
              : undefined,
          ...(!firewall.success ? { error: firewall.error } : {}),
        })
      } catch (error) {
        steps.push({
          step: 'mail_firewall',
          success: false,
          error:
            error instanceof Error
              ? error.message
              : 'Hetzner mail firewall sync failed',
        })
      }
    }

    const script = buildExistingServerBootstrapScript(server.hostname)
    const encodedScript = Buffer.from(script).toString('base64')
    const result = await execSsh(
      target,
      `printf '%s' '${encodedScript}' | base64 -d | sudo -n bash`,
    )
    steps.push({
      step: 'mail_bootstrap',
      success: result.code === 0,
      detail:
        result.code === 0
          ? 'Postfix, Dovecot, OpenDKIM, OpenDMARC, PowerDNS, Rspamd, Fail2ban, TLS automation, queue health probe, firewall rules, and mailbox scripts installed'
          : undefined,
      ...(result.code !== 0
        ? {
            error:
              result.stderr ||
              result.stdout ||
              'Mail server bootstrap script failed',
          }
        : {}),
    })

    if (result.code !== 0) return finalize()

    const nextSshConfig = {
      ...(sshConfig ?? {}),
      host: sshConfig?.host ?? server.ipAddress,
      port: sshConfig?.port ?? 22,
      username: sshConfig?.username ?? 'provision',
      mailboxAddCommand: '/usr/local/bin/dovecot-add-mailbox',
      mailboxRemoveCommand: '/usr/local/bin/dovecot-remove-mailbox',
    }
    const currentSmtpConfig = parseRecordObject(server.smtpConfig)
    const currentImapConfig = parseRecordObject(server.imapConfig)

    await serverRepository.update(data.organizationId, data.serverId, {
      provider: server.provider ?? 'hetzner',
      smtpConfig: {
        ...currentSmtpConfig,
        host: server.hostname,
        port: 587,
        secure: false,
        tls: true,
      },
      imapConfig: {
        ...currentImapConfig,
        host: server.hostname,
        port: 993,
        secure: true,
        tls: true,
      },
      sshConfig: nextSshConfig,
    })
  }

  let provisioning: ServerProvisioningTestResult | undefined
  if (data.runProvisioningTest) {
    provisioning = await testServerProvisioning(
      data.organizationId,
      data.serverId,
    )
    steps.push({
      step: 'provisioning_test',
      success: provisioning.success,
      detail: provisioning.success
        ? 'Mailbox provisioning checks passed'
        : undefined,
      ...(provisioning.success
        ? {}
        : { error: summarizeProvisioningSteps(provisioning.steps) }),
    })
  }

  const updatedServer = await serverRepository.findById(
    data.organizationId,
    data.serverId,
  )

  return finalize({
    server: updatedServer,
    provisioning,
  })
}

// Domain operations
export const getDomains = async (
  organizationId: string,
  serverId?: string,
  clientId?: string,
  options?: {
    search?: string
    limit?: number
  },
) => {
  const domains = await domainRepository.getDomainsWithInboxCount(
    organizationId,
    serverId,
    clientId,
    options,
  )
  schedulePendingDomainDnsStatusRefreshes(organizationId, domains)

  return domains.map(({ serverSshConfig, serverHostname, ...domain }) => ({
    ...domain,
    serverHostname,
    nameserverSummary: summarizeNameservers(serverSshConfig, serverHostname),
  }))
}

export const getDomain = async (organizationId: string, domainId: string) => {
  return await domainRepository.findById(organizationId, domainId)
}

async function createDomainRecord(data: CreateDomainRequest) {
  // Check if domain already exists
  const existing = await domainRepository.findByName(
    data.organizationId,
    data.name,
  )
  if (existing) {
    throw new Error('Domain already exists')
  }

  const server = await serverRepository.findById(
    data.organizationId,
    data.serverId,
  )
  if (!server) {
    throw new Error('Server not found')
  }

  const clientId = await ensureClientExists(
    data.organizationId,
    data.clientId ?? (server as { clientId?: string | null }).clientId ?? null,
  )

  const domain = await domainRepository.create({
    organizationId: data.organizationId,
    serverId: data.serverId,
    clientId,
    name: data.name,
    dnsRecords: data.dnsRecords || {},
    dnsStatus: {},
  })

  await createLogSafe({
    organizationId: data.organizationId,
    level: 'info',
    category: 'server',
    message: `Domain "${data.name}" created`,
    metadata: { domainId: domain.id, serverId: data.serverId },
  })

  return domain
}

export const completeDomainProvisioning = async (
  domainId: string,
  data: Pick<
    CreateDomainRequest,
    | 'organizationId'
    | 'serverId'
    | 'clientId'
    | 'name'
    | 'primaryDomain'
    | 'dnsRecords'
    | 'updateRegistrarNameservers'
  >,
): Promise<DomainProvisionResult> => {
  let result: DomainProvisionResult

  try {
    result = await provisionDomainDns(
      data.organizationId,
      data.serverId,
      data.name,
      undefined,
      data.clientId,
      data.primaryDomain,
    )
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown provisioning error'
    result = {
      success: false,
      dkimSelector: 'default',
      dkimPublicKey: null,
      steps: [
        {
          step: 'domain_provisioning',
          success: false,
          error: message,
        },
      ],
      dnsRecords: {
        a: null,
        aaaa: null,
        nameservers: [],
        spf: '',
        dkim: null,
        dmarc: '',
        mx: [],
        urlForwarding: null,
      },
    }
  }

  const authoritativeDnsStep = await checkServerAuthoritativeDnsForProvisioning(
    data.organizationId,
    data.serverId,
  )
  if (authoritativeDnsStep) {
    result = {
      ...result,
      success: result.success && authoritativeDnsStep.success,
      steps: [...result.steps, authoritativeDnsStep],
    }
  }

  if (data.updateRegistrarNameservers) {
    const registrarStep = await updateRegistrarNameserversForProvisioning(
      data.organizationId,
      data.name,
      result.dnsRecords.nameservers,
    )
    if (registrarStep) {
      result = {
        ...result,
        success: result.success && registrarStep.success,
        steps: [...result.steps, registrarStep],
      }
    }
  }

  const dnsRecords: Record<string, unknown> = { ...(data.dnsRecords || {}) }
  if (result.dnsRecords.a) {
    dnsRecords.a = result.dnsRecords.a
  }
  if (result.dnsRecords.aaaa) {
    dnsRecords.aaaa = result.dnsRecords.aaaa
  }
  if (result.dnsRecords.nameservers.length > 0) {
    dnsRecords.nameservers = result.dnsRecords.nameservers
  }
  if (result.dnsRecords.spf) {
    dnsRecords.spf = result.dnsRecords.spf
  }
  if (result.dnsRecords.dkim) {
    dnsRecords.dkim = {
      selector: result.dnsRecords.dkim.selector,
      publicKey: result.dnsRecords.dkim.publicKey,
      host: result.dnsRecords.dkim.host,
    }
  }
  if (result.dnsRecords.dmarc) {
    dnsRecords.dmarc = result.dnsRecords.dmarc
  }
  if (result.dnsRecords.mx.length > 0) {
    dnsRecords.mx = result.dnsRecords.mx
  }
  if (result.dnsRecords.urlForwarding) {
    dnsRecords.urlForwarding = result.dnsRecords.urlForwarding
  }

  const failedSteps = result.steps.filter((step) => !step.success)
  const dnsStatus: Record<string, unknown> = {
    provisioned: result.success,
    provisionedAt: new Date().toISOString(),
    provisionSteps: result.steps,
  }
  if (result.dnsRecords.urlForwarding) {
    dnsStatus.urlForwarding = {
      required: true,
      configured: result.dnsRecords.urlForwarding.status === 'configured',
      status: result.dnsRecords.urlForwarding.status,
      target: result.dnsRecords.urlForwarding.target,
      hosts: result.dnsRecords.urlForwarding.hosts,
      source: result.dnsRecords.urlForwarding.source,
      error: result.dnsRecords.urlForwarding.error,
      checkedAt: new Date().toISOString(),
    }
  }

  if (failedSteps.length > 0) {
    dnsStatus.provisionError = failedSteps
      .map((step) =>
        step.target ? `${step.target}: ${step.error}` : step.error,
      )
      .filter(Boolean)
      .join('; ')
  }

  await domainRepository.update(data.organizationId, domainId, {
    dnsRecords,
    dnsStatus,
    verifiedAt: null,
  })

  if (failedSteps.length > 0) {
    await createLog({
      organizationId: data.organizationId,
      level: 'warning',
      category: 'server',
      message: `DNS provisioning partially failed for "${data.name}": ${failedSteps.map((step) => step.step).join(', ')}`,
      metadata: { domainId, steps: result.steps },
    })
  } else {
    await createLog({
      organizationId: data.organizationId,
      level: 'info',
      category: 'server',
      message: `DNS fully provisioned for "${data.name}" (authoritative DNS + DKIM + OpenDKIM + Postfix)`,
      metadata: { domainId, dkimSelector: result.dkimSelector },
    })

    await refreshDomainDnsStatusAfterProvisioning(
      data.organizationId,
      domainId,
      data.name,
    )
  }

  return result
}

export const createDomain = async (data: CreateDomainRequest) => {
  const domain = await createDomainRecord(data)

  void completeDomainProvisioning(domain.id, data).catch((err) => {
    logger.warn(
      { error: err, domain: data.name },
      'Background DNS provisioning failed',
    )
  })

  return domain
}

export const createDomainWithProvisioning = async (
  data: CreateDomainRequest,
) => {
  const domain = await createDomainRecord(data)
  const provisioning = await completeDomainProvisioning(domain.id, data)
  return { domain, provisioning }
}

export const reprovisionDomain = async (
  organizationId: string,
  domainId: string,
  options: {
    updateRegistrarNameservers?: boolean
  } = {},
) => {
  const domain = await domainRepository.findById(organizationId, domainId)
  if (!domain) {
    throw new Error('Domain not found')
  }

  const existingDnsRecords = parseRecordObject(domain.dnsRecords)
  const provisioning = await completeDomainProvisioning(domain.id, {
    organizationId,
    serverId: domain.serverId,
    clientId: domain.clientId ?? undefined,
    name: domain.name,
    dnsRecords: existingDnsRecords,
    primaryDomain: getStoredRequestForwardingPrimaryDomain(existingDnsRecords),
    updateRegistrarNameservers: options.updateRegistrarNameservers ?? false,
  })
  const updatedDomain = await domainRepository.findById(
    organizationId,
    domainId,
  )

  return { domain: updatedDomain, provisioning }
}

export const updateDomain = async (
  organizationId: string,
  domainId: string,
  data: Omit<UpdateDomainRequest, 'organizationId' | 'domainId'>,
) => {
  const updateData: Record<string, unknown> = {}

  if (data.clientId !== undefined) {
    updateData.clientId = await ensureClientExists(
      organizationId,
      data.clientId ?? null,
    )
  }

  if (data.dnsRecords) {
    updateData.dnsRecords = data.dnsRecords
  }

  const domain = await domainRepository.update(
    organizationId,
    domainId,
    updateData,
  )

  if (domain && data.clientId !== undefined) {
    await inboxRepository.updateClientByDomainIds(
      organizationId,
      [domainId],
      updateData.clientId as string | null,
    )
  }

  return domain
}

export const bulkDomainOperation = async (data: BulkDomainOperationRequest) => {
  const domainIds = [...new Set(data.domainIds)]

  if (data.action === 'delete') {
    let deleted = 0

    for (const domainId of domainIds) {
      const removed = await deleteDomain(data.organizationId, domainId)
      if (removed) deleted += 1
    }

    return {
      success: true,
      updated: deleted,
      skipped: domainIds.length - deleted,
      inboxesUpdated: 0,
    }
  }

  const clientId =
    data.action === 'assign_client'
      ? await ensureClientExists(data.organizationId, data.clientId ?? null)
      : null

  const domains = await domainRepository.updateClientByIds(
    data.organizationId,
    domainIds,
    clientId,
  )
  const updatedDomainIds = domains.map((domain) => domain.id)
  const inboxesUpdated = await inboxRepository.updateClientByDomainIds(
    data.organizationId,
    updatedDomainIds,
    clientId,
  )

  if (domains.length > 0) {
    await createLogSafe({
      organizationId: data.organizationId,
      level: 'info',
      category: 'server',
      message:
        data.action === 'assign_client'
          ? `Assigned ${domains.length} domain${domains.length === 1 ? '' : 's'} to client`
          : `Cleared client assignment for ${domains.length} domain${domains.length === 1 ? '' : 's'}`,
      metadata: {
        domainIds: updatedDomainIds,
        clientId,
        inboxesUpdated,
      },
    })
  }

  return {
    success: true,
    updated: domains.length,
    skipped: domainIds.length - domains.length,
    inboxesUpdated,
  }
}

export const deleteDomain = async (
  organizationId: string,
  domainId: string,
) => {
  const domain = await domainRepository.findById(organizationId, domainId)
  if (!domain) {
    return false
  }

  // Inbox rows cascade off the domain at the database level, so deleting the
  // domain silently drops every inbox row while their mailboxes stay live on
  // the mail server. Deprovision them first so the cascade cannot orphan them.
  const domainInboxes = await inboxRepository.findByDomainId(
    organizationId,
    domainId,
  )
  const orphaned: Array<{ email: string; error: string }> = []

  for (const inbox of domainInboxes) {
    try {
      await deprovisionMailbox(inbox.serverId, inbox.email)
    } catch (error) {
      orphaned.push({
        email: inbox.email,
        error: error instanceof Error ? error.message : 'unknown error',
      })
    }
  }

  if (orphaned.length > 0) {
    await createLogSafe({
      organizationId,
      level: 'error',
      category: 'server',
      message: `Refused to delete domain "${domain.name}": ${orphaned.length} mailbox${orphaned.length === 1 ? '' : 'es'} could not be removed from the server`,
      metadata: { domainId, orphaned: orphaned.slice(0, 10) },
    })
    throw new Error(
      `Cannot delete ${domain.name}: ${orphaned.length} mailbox${
        orphaned.length === 1 ? '' : 'es'
      } could not be removed from the mail server (${orphaned
        .slice(0, 3)
        .map((item) => `${item.email}: ${item.error}`)
        .join(
          '; ',
        )}). Deleting the domain would leave them working on the server.`,
    )
  }

  const deleted = await domainRepository.remove(organizationId, domainId)

  if (deleted) {
    await createLog({
      organizationId,
      level: 'info',
      category: 'server',
      message: `Domain "${domain.name}" deleted`,
      metadata: { domainId, mailboxesDeprovisioned: domainInboxes.length },
    })

    // Deprovision the authoritative DNS zone and mail-server OpenDKIM/Postfix config.
    deprovisionDomainDns(organizationId, domain.serverId, domain.name).catch(
      (err) => {
        logger.warn(
          { error: err, domain: domain.name },
          'Background DNS deprovisioning failed',
        )
      },
    )
  }

  return deleted
}

const DNS_NOT_FOUND_CODES = new Set(['ENODATA', 'ENOTFOUND', 'ENODOMAIN'])

function getDnsErrorCode(error: unknown): string | undefined {
  return typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as DnsLookupError).code === 'string'
    ? (error as DnsLookupError).code
    : undefined
}

function describeDnsLookupError(
  recordType: string,
  queryName: string,
  error: unknown,
): { message: string; code?: string } {
  const code = getDnsErrorCode(error)

  if (code && DNS_NOT_FOUND_CODES.has(code)) {
    return {
      code,
      message: `No ${recordType} record found for ${queryName}`,
    }
  }

  if (code === 'ESERVFAIL') {
    return {
      code,
      message: `DNS lookup returned SERVFAIL for ${queryName}. Check nameserver delegation, DNSSEC, and authoritative nameserver health.`,
    }
  }

  if (code === 'ETIMEOUT' || code === 'EAI_AGAIN') {
    return {
      code,
      message: `DNS lookup timed out for ${queryName}. Try again after propagation or check authoritative nameserver reachability.`,
    }
  }

  if (code === 'ECONNREFUSED') {
    return {
      code,
      message: `DNS resolver refused the lookup for ${queryName}. Check resolver or authoritative nameserver availability.`,
    }
  }

  return {
    code,
    message:
      error instanceof Error
        ? error.message
        : `Failed to check ${recordType} record for ${queryName}`,
  }
}

function joinTxtRecords(records: string[][]): string[] {
  return records.map((record) => record.join(''))
}

async function resolveTxtStrings(
  queryName: string,
  recordType: string,
): Promise<{ records: string[] } | { error: string; code?: string }> {
  try {
    return { records: joinTxtRecords(await dns.resolveTxt(queryName)) }
  } catch (error) {
    const described = describeDnsLookupError(recordType, queryName, error)
    return { error: described.message, code: described.code }
  }
}

async function resolveDelegation(
  domainName: string,
  checkedAt: string,
  expectedNameservers: string[] = [],
): Promise<DnsDelegationStatus> {
  try {
    const nameservers = uniqueNameserverHosts(await dns.resolveNs(domainName))
    if (nameservers.length === 0) {
      return {
        verified: false,
        error: `No NS records found for ${domainName}`,
        ...(expectedNameservers.length > 0 ? { expectedNameservers } : {}),
        checkedAt,
      }
    }

    if (expectedNameservers.length > 0) {
      const normalizedExpected = uniqueNameserverHosts(expectedNameservers)
      const matches =
        nameservers.length === normalizedExpected.length &&
        nameservers.every((nameserver) =>
          normalizedExpected.includes(nameserver),
        )

      if (!matches) {
        return {
          verified: false,
          nameservers,
          expectedNameservers: normalizedExpected,
          error: `Expected ${normalizedExpected.join(', ')} but found ${nameservers.join(', ')}`,
          checkedAt,
        }
      }
    }

    return {
      verified: true,
      nameservers,
      ...(expectedNameservers.length > 0
        ? { expectedNameservers: uniqueNameserverHosts(expectedNameservers) }
        : {}),
      checkedAt,
    }
  } catch (error) {
    const described = describeDnsLookupError('NS', domainName, error)
    return {
      verified: false,
      error: described.message,
      code: described.code,
      ...(expectedNameservers.length > 0
        ? { expectedNameservers: uniqueNameserverHosts(expectedNameservers) }
        : {}),
      checkedAt,
    }
  }
}

function getStoredDkimSelector(dnsRecords: Record<string, unknown>) {
  const dkimRecord = dnsRecords.dkim
  if (!dkimRecord || typeof dkimRecord !== 'object') return undefined

  const dkim = dkimRecord as { selector?: unknown; host?: unknown }
  if (typeof dkim.selector === 'string' && dkim.selector.trim()) {
    return dkim.selector.trim()
  }

  if (typeof dkim.host === 'string' && dkim.host.trim()) {
    return dkim.host.split('._domainkey')[0]
  }

  return undefined
}

function baseDnsRecordStatus(
  query: string,
  checkedAt: string,
  selector?: string,
): DnsAuthRecordStatus {
  return {
    verified: false,
    checkedAt,
    query,
    ...(selector ? { selector } : {}),
  }
}

function setDnsRecordError(
  status: DnsAuthRecordStatus,
  error: string,
  code?: string,
) {
  status.error = error
  if (code) status.code = code
}

/**
 * A DKIM record whose `p=` value does not parse as a public key is worse than
 * no record at all: the sender still signs, every receiver fails the
 * signature, and the mail looks spoofed.
 *
 * This is not hypothetical - a PowerDNS TXT-chunking bug published 23 of 25
 * live domains with keys truncated at the 255-byte character-string limit,
 * and the old check (presence of `v=DKIM1`) reported every one of them as
 * verified.
 */
const validateDkimPublicKey = (
  record: string,
): { valid: boolean; error?: string } => {
  const p = record.match(/[;\s]p=([A-Za-z0-9+/=]*)/)?.[1]

  if (p === undefined)
    return { valid: false, error: 'DKIM record has no p= tag' }
  if (p === '')
    return { valid: false, error: 'DKIM key is revoked (p= is empty)' }

  try {
    createPublicKey({
      key: `-----BEGIN PUBLIC KEY-----\n${p.replace(/(.{64})/g, '$1\n')}\n-----END PUBLIC KEY-----\n`,
      format: 'pem',
      type: 'spki',
    })
  } catch {
    return {
      valid: false,
      error: `DKIM public key is malformed or truncated (${p.length} base64 chars; a 2048-bit key is ~392 and ends in IDAQAB). Republish the record - TXT strings are capped at 255 bytes and long keys must be split into multiple quoted chunks.`,
    }
  }

  return { valid: true }
}

export const verifyDomainDns = async (
  organizationId: string,
  domainId: string,
) => {
  const domain = await domainRepository.findById(organizationId, domainId)
  if (!domain) {
    throw new Error('Domain not found')
  }

  const domainName = domain.name
  const checkedAt = new Date().toISOString()
  const existingDnsStatus = parseRecordObject(domain.dnsStatus)
  const storedDnsRecords = parseRecordObject(domain.dnsRecords)
  const storedSelector = getStoredDkimSelector(storedDnsRecords)
  const server = await serverRepository.findById(
    organizationId,
    domain.serverId,
  )
  const expectedNameservers = resolveExpectedDomainNameservers(domain, server)

  const dnsStatus: DomainDnsVerificationStatus = {
    spf: baseDnsRecordStatus(domainName, checkedAt),
    dkim: baseDnsRecordStatus(
      storedSelector
        ? `${storedSelector}._domainkey.${domainName}`
        : `default._domainkey.${domainName}`,
      checkedAt,
      storedSelector,
    ),
    dmarc: baseDnsRecordStatus(`_dmarc.${domainName}`, checkedAt),
    delegation: await resolveDelegation(
      domainName,
      checkedAt,
      expectedNameservers,
    ),
    publicDnsVerified: false,
    publicDnsCheckedAt: checkedAt,
  }

  // Check SPF record
  const spfLookup = await resolveTxtStrings(domainName, 'SPF TXT')
  if ('error' in spfLookup) {
    setDnsRecordError(dnsStatus.spf, spfLookup.error, spfLookup.code)
  } else {
    const spfRecords = spfLookup.records.filter((record) =>
      /^v=spf1\b/i.test(record),
    )
    if (spfRecords.length === 1) {
      dnsStatus.spf = {
        verified: true,
        record: spfRecords[0],
        query: domainName,
        checkedAt,
      }
    } else if (spfRecords.length > 1) {
      setDnsRecordError(
        dnsStatus.spf,
        'Multiple SPF records found. Publish exactly one SPF TXT record.',
      )
    } else {
      dnsStatus.spf.error = 'No SPF record found'
    }
  }

  // Check DKIM record using the provisioned selector first.
  const dkimSelectors = storedSelector
    ? [storedSelector]
    : ['default', 'google', 'selector1', 'selector2', 'k1', 'dkim', 'mail']

  let firstDkimLookupError:
    | { selector: string; error: string; code?: string; query: string }
    | undefined

  for (const selector of dkimSelectors) {
    const dkimDomain = `${selector}._domainkey.${domainName}`
    const dkimLookup = await resolveTxtStrings(dkimDomain, 'DKIM TXT')
    if ('error' in dkimLookup) {
      if (
        dkimLookup.code &&
        !DNS_NOT_FOUND_CODES.has(dkimLookup.code) &&
        !firstDkimLookupError
      ) {
        firstDkimLookupError = {
          selector,
          error: dkimLookup.error,
          code: dkimLookup.code,
          query: dkimDomain,
        }
        break
      }
      continue
    }

    const dkimRecord = dkimLookup.records.find((record) =>
      /^v=DKIM1\b/i.test(record),
    )
    if (dkimRecord) {
      const keyCheck = validateDkimPublicKey(dkimRecord)
      dnsStatus.dkim = {
        verified: keyCheck.valid,
        record: dkimRecord,
        selector,
        query: dkimDomain,
        checkedAt,
        ...(keyCheck.error ? { error: keyCheck.error } : {}),
      }
      break
    }
  }

  if (!dnsStatus.dkim.verified) {
    if (firstDkimLookupError) {
      dnsStatus.dkim.query = firstDkimLookupError.query
      dnsStatus.dkim.selector = firstDkimLookupError.selector
      setDnsRecordError(
        dnsStatus.dkim,
        firstDkimLookupError.error,
        firstDkimLookupError.code,
      )
    } else {
      dnsStatus.dkim.error = storedSelector
        ? `No DKIM record found for selector "${storedSelector}"`
        : 'No DKIM record found for common selectors'
    }
  }

  // Check DMARC record
  const dmarcDomain = `_dmarc.${domainName}`
  const dmarcLookup = await resolveTxtStrings(dmarcDomain, 'DMARC TXT')
  if ('error' in dmarcLookup) {
    setDnsRecordError(dnsStatus.dmarc, dmarcLookup.error, dmarcLookup.code)
  } else {
    const dmarcRecord = dmarcLookup.records.find((record) =>
      /^v=DMARC1\b/i.test(record),
    )
    if (dmarcRecord) {
      if (/(^|;)\s*p\s*=/i.test(dmarcRecord)) {
        dnsStatus.dmarc = {
          verified: true,
          record: dmarcRecord,
          query: dmarcDomain,
          checkedAt,
        }
      } else {
        setDnsRecordError(
          dnsStatus.dmarc,
          'DMARC record is missing a p= policy',
        )
      }
    } else {
      dnsStatus.dmarc.error = 'No DMARC record found'
    }
  }

  // Determine overall verification status
  const allVerified =
    dnsStatus.delegation.verified &&
    dnsStatus.spf.verified &&
    dnsStatus.dkim.verified &&
    dnsStatus.dmarc.verified
  dnsStatus.publicDnsVerified = allVerified
  const verifiedAt = allVerified ? new Date() : null

  await createLog({
    organizationId,
    level: allVerified ? 'info' : 'warning',
    category: 'server',
    message: `DNS verification for "${domainName}": NS=${dnsStatus.delegation.verified}, SPF=${dnsStatus.spf.verified}, DKIM=${dnsStatus.dkim.verified}, DMARC=${dnsStatus.dmarc.verified}`,
    metadata: { domainId, dnsStatus },
  })

  return await domainRepository.updateDnsStatus(
    organizationId,
    domainId,
    {
      ...existingDnsStatus,
      ...dnsStatus,
    },
    verifiedAt,
  )
}

export const bulkImportDomains = async (data: BulkImportDomainsRequest) => {
  const [servers, clients] = await Promise.all([
    serverRepository.findAll(data.organizationId),
    clientRepository.findAll(data.organizationId),
  ])
  const serverById = new Map(servers.map((server) => [server.id, server]))
  const clientById = new Map(clients.map((client) => [client.id, client]))
  const resolveClient = createClientResolver(clients)

  const resolveServer = (ref?: string) => {
    if (!ref) return undefined
    const normalized = ref.trim().toLowerCase()
    const matches = servers.filter(
      (server) =>
        server.id === ref ||
        server.name.toLowerCase() === normalized ||
        server.hostname.toLowerCase() === normalized ||
        server.ipAddress.toLowerCase() === normalized,
    )

    if (matches.length > 1) {
      throw new Error(`Server reference is ambiguous: ${ref}`)
    }

    return matches[0]
  }

  const defaultServer = data.serverId
    ? serverById.get(data.serverId)
    : undefined
  const defaultClient = data.clientId
    ? clientById.get(data.clientId)
    : undefined
  if (data.serverId && !defaultServer) {
    throw new Error(`Server not found for serverId ${data.serverId}`)
  }
  if (data.clientId && !defaultClient) {
    throw new Error(`Client not found for clientId ${data.clientId}`)
  }

  const parsedRows = parseImportRows(
    data.csvContent,
    DOMAIN_IMPORT_COLUMNS,
    mapHeaderlessDomainRow,
  )

  if (parsedRows.length === 0) {
    throw new Error('CSV has no data rows')
  }

  const results: BulkDomainImportResult[] = []
  let created = 0
  let createdWithErrors = 0
  let skipped = 0
  let failed = 0
  let inboxCreated = 0
  let inboxSkipped = 0
  let inboxFailed = 0
  const autoCreateInboxes = data.autoCreateInboxes ?? true
  const shouldWaitForDns = data.waitForProvisioning || autoCreateInboxes

  const addInboxTotals = (
    inboxes: BulkDomainImportResult['inboxes'] | undefined,
  ) => {
    if (!inboxes) return
    inboxCreated += inboxes.created
    inboxSkipped += inboxes.skipped
    inboxFailed += inboxes.failed
  }

  for (const { rowNumber, row: rawRow } of parsedRows) {
    try {
      const row = normalizeRow(rawRow)
      const domainName = pickField(row, ['domain', 'domainName', 'name'])
        ?.trim()
        .toLowerCase()

      if (!domainName) {
        throw new Error('Row must include a domain column')
      }

      const serverRef =
        pickField(row, ['serverId', 'server', 'serverHostname', 'hostname']) ??
        defaultServer?.id
      const server = serverRef ? resolveServer(serverRef) : defaultServer

      if (!server) {
        throw new Error(
          `Server not found for reference ${serverRef ?? '(missing)'}`,
        )
      }

      const clientRef =
        pickField(row, ['clientId', 'client', 'clientSlug']) ??
        defaultClient?.id ??
        (server as { clientId?: string | null }).clientId ??
        undefined
      const client = clientRef ? resolveClient(clientRef) : undefined

      if (clientRef && !client) {
        throw new Error(`Client not found for reference ${clientRef}`)
      }

      const primaryDomain = pickForwardingPrimaryDomain(row, data.primaryDomain)

      const existing = await domainRepository.findByName(
        data.organizationId,
        domainName,
      )

      if (existing) {
        if (data.skipExisting) {
          let existingDomain =
            client &&
            (existing as { clientId?: string | null }).clientId !== client.id
              ? ((await domainRepository.update(
                  data.organizationId,
                  existing.id,
                  {
                    clientId: client.id,
                  },
                )) ?? existing)
              : existing
          if (client && existingDomain.id) {
            await inboxRepository.updateClientByDomainIds(
              data.organizationId,
              [existingDomain.id],
              client.id,
            )
          }

          const existingServer = serverById.get(existing.serverId)
          if (!existingServer) {
            throw new Error(
              `Server not found for existing domain ${domainName}`,
            )
          }

          let existingProvisioning: DomainProvisionResult | undefined
          const needsProvisioningRefresh = shouldRefreshDomainProvisioning(
            existingDomain,
            existingServer,
          )
          if (needsProvisioningRefresh) {
            if (shouldWaitForDns) {
              const reprovisioned = await reprovisionDomain(
                data.organizationId,
                existingDomain.id,
                {
                  updateRegistrarNameservers: data.updateRegistrarNameservers,
                },
              )
              existingDomain =
                (reprovisioned.domain as DomainRecord | undefined) ??
                existingDomain
              existingProvisioning = reprovisioned.provisioning
            } else {
              void reprovisionDomain(data.organizationId, existingDomain.id, {
                updateRegistrarNameservers: data.updateRegistrarNameservers,
              }).catch((error) => {
                logger.warn(
                  {
                    error,
                    organizationId: data.organizationId,
                    domainId: existingDomain.id,
                    domain: existingDomain.name,
                  },
                  'Background reprovisioning failed for existing domain',
                )
              })

              skipped += 1
              results.push({
                rowNumber,
                domain: domainName,
                serverId: existingDomain.serverId,
                status: 'skipped',
                detail:
                  'Domain already exists. DNS reprovisioning has been queued in the background.',
              })
              continue
            }
          }

          const activationStatus = shouldWaitForDns
            ? getDomainInboxActivationStatus(
                existingDomain,
                existingServer,
                existingProvisioning,
              )
            : undefined
          if (activationStatus?.state === 'failed') {
            failed += 1
            results.push({
              rowNumber,
              domain: domainName,
              serverId: existingDomain.serverId,
              status: 'failed',
              detail: `Domain already exists, but DNS provisioning is not ready: ${activationStatus.detail}.${
                autoCreateInboxes ? ' Inbox creation skipped.' : ''
              }`,
            })
            continue
          }

          if (shouldWaitForDns) {
            existingDomain =
              (await verifyDomainDns(data.organizationId, existingDomain.id)) ??
              existingDomain
          }

          const verifiedActivationStatus = shouldWaitForDns
            ? getDomainInboxActivationStatus(existingDomain, existingServer)
            : undefined
          if (verifiedActivationStatus?.state === 'pending') {
            skipped += 1
            results.push({
              rowNumber,
              domain: domainName,
              serverId: existingDomain.serverId,
              status: 'skipped',
              detail: `Domain already exists. ${verifiedActivationStatus.detail}${
                autoCreateInboxes ? ' Inbox creation skipped for now.' : ''
              }`,
            })
            continue
          }

          const inboxes = autoCreateInboxes
            ? await createStandardInboxesForDomain({
                organizationId: data.organizationId,
                rowNumber,
                row,
                server: existingServer,
                domain: existingDomain,
                ...(client ? { client } : {}),
                request: {
                  ...data,
                  skipConnectionTests: true,
                },
              })
            : undefined
          addInboxTotals(inboxes)
          skipped += 1
          results.push({
            rowNumber,
            domain: domainName,
            serverId: existingDomain.serverId,
            status: 'skipped',
            detail: appendInboxSummary('Domain already exists', inboxes),
            ...(inboxes ? { inboxes } : {}),
          })
          continue
        }

        throw new Error('Domain already exists')
      }

      if (data.waitForProvisioning || autoCreateInboxes) {
        const { domain, provisioning } = await createDomainWithProvisioning({
          organizationId: data.organizationId,
          serverId: server.id,
          ...(client ? { clientId: client.id } : {}),
          ...(primaryDomain ? { primaryDomain } : {}),
          updateRegistrarNameservers: data.updateRegistrarNameservers,
          name: domainName,
        })

        const activationStatus = getDomainInboxActivationStatus(
          domain,
          server,
          provisioning,
        )
        if (activationStatus.state === 'failed') {
          createdWithErrors += 1
          failed += 1
          results.push({
            rowNumber,
            domain: domain.name,
            serverId: domain.serverId,
            status: 'failed',
            detail: `Domain created, but DNS provisioning is not ready: ${activationStatus.detail}.${
              autoCreateInboxes ? ' Inbox creation skipped.' : ''
            }`,
            provisioning,
          })
          continue
        }

        const verifiedDomain = autoCreateInboxes
          ? ((await verifyDomainDns(data.organizationId, domain.id)) ?? domain)
          : domain
        const verifiedActivationStatus = autoCreateInboxes
          ? getDomainInboxActivationStatus(verifiedDomain, server, provisioning)
          : activationStatus

        if (autoCreateInboxes && verifiedActivationStatus.state === 'pending') {
          created += 1
          results.push({
            rowNumber,
            domain: verifiedDomain.name,
            serverId: verifiedDomain.serverId,
            status: 'created',
            detail: `Domain created and DNS staged. ${verifiedActivationStatus.detail} Inbox creation skipped for now.`,
            provisioning,
          })
          continue
        }

        const inboxes = autoCreateInboxes
          ? await createStandardInboxesForDomain({
              organizationId: data.organizationId,
              rowNumber,
              row,
              server,
              domain: verifiedDomain,
              ...(client ? { client } : {}),
              request: {
                ...data,
                skipConnectionTests: true,
              },
            })
          : undefined
        addInboxTotals(inboxes)

        created += 1
        const detail = provisioning.success
          ? 'Domain created and DNS provisioned'
          : 'Domain created; provisioning reported warnings'
        results.push({
          rowNumber,
          domain: verifiedDomain.name,
          serverId: verifiedDomain.serverId,
          status: 'created',
          detail: appendInboxSummary(detail, inboxes),
          provisioning,
          ...(inboxes ? { inboxes } : {}),
        })
        continue
      }

      const domain = await createDomain({
        organizationId: data.organizationId,
        serverId: server.id,
        ...(client ? { clientId: client.id } : {}),
        ...(primaryDomain ? { primaryDomain } : {}),
        updateRegistrarNameservers: data.updateRegistrarNameservers,
        name: domainName,
      })

      created += 1
      results.push({
        rowNumber,
        domain: domain.name,
        serverId: domain.serverId,
        status: 'created',
        detail: 'Domain created and queued for provisioning',
      })
    } catch (error) {
      failed += 1
      results.push({
        rowNumber,
        status: 'failed',
        detail: error instanceof Error ? error.message : 'Import failed',
      })
    }
  }

  return {
    success: failed === 0 && inboxFailed === 0,
    created,
    createdWithErrors,
    skipped,
    failed,
    inboxCreated,
    inboxSkipped,
    inboxFailed,
    results,
  }
}

// Inbox operations
export const getInboxes = async (
  organizationId: string,
  serverId?: string,
  domainId?: string,
  clientId?: string,
  options?: {
    search?: string
    limit?: number
  },
) => {
  return await inboxRepository.getInboxesWithDomainInfo(
    organizationId,
    serverId,
    domainId,
    clientId,
    options,
  )
}

export const getInbox = async (organizationId: string, inboxId: string) => {
  return await inboxRepository.findById(organizationId, inboxId)
}

const DEFAULT_INBOX_LIMITS = {
  dailyLimit: 100,
  hourlyLimit: 20,
  minDelay: 60,
  maxDelay: 180,
} as const

async function createStandardInboxesForDomain(data: {
  organizationId: string
  rowNumber: number
  row: CsvRow
  server: ServerRecord
  domain: DomainRecord
  client?: ClientRecord
  request: {
    inboxNames?: Array<{
      firstName?: string
      lastName?: string
    }>
    inboxFirstName?: string
    inboxLastName?: string
    skipConnectionTests?: boolean
  }
}) {
  const identities = resolveBulkDomainInboxIdentities(data.row, data.request)
  const results: BulkInboxImportResult[] = []
  let created = 0
  let skipped = 0
  let failed = 0

  for (const { localPart, displayName } of buildStandardBulkDomainLocalParts(
    identities,
  )) {
    const email = buildEmail(localPart, data.domain.name)
    if (!email) {
      failed += 1
      results.push({
        rowNumber: data.rowNumber,
        status: 'failed',
        detail: `Could not build email for ${data.domain.name}`,
      })
      continue
    }

    try {
      const existing = await inboxRepository.findByEmail(
        data.organizationId,
        email,
      )
      if (existing) {
        skipped += 1
        results.push({
          rowNumber: data.rowNumber,
          email,
          status: 'skipped',
          detail: `Inbox already exists (${existing.id})`,
        })
        continue
      }

      const { inbox, provisioning } = await createInboxWithProvisioning({
        organizationId: data.organizationId,
        serverId: data.server.id,
        domainId: data.domain.id,
        ...(data.client ? { clientId: data.client.id } : {}),
        email,
        displayName: displayName || localPart,
        sendingLimits: DEFAULT_INBOX_LIMITS,
      })
      const testResult = data.request.skipConnectionTests
        ? undefined
        : await testCreatedInboxConnection(data.organizationId, inbox.id)

      created += 1
      results.push({
        rowNumber: data.rowNumber,
        email: inbox.email,
        status: 'created',
        detail: `${
          provisioning.success
            ? 'Inbox created and provisioned'
            : 'Inbox created; provisioning reported warnings'
        }${
          testResult
            ? `; ${testResult.summary}`
            : '; Connection test skipped in bulk mode'
        }`,
        provisioning,
        ...(testResult?.connectionTest
          ? { connectionTest: testResult.connectionTest }
          : {}),
      })
    } catch (error) {
      failed += 1
      results.push({
        rowNumber: data.rowNumber,
        email,
        status: 'failed',
        detail:
          error instanceof Error ? error.message : 'Inbox provisioning failed',
      })
    }
  }

  return {
    created,
    skipped,
    failed,
    results,
  }
}

export interface InboxProvisioningResult {
  success: boolean
  source?: 'provided-imap' | 'provisioned' | 'smtp-fallback' | 'skipped'
  error?: string
}

async function createInboxRecord(data: CreateInboxRequest) {
  // Check if inbox already exists
  const existing = await inboxRepository.findByEmail(
    data.organizationId,
    data.email,
  )
  if (existing) {
    throw new Error('Inbox already exists')
  }

  const [server, domain] = await Promise.all([
    serverRepository.findById(data.organizationId, data.serverId),
    domainRepository.findById(data.organizationId, data.domainId),
  ])

  if (!server) {
    throw new Error('Server not found')
  }

  if (!domain) {
    throw new Error('Domain not found')
  }

  if (domain.serverId !== server.id) {
    throw new Error('Domain does not belong to the selected server')
  }

  const activationStatus = getDomainInboxActivationStatus(domain, server)
  if (activationStatus.state === 'failed') {
    throw new Error(
      `Domain DNS provisioning is not ready for ${domain.name}: ${activationStatus.detail}. Re-run DNS provisioning before creating inboxes.`,
    )
  }

  const verifiedDomain =
    activationStatus.state === 'ready'
      ? domain
      : ((await verifyDomainDns(data.organizationId, data.domainId)) ?? domain)
  const verifiedActivationStatus = getDomainInboxActivationStatus(
    verifiedDomain,
    server,
  )
  if (verifiedActivationStatus.state !== 'ready') {
    throw new Error(
      `Domain DNS is not ready for inbox creation on ${domain.name}: ${
        verifiedActivationStatus.detail ??
        'wait for nameserver delegation and public DNS verification'
      }`,
    )
  }

  const clientId = await ensureClientExists(
    data.organizationId,
    data.clientId ??
      (verifiedDomain as { clientId?: string | null }).clientId ??
      (server as { clientId?: string | null }).clientId ??
      null,
  )

  const inbox = await inboxRepository.create({
    organizationId: data.organizationId,
    serverId: data.serverId,
    domainId: data.domainId,
    clientId,
    email: data.email,
    displayName: data.displayName,
    smtpCredentials: data.smtpCredentials ?? {
      username: data.email,
      password: PROVISIONING_PLACEHOLDER_PASSWORD,
    },
    imapCredentials: data.imapCredentials ?? null,
    status: 'active',
    sendingLimits: data.sendingLimits || DEFAULT_INBOX_LIMITS,
    warmupConfig: data.warmupConfig ?? null,
    stats: {},
  })

  await createLogSafe({
    organizationId: data.organizationId,
    level: 'info',
    category: 'server',
    message: `Inbox "${data.email}" created`,
    metadata: { inboxId: inbox.id },
  })

  return inbox
}

export async function completeInboxProvisioning(
  inboxId: string,
  data: Pick<
    CreateInboxRequest,
    | 'organizationId'
    | 'serverId'
    | 'email'
    | 'smtpCredentials'
    | 'imapCredentials'
  >,
): Promise<InboxProvisioningResult> {
  try {
    const server = await serverRepository.findById(
      data.organizationId,
      data.serverId,
    )
    if (!server) {
      return { success: false, error: 'Server not found' }
    }

    // Reuse the caller's existing password when there is one. Repair otherwise
    // mints a new password and silently invalidates whatever downstream system
    // (Smartlead, an exported CSV) is still holding the old one.
    const suppliedPassword = getStringValue(
      parseRecordObject(decryptInboxCredentials(data.smtpCredentials)).password,
    )

    const provisionedPassword = await provisionMailbox(
      data.serverId,
      data.email,
      suppliedPassword ? { password: suppliedPassword } : {},
    )

    // Dual-write to the SQL userdb so it stays current while servers are still
    // authenticating against the flat file. Once a server is cut over, this row
    // is what Dovecot reads. Best-effort: the file backend is still the source
    // of truth until cutover, so a failure here must not fail provisioning.
    const authPassword = provisionedPassword ?? suppliedPassword
    if (authPassword) {
      try {
        await provisionMailboxAuth({
          email: data.email,
          serverId: data.serverId,
          password: authPassword,
        })
      } catch (error) {
        logger.warn(
          { err: error, email: data.email },
          'Failed to mirror mailbox into SQL userdb',
        )
      }
    }

    const smtpConfig = server?.smtpConfig
      ? ((typeof server.smtpConfig === 'string'
          ? JSON.parse(server.smtpConfig)
          : server.smtpConfig) as Record<string, unknown>)
      : null
    const imapConfig = server?.imapConfig
      ? ((typeof server.imapConfig === 'string'
          ? JSON.parse(server.imapConfig)
          : server.imapConfig) as Record<string, unknown>)
      : null

    const smtpHost =
      (smtpConfig?.host as string | undefined) ??
      (imapConfig?.host as string | undefined) ??
      server?.hostname ??
      data.email.split('@')[1]
    const imapHost =
      (imapConfig?.host as string | undefined) ??
      (smtpConfig?.host as string | undefined) ??
      server?.hostname ??
      data.email.split('@')[1]
    const smtpPort = Number(smtpConfig?.port ?? 587)
    const imapPort = Number(imapConfig?.port ?? 993)
    const smtpPassword =
      provisionedPassword ??
      ((data.smtpCredentials as Record<string, unknown> | undefined)
        ?.password as string | undefined)
    const smtpUsername =
      ((data.smtpCredentials as Record<string, unknown> | undefined)
        ?.username as string | undefined) ?? data.email

    if (!smtpPassword) {
      return {
        success: false,
        error:
          'Mailbox provisioning did not return a password. Check SSH provisioning and Dovecot mailbox scripts on the server.',
      }
    }

    const imapPassword =
      provisionedPassword ??
      ((data.imapCredentials as Record<string, unknown> | undefined)
        ?.password as string | undefined) ??
      ((data.smtpCredentials as Record<string, unknown> | undefined)
        ?.password as string | undefined)
    const imapUsername =
      ((data.imapCredentials as Record<string, unknown> | undefined)
        ?.username as string | undefined) ?? data.email

    const updates: Record<string, unknown> = {
      smtpCredentials: {
        host: smtpHost,
        port: smtpPort,
        username: smtpUsername.trim(),
        password: smtpPassword.trim(),
      },
    }

    if (imapPassword) {
      updates.imapCredentials = {
        host: imapHost,
        port: imapPort,
        username: imapUsername.trim(),
        password: imapPassword.trim(),
      }
    }

    await inboxRepository.update(data.organizationId, inboxId, updates)
    logger.info(
      {
        inboxId,
        email: data.email,
        source: data.imapCredentials
          ? 'provided-imap'
          : provisionedPassword
            ? 'provisioned'
            : 'smtp-fallback',
      },
      'Per-mailbox SMTP and IMAP credentials stored',
    )

    return {
      success: true,
      source: data.imapCredentials
        ? 'provided-imap'
        : provisionedPassword
          ? 'provisioned'
          : 'smtp-fallback',
    }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    }
  }
}

export const createInbox = async (data: CreateInboxRequest) => {
  const inbox = await createInboxRecord(data)

  if (!data.smtpCredentials) {
    const provisioning = await completeInboxProvisioning(inbox.id, data)
    if (!provisioning.success) {
      await inboxRepository.remove(data.organizationId, inbox.id)
      throw new Error(
        provisioning.error ?? 'Automatic mailbox provisioning failed',
      )
    }

    return (
      (await inboxRepository.findById(data.organizationId, inbox.id)) ?? inbox
    )
  }

  void completeInboxProvisioning(inbox.id, data).then((result) => {
    if (!result.success) {
      logger.warn(
        { error: result.error, email: data.email, inboxId: inbox.id },
        'Background mailbox provisioning failed',
      )
      // The inbox row is already persisted as active, so a silent failure here
      // leaves a mailbox that exists in the database but not on the mail
      // server — it will accept an export and then fail every send. Record an
      // issue so it surfaces instead of only landing in the logs.
      void recordInboxProvisioningFailure(
        data.organizationId,
        inbox.id,
        data.email,
        result.error,
      )
    }
  })

  return inbox
}

export const createInboxWithProvisioning = async (data: CreateInboxRequest) => {
  const inbox = await createInboxRecord(data)
  const provisioning = await completeInboxProvisioning(inbox.id, data)

  if (!provisioning.success) {
    if (!data.smtpCredentials) {
      await inboxRepository.remove(data.organizationId, inbox.id)
      throw new Error(
        provisioning.error ?? 'Automatic mailbox provisioning failed',
      )
    }
    logger.warn(
      { error: provisioning.error, email: data.email, inboxId: inbox.id },
      'Mailbox provisioning completed with errors',
    )
    await recordInboxProvisioningFailure(
      data.organizationId,
      inbox.id,
      data.email,
      provisioning.error,
    )
  }

  return {
    inbox:
      (await inboxRepository.findById(data.organizationId, inbox.id)) ?? inbox,
    provisioning,
  }
}

async function bulkImportInboxesFromCsv(data: BulkImportInboxesRequest) {
  const csvContent = data.csvContent?.trim()
  if (!csvContent) {
    throw new Error('CSV has no data rows')
  }

  const [servers, existingDomains, clients] = await Promise.all([
    serverRepository.findAll(data.organizationId),
    domainRepository.findAll(data.organizationId),
    clientRepository.findAll(data.organizationId),
  ])

  const serverById = new Map(servers.map((item) => [item.id, item]))
  const clientById = new Map(clients.map((item) => [item.id, item]))
  const existingDomainByName = new Map(
    existingDomains.map((item) => [item.name.toLowerCase(), item]),
  )

  const resolveClient = (ref?: string) => {
    if (!ref) return undefined
    const normalized = ref.trim().toLowerCase()
    const matches = clients.filter(
      (client) =>
        client.id === ref ||
        client.slug === normalized ||
        client.name.toLowerCase() === normalized,
    )

    if (matches.length > 1) {
      throw new Error(`Client reference is ambiguous: ${ref}`)
    }

    return matches[0]
  }

  const getServerMatchTargets = (server: ServerRecord) => {
    const smtpConfig = parseObject<Record<string, unknown>>(server.smtpConfig)
    const imapConfig = parseObject<Record<string, unknown>>(server.imapConfig)

    return [
      server.id,
      server.name,
      server.hostname,
      server.ipAddress,
      typeof smtpConfig?.host === 'string' ? smtpConfig.host : undefined,
      typeof imapConfig?.host === 'string' ? imapConfig.host : undefined,
    ]
      .filter(Boolean)
      .map((value) => String(value).trim().toLowerCase())
  }

  const resolveServer = (ref?: string) => {
    if (!ref) return undefined
    const normalized = ref.trim().toLowerCase()
    const matches = servers.filter((server) =>
      getServerMatchTargets(server).includes(normalized),
    )

    if (matches.length > 1) {
      throw new Error(`Server reference is ambiguous: ${ref}`)
    }

    return matches[0]
  }

  const defaultServer = data.serverId ? resolveServer(data.serverId) : undefined
  const defaultClient = data.clientId
    ? (clientById.get(data.clientId) ?? resolveClient(data.clientId))
    : undefined

  if (data.serverId && !defaultServer) {
    throw new Error(`Server not found for serverId ${data.serverId}`)
  }

  if (data.clientId && !defaultClient) {
    throw new Error(`Client not found for clientId ${data.clientId}`)
  }

  const parsedRows = parseImportRows(
    csvContent,
    INBOX_IMPORT_COLUMNS,
    mapHeaderlessInboxRow,
  )

  type DomainResult = {
    domain: string
    status: 'created' | 'skipped' | 'failed'
    detail: string
    publicDnsVerified?: boolean
    dnsRecords?: DomainProvisionResult['dnsRecords']
    dnsSteps?: DomainProvisionResult['steps']
    inboxes: {
      created: number
      skipped: number
      failed: number
      emails: string[]
      results: BulkInboxImportResult[]
    }
  }

  type CsvDomainState = {
    baseDetail: string
    ready: boolean
    domain?: DomainRecord
    server?: ServerRecord
    client?: ClientRecord
    result: DomainResult
  }

  const domainStates = new Map<string, CsvDomainState>()
  let domainsCreated = 0
  let domainsSkipped = 0
  let domainsFailed = 0
  let totalInboxesCreated = 0
  let totalInboxesSkipped = 0
  let totalInboxesFailed = 0

  const updateDomainDetail = (state: CsvDomainState) => {
    state.result.detail = appendInboxSummary(state.baseDetail, {
      created: state.result.inboxes.created,
      skipped: state.result.inboxes.skipped,
      failed: state.result.inboxes.failed,
      results: state.result.inboxes.results,
    })
  }

  const createDomainState = (
    key: string,
    config: Omit<CsvDomainState, 'result'> & {
      label: string
      status: DomainResult['status']
      publicDnsVerified?: boolean
      dnsRecords?: DomainProvisionResult['dnsRecords']
      dnsSteps?: DomainProvisionResult['steps']
    },
  ) => {
    const state: CsvDomainState = {
      baseDetail: config.baseDetail,
      ready: config.ready,
      ...(config.domain ? { domain: config.domain } : {}),
      ...(config.server ? { server: config.server } : {}),
      ...(config.client ? { client: config.client } : {}),
      result: {
        domain: config.label,
        status: config.status,
        detail: config.baseDetail,
        ...(config.publicDnsVerified !== undefined
          ? { publicDnsVerified: config.publicDnsVerified }
          : {}),
        ...(config.dnsRecords ? { dnsRecords: config.dnsRecords } : {}),
        ...(config.dnsSteps ? { dnsSteps: config.dnsSteps } : {}),
        inboxes: {
          created: 0,
          skipped: 0,
          failed: 0,
          emails: [],
          results: [],
        },
      },
    }

    domainStates.set(key, state)

    if (config.status === 'created') {
      domainsCreated += 1
    } else if (config.status === 'skipped') {
      domainsSkipped += 1
    } else {
      domainsFailed += 1
    }

    return state
  }

  const addInboxOutcome = (
    state: CsvDomainState,
    outcome: BulkInboxImportResult,
  ) => {
    state.result.inboxes.results.push(outcome)

    if (outcome.status === 'created') {
      state.result.inboxes.created += 1
      totalInboxesCreated += 1
      if (outcome.email) {
        state.result.inboxes.emails.push(outcome.email)
      }
    } else if (outcome.status === 'skipped') {
      state.result.inboxes.skipped += 1
      totalInboxesSkipped += 1
    } else {
      state.result.inboxes.failed += 1
      totalInboxesFailed += 1
    }

    updateDomainDetail(state)
  }

  const getOrCreateDomainState = async (
    rowNumber: number,
    row: CsvRow,
    rowEmail?: string,
  ) => {
    const domainName = getInboxImportDomainName(row, rowEmail)
    const key = domainName || rowEmail || `CSV row ${rowNumber}`
    const cached = domainStates.get(key)
    if (cached) return cached

    if (!domainName) {
      return createDomainState(key, {
        label: rowEmail || `CSV row ${rowNumber}`,
        status: 'failed',
        baseDetail: 'Row must include from_email/email or an explicit domain',
        ready: false,
      })
    }

    const clientRef =
      pickField(row, ['clientId', 'client', 'clientSlug']) ?? defaultClient?.id
    const client = clientRef ? resolveClient(clientRef) : undefined
    if (clientRef && !client) {
      return createDomainState(key, {
        label: domainName,
        status: 'failed',
        baseDetail: `Client not found for reference ${clientRef}`,
        ready: false,
      })
    }

    const explicitServerRef = pickField(row, [
      'serverId',
      'server',
      'serverHostname',
      'hostname',
    ])
    const mailboxHostRef = pickField(row, ['smtpHost', 'imapHost'])

    let explicitServer: ServerRecord | undefined
    try {
      explicitServer =
        resolveServer(explicitServerRef) ?? resolveServer(mailboxHostRef)
    } catch (error) {
      return createDomainState(key, {
        label: domainName,
        status: 'failed',
        baseDetail:
          error instanceof Error ? error.message : 'Server lookup failed',
        ready: false,
      })
    }

    let domain = existingDomainByName.get(domainName)
    let effectiveServer =
      explicitServer ??
      (domain ? serverById.get(domain.serverId) : undefined) ??
      defaultServer
    let resolvedClient = client
    let provisioning: DomainProvisionResult | undefined
    let status: DomainResult['status'] = domain ? 'skipped' : 'created'

    if (domain) {
      if (!effectiveServer) {
        return createDomainState(key, {
          label: domainName,
          status: 'failed',
          baseDetail: `Server not found for existing domain ${domainName}`,
          ready: false,
        })
      }

      if (explicitServer && domain.serverId !== explicitServer.id) {
        return createDomainState(key, {
          label: domainName,
          status: 'failed',
          baseDetail: `Domain ${domainName} belongs to a different server than ${explicitServer.name}`,
          ready: false,
        })
      }

      if (
        resolvedClient &&
        (domain as { clientId?: string | null }).clientId !== resolvedClient.id
      ) {
        domain =
          (await domainRepository.update(data.organizationId, domain.id, {
            clientId: resolvedClient.id,
          })) ?? domain
      }

      if (!resolvedClient) {
        const inheritedClientId =
          (domain as { clientId?: string | null }).clientId ??
          (effectiveServer as { clientId?: string | null }).clientId ??
          undefined
        resolvedClient = inheritedClientId
          ? (clientById.get(inheritedClientId) ??
            resolveClient(inheritedClientId))
          : undefined
      }

      if (shouldRefreshDomainProvisioning(domain, effectiveServer)) {
        const reprovisioned = await reprovisionDomain(
          data.organizationId,
          domain.id,
        )
        domain = (reprovisioned.domain as DomainRecord | undefined) ?? domain
        provisioning = reprovisioned.provisioning
      }
    } else {
      if (!effectiveServer) {
        return createDomainState(key, {
          label: domainName,
          status: 'failed',
          baseDetail: `Domain ${domainName} is not in the workspace and no fallback server could be resolved`,
          ready: false,
        })
      }

      if (!resolvedClient) {
        const inheritedClientId = (
          effectiveServer as { clientId?: string | null }
        ).clientId
        resolvedClient = inheritedClientId
          ? (clientById.get(inheritedClientId) ??
            resolveClient(inheritedClientId))
          : undefined
      }

      const created = await createDomainWithProvisioning({
        organizationId: data.organizationId,
        serverId: effectiveServer.id,
        ...(resolvedClient ? { clientId: resolvedClient.id } : {}),
        ...(data.primaryDomain ? { primaryDomain: data.primaryDomain } : {}),
        name: domainName,
      })

      domain = created.domain
      provisioning = created.provisioning
      existingDomainByName.set(domainName, domain)
    }

    if (!domain || !effectiveServer) {
      return createDomainState(key, {
        label: domainName,
        status: 'failed',
        baseDetail: `Could not resolve domain context for ${domainName}`,
        ready: false,
      })
    }

    const initialActivation = getDomainInboxActivationStatus(
      domain,
      effectiveServer,
      provisioning,
    )
    if (initialActivation.state === 'failed') {
      return createDomainState(key, {
        label: domainName,
        status: 'failed',
        baseDetail: `Domain DNS provisioning is not ready: ${initialActivation.detail}. Inbox creation skipped.`,
        ready: false,
        domain,
        server: effectiveServer,
        ...(resolvedClient ? { client: resolvedClient } : {}),
        ...(provisioning?.dnsRecords
          ? { dnsRecords: provisioning.dnsRecords }
          : {}),
        ...(provisioning?.steps ? { dnsSteps: provisioning.steps } : {}),
      })
    }

    domain = (await verifyDomainDns(data.organizationId, domain.id)) ?? domain
    const verifiedActivation = getDomainInboxActivationStatus(
      domain,
      effectiveServer,
      provisioning,
    )

    let dnsRecords = provisioning?.dnsRecords
    if (!dnsRecords) {
      const storedRecords = parseRecordObject(
        (domain as { dnsRecords?: unknown }).dnsRecords,
      )
      if (storedRecords) {
        dnsRecords = storedRecords as DomainProvisionResult['dnsRecords']
      }
    }

    const storedDnsStatus = parseRecordObject(
      (domain as { dnsStatus?: unknown }).dnsStatus,
    )
    const storedDnsSteps = Array.isArray(storedDnsStatus.provisionSteps)
      ? (storedDnsStatus.provisionSteps as DomainProvisionResult['steps'])
      : undefined
    const dnsSteps = provisioning?.steps ?? storedDnsSteps

    if (verifiedActivation.state !== 'ready') {
      return createDomainState(key, {
        label: domainName,
        status,
        baseDetail: `${
          status === 'created'
            ? 'Domain created and DNS staged.'
            : 'Domain already exists.'
        } ${verifiedActivation.detail} Inbox creation skipped for now.`,
        ready: false,
        publicDnsVerified: false,
        domain,
        server: effectiveServer,
        ...(resolvedClient ? { client: resolvedClient } : {}),
        ...(dnsRecords ? { dnsRecords } : {}),
        ...(dnsSteps ? { dnsSteps } : {}),
      })
    }

    const baseDetail =
      status === 'created'
        ? provisioning?.success
          ? 'Domain created and DNS provisioned'
          : 'Domain created; DNS provisioning had warnings'
        : 'Domain already exists'

    return createDomainState(key, {
      label: domainName,
      status,
      baseDetail,
      ready: true,
      publicDnsVerified: true,
      domain,
      server: effectiveServer,
      ...(resolvedClient ? { client: resolvedClient } : {}),
      ...(dnsRecords ? { dnsRecords } : {}),
      ...(dnsSteps ? { dnsSteps } : {}),
    })
  }

  for (const { rowNumber, row: rawRow } of parsedRows) {
    const row = normalizeRow(rawRow)
    const rowEmail = getInboxImportEmailCandidate(row)
    const domainState = await getOrCreateDomainState(rowNumber, row, rowEmail)

    const rowLocalPart =
      pickField(row, ['localPart', 'mailbox', 'alias']) ??
      rowEmail?.split('@')[0]
    const fallbackEmail =
      rowEmail ??
      buildEmail(rowLocalPart, getInboxImportDomainName(row, rowEmail))

    if (!domainState.ready || !domainState.domain || !domainState.server) {
      addInboxOutcome(domainState, {
        rowNumber,
        ...(fallbackEmail ? { email: fallbackEmail } : {}),
        status: domainState.result.status === 'failed' ? 'failed' : 'skipped',
        detail: domainState.baseDetail,
      })
      continue
    }

    try {
      const email =
        rowEmail ?? buildEmail(rowLocalPart, domainState.domain.name)
      if (!email) {
        throw new Error(
          `Row must include from_email/email or localPart for ${domainState.domain.name}`,
        )
      }

      const [localPart, emailDomain] = email.split('@')
      if (!localPart || !emailDomain) {
        throw new Error(`Invalid email: ${email}`)
      }

      if (emailDomain.toLowerCase() !== domainState.domain.name.toLowerCase()) {
        throw new Error(
          `Email domain ${emailDomain} does not match resolved domain ${domainState.domain.name}`,
        )
      }

      const existingInbox = await inboxRepository.findByEmail(
        data.organizationId,
        email,
      )
      if (existingInbox) {
        if (data.skipExisting) {
          addInboxOutcome(domainState, {
            rowNumber,
            email,
            status: 'skipped',
            detail: `Inbox already exists (${existingInbox.id})`,
          })
          continue
        }

        throw new Error(`Inbox already exists (${existingInbox.id})`)
      }

      const displayName = buildDisplayName(row, localPart)
      const smtpUsername = getInboxImportSmtpUsername(
        row,
        email,
        domainState.server,
      )
      const smtpPassword = getInboxImportSmtpPassword(row, domainState.server)

      if (!smtpPassword) {
        throw new Error(
          `Missing SMTP password for ${email}. Supply password in the CSV or on the server record.`,
        )
      }

      const imapUsername = getInboxImportImapUsername(row, smtpUsername, email)
      const imapPassword = getInboxImportImapPassword(row, smtpPassword)

      const { inbox, provisioning } = await createInboxWithProvisioning({
        organizationId: data.organizationId,
        serverId: domainState.server.id,
        domainId: domainState.domain.id,
        ...(domainState.client ? { clientId: domainState.client.id } : {}),
        email,
        displayName,
        smtpCredentials: {
          username: smtpUsername,
          password: smtpPassword,
        },
        imapCredentials: {
          username: imapUsername,
          password: imapPassword,
        },
        sendingLimits: {
          dailyLimit: parsePositiveInt(
            pickField(row, ['maxEmailPerDay', 'dailyLimit']),
            100,
          ),
          hourlyLimit: parsePositiveInt(pickField(row, ['hourlyLimit']), 20),
          minDelay: parsePositiveInt(pickField(row, ['minDelay']), 60),
          maxDelay: parsePositiveInt(pickField(row, ['maxDelay']), 180),
        },
      })

      addInboxOutcome(domainState, {
        rowNumber,
        email: inbox.email,
        status: 'created',
        detail: provisioning.success
          ? 'Inbox created and credentials saved'
          : 'Inbox created; credential provisioning reported warnings',
        provisioning,
      })
    } catch (error) {
      addInboxOutcome(domainState, {
        rowNumber,
        ...(fallbackEmail ? { email: fallbackEmail } : {}),
        status: 'failed',
        detail: error instanceof Error ? error.message : 'Inbox import failed',
      })
    }
  }

  return {
    success: domainsFailed === 0 && totalInboxesFailed === 0,
    domains: {
      created: domainsCreated,
      skipped: domainsSkipped,
      failed: domainsFailed,
    },
    inboxes: {
      created: totalInboxesCreated,
      skipped: totalInboxesSkipped,
      failed: totalInboxesFailed,
    },
    results: Array.from(domainStates.values()).map((state) => state.result),
  }
}

function createEmptyBulkInboxImportSummary(): BulkInboxImportSummary {
  return {
    success: true,
    domains: {
      created: 0,
      skipped: 0,
      failed: 0,
    },
    inboxes: {
      created: 0,
      skipped: 0,
      failed: 0,
    },
    results: [],
  }
}

function mergeBulkInboxImportSummary(
  target: BulkInboxImportSummary,
  source: BulkInboxImportSummary,
) {
  target.success = target.success && source.success
  target.domains.created += source.domains.created
  target.domains.skipped += source.domains.skipped
  target.domains.failed += source.domains.failed
  target.inboxes.created += source.inboxes.created
  target.inboxes.skipped += source.inboxes.skipped
  target.inboxes.failed += source.inboxes.failed
  target.results.push(...source.results)
}

function getBulkInboxImportDomainNames(data: BulkImportInboxesRequest) {
  return Array.from(
    new Set(
      (data.domains ?? '')
        .split(/\r?\n/)
        .map((line) => line.trim().toLowerCase())
        .filter(Boolean),
    ),
  )
}

function getBulkInboxImportPlannedInboxCount(domainCount: number) {
  return domainCount * 4
}

function pruneBulkInboxImportJobs() {
  const cutoff = Date.now() - BULK_INBOX_IMPORT_JOB_RETENTION_MS

  for (const [jobId, job] of bulkInboxImportJobs) {
    if (
      (job.status === 'completed' || job.status === 'failed') &&
      new Date(job.updatedAt).getTime() < cutoff
    ) {
      bulkInboxImportJobs.delete(jobId)
    }
  }
}

function updateBulkInboxImportJob(
  jobId: string,
  update: (job: BulkInboxImportJob) => void,
) {
  const job = bulkInboxImportJobs.get(jobId)
  if (!job) return

  update(job)
  job.updatedAt = new Date().toISOString()
}

export const bulkImportInboxes = async (
  data: BulkImportInboxesRequest,
): Promise<BulkInboxImportSummary> => {
  if (data.csvContent?.trim()) {
    return await bulkImportInboxesFromCsv(data)
  }

  const domainNames = getBulkInboxImportDomainNames(data)

  if (domainNames.length === 0) {
    throw new Error('No domains provided')
  }

  const uniqueDomains = domainNames

  const [servers, existingDomains, clients] = await Promise.all([
    serverRepository.findAll(data.organizationId),
    domainRepository.findAll(data.organizationId),
    clientRepository.findAll(data.organizationId),
  ])
  const serverById = new Map(servers.map((item) => [item.id, item]))

  const server = data.serverId
    ? servers.find((s) => s.id === data.serverId)
    : undefined
  if (!server) {
    throw new Error(`Server not found for serverId ${data.serverId}`)
  }

  const client = data.clientId
    ? clients.find((c) => c.id === data.clientId)
    : undefined
  if (data.clientId && !client) {
    throw new Error(`Client not found for clientId ${data.clientId}`)
  }

  const existingDomainByName = new Map(
    existingDomains.map((d) => [d.name.toLowerCase(), d]),
  )

  const results: BulkInboxImportDomainResult[] = []
  let domainsCreated = 0
  let domainsSkipped = 0
  let domainsFailed = 0
  let totalInboxesCreated = 0
  let totalInboxesSkipped = 0
  let totalInboxesFailed = 0

  for (const domainName of uniqueDomains) {
    try {
      let domain = existingDomainByName.get(domainName)
      let effectiveServer = server
      let provisioning: DomainProvisionResult | undefined
      let domainStatus: 'created' | 'skipped' = 'created'

      if (domain) {
        if (!data.skipExisting) {
          throw new Error('Domain already exists')
        }

        // Update client assignment if needed
        if (
          client &&
          (domain as { clientId?: string | null }).clientId !== client.id
        ) {
          domain =
            (await domainRepository.update(data.organizationId, domain.id, {
              clientId: client.id,
            })) ?? domain
        }

        effectiveServer = serverById.get(domain.serverId) ?? server

        if (shouldRefreshDomainProvisioning(domain, effectiveServer)) {
          const reprovisioned = await reprovisionDomain(
            data.organizationId,
            domain.id,
          )
          domain = (reprovisioned.domain as DomainRecord | undefined) ?? domain
          provisioning = reprovisioned.provisioning
        }

        domainStatus = 'skipped'
      } else {
        const { domain: created, provisioning: prov } =
          await createDomainWithProvisioning({
            organizationId: data.organizationId,
            serverId: server.id,
            ...(client ? { clientId: client.id } : {}),
            ...(data.primaryDomain
              ? { primaryDomain: data.primaryDomain }
              : {}),
            name: domainName,
          })
        domain = created
        provisioning = prov
        existingDomainByName.set(domainName, domain)

        domainsCreated += 1
      }

      const activationStatus = getDomainInboxActivationStatus(
        domain,
        effectiveServer,
        provisioning,
      )
      if (activationStatus.state === 'failed') {
        domainsFailed += 1
        results.push({
          domain: domainName,
          status: 'failed',
          detail: `Domain DNS provisioning is not ready: ${activationStatus.detail}. Inbox creation skipped.`,
          ...(provisioning?.dnsRecords
            ? { dnsRecords: provisioning.dnsRecords }
            : {}),
          ...(provisioning?.steps ? { dnsSteps: provisioning.steps } : {}),
        })
        continue
      }

      domain = (await verifyDomainDns(data.organizationId, domain.id)) ?? domain
      const verifiedActivationStatus = getDomainInboxActivationStatus(
        domain,
        effectiveServer,
        provisioning,
      )

      if (verifiedActivationStatus.state === 'pending') {
        if (domainStatus === 'skipped') {
          domainsSkipped += 1
        }

        let dnsRecords = provisioning?.dnsRecords
        if (!dnsRecords) {
          const storedRecords = parseRecordObject(
            (domain as { dnsRecords?: unknown }).dnsRecords,
          )
          if (storedRecords) {
            dnsRecords = storedRecords as DomainProvisionResult['dnsRecords']
          }
        }
        const storedDnsStatus = parseRecordObject(
          (domain as { dnsStatus?: unknown }).dnsStatus,
        )
        const storedDnsSteps = Array.isArray(storedDnsStatus.provisionSteps)
          ? (storedDnsStatus.provisionSteps as DomainProvisionResult['steps'])
          : undefined
        const dnsSteps = provisioning?.steps ?? storedDnsSteps

        results.push({
          domain: domainName,
          status: domainStatus,
          detail: `${
            domainStatus === 'created'
              ? 'Domain created and DNS staged.'
              : 'Domain already exists.'
          } ${verifiedActivationStatus.detail} Inbox creation skipped for now.`,
          publicDnsVerified: false,
          ...(dnsRecords ? { dnsRecords } : {}),
          ...(dnsSteps ? { dnsSteps } : {}),
        })
        continue
      }

      if (domainStatus === 'skipped') {
        domainsSkipped += 1
      }

      // Create 4 standard inboxes for the domain
      const inboxResult = await createStandardInboxesForDomain({
        organizationId: data.organizationId,
        rowNumber: 0,
        row: {},
        server: effectiveServer,
        domain,
        ...(client ? { client } : {}),
        request: {
          inboxNames: data.inboxNames,
          inboxFirstName: data.firstName,
          inboxLastName: data.lastName,
          skipConnectionTests: true,
        },
      })

      totalInboxesCreated += inboxResult.created
      totalInboxesSkipped += inboxResult.skipped
      totalInboxesFailed += inboxResult.failed

      // If domain was skipped but we don't have provisioning data, load stored DNS records
      let dnsRecords = provisioning?.dnsRecords
      if (!dnsRecords && domain) {
        const storedRecords = parseRecordObject(
          (domain as { dnsRecords?: unknown }).dnsRecords,
        )
        if (storedRecords) {
          dnsRecords = storedRecords as DomainProvisionResult['dnsRecords']
        }
      }
      const storedDnsStatus = parseRecordObject(
        (domain as { dnsStatus?: unknown }).dnsStatus,
      )
      const storedDnsSteps = Array.isArray(storedDnsStatus.provisionSteps)
        ? (storedDnsStatus.provisionSteps as DomainProvisionResult['steps'])
        : undefined
      const dnsSteps = provisioning?.steps ?? storedDnsSteps

      const detail =
        domainStatus === 'created'
          ? provisioning?.success
            ? 'Domain created and DNS provisioned'
            : 'Domain created; DNS provisioning had warnings'
          : 'Domain already exists'

      results.push({
        domain: domainName,
        status: domainStatus,
        detail: appendInboxSummary(detail, inboxResult),
        publicDnsVerified: true,
        ...(dnsRecords ? { dnsRecords } : {}),
        ...(dnsSteps ? { dnsSteps } : {}),
        inboxes: {
          created: inboxResult.created,
          skipped: inboxResult.skipped,
          failed: inboxResult.failed,
          emails: inboxResult.results
            .filter((r) => r.email && r.status === 'created')
            .map((r) => r.email!),
          results: inboxResult.results,
        },
      })
    } catch (error) {
      domainsFailed += 1
      results.push({
        domain: domainName,
        status: 'failed',
        detail: error instanceof Error ? error.message : 'Import failed',
      })
    }
  }

  return {
    success: domainsFailed === 0 && totalInboxesFailed === 0,
    domains: {
      created: domainsCreated,
      skipped: domainsSkipped,
      failed: domainsFailed,
    },
    inboxes: {
      created: totalInboxesCreated,
      skipped: totalInboxesSkipped,
      failed: totalInboxesFailed,
    },
    results,
  }
}

function failedBulkInboxImportSummary(
  domain: string,
  detail: string,
): BulkInboxImportSummary {
  return {
    success: false,
    domains: {
      created: 0,
      skipped: 0,
      failed: 1,
    },
    inboxes: {
      created: 0,
      skipped: 0,
      failed: 0,
    },
    results: [
      {
        domain,
        status: 'failed',
        detail,
      },
    ],
  }
}

async function runBulkInboxImportJob(
  jobId: string,
  data: BulkImportInboxesRequest,
  domains: string[],
) {
  const domainOrder = new Map(domains.map((domain, index) => [domain, index]))
  const standardImportData: BulkImportInboxesRequest = { ...data }
  delete standardImportData.csvContent

  updateBulkInboxImportJob(jobId, (job) => {
    job.status = 'running'
    job.startedAt = new Date().toISOString()
  })

  try {
    await mapWithConcurrency(
      domains,
      BULK_INBOX_IMPORT_JOB_CONCURRENCY,
      async (domain) => {
        updateBulkInboxImportJob(jobId, (job) => {
          job.activeDomains = [...new Set([...job.activeDomains, domain])]
        })

        let result: BulkInboxImportSummary
        try {
          result = await bulkImportInboxes({
            ...standardImportData,
            domains: domain,
          })
        } catch (error) {
          result = failedBulkInboxImportSummary(
            domain,
            error instanceof Error ? error.message : 'Import failed',
          )
        }

        updateBulkInboxImportJob(jobId, (job) => {
          mergeBulkInboxImportSummary(job.summary, result)
          job.summary.results.sort(
            (a, b) =>
              (domainOrder.get(a.domain) ?? Number.MAX_SAFE_INTEGER) -
              (domainOrder.get(b.domain) ?? Number.MAX_SAFE_INTEGER),
          )
          job.completedDomains = job.summary.results.length
          job.activeDomains = job.activeDomains.filter(
            (item) => item !== domain,
          )
        })
      },
    )

    updateBulkInboxImportJob(jobId, (job) => {
      job.status = 'completed'
      job.completedAt = new Date().toISOString()
      job.activeDomains = []
      job.summary.success =
        job.summary.domains.failed === 0 && job.summary.inboxes.failed === 0
    })
  } catch (error) {
    updateBulkInboxImportJob(jobId, (job) => {
      job.status = 'failed'
      job.completedAt = new Date().toISOString()
      job.activeDomains = []
      job.error = error instanceof Error ? error.message : 'Import failed'
      job.summary.success = false
    })
  }
}

export const startBulkImportInboxesJob = async (
  data: BulkImportInboxesRequest,
) => {
  if (data.csvContent?.trim()) {
    throw new Error('CSV inbox imports cannot be run as background jobs yet')
  }

  const domains = getBulkInboxImportDomainNames(data)
  if (domains.length === 0) {
    throw new Error('No domains provided')
  }

  pruneBulkInboxImportJobs()

  const now = new Date().toISOString()
  const job: BulkInboxImportJob = {
    id: randomUUID(),
    organizationId: data.organizationId,
    ...(data.serverId ? { serverId: data.serverId } : {}),
    ...(data.clientId ? { clientId: data.clientId } : {}),
    status: 'queued',
    createdAt: now,
    updatedAt: now,
    totalDomains: domains.length,
    plannedInboxes: getBulkInboxImportPlannedInboxCount(domains.length),
    completedDomains: 0,
    activeDomains: [],
    summary: createEmptyBulkInboxImportSummary(),
  }

  bulkInboxImportJobs.set(job.id, job)

  void runBulkInboxImportJob(job.id, data, domains)

  return job
}

export const getBulkImportInboxesJob = (
  organizationId: string,
  jobId: string,
) => {
  const job = bulkInboxImportJobs.get(jobId)
  if (!job || job.organizationId !== organizationId) return null

  return job
}

export const updateInbox = async (
  organizationId: string,
  inboxId: string,
  data: Omit<UpdateInboxRequest, 'organizationId' | 'inboxId'>,
) => {
  const updateData: Record<string, unknown> = {}

  if (data.displayName) updateData.displayName = data.displayName
  if (data.status) updateData.status = data.status
  if (data.smtpCredentials) updateData.smtpCredentials = data.smtpCredentials
  if (data.imapCredentials) updateData.imapCredentials = data.imapCredentials
  if (data.sendingLimits) updateData.sendingLimits = data.sendingLimits
  if (data.warmupConfig) updateData.warmupConfig = data.warmupConfig

  return await inboxRepository.update(organizationId, inboxId, updateData)
}

export const deleteInbox = async (organizationId: string, inboxId: string) => {
  const inbox = await inboxRepository.findById(organizationId, inboxId)
  if (!inbox) {
    return false
  }

  // Deprovision BEFORE dropping the row. Removing the row first and
  // deprovisioning in the background leaves a mailbox that still authenticates
  // and accepts mail with nothing left in the database pointing at it — an
  // orphan no operator can see. Failing the delete is the safer outcome.
  let skipped: string | undefined
  try {
    const result = await deprovisionMailbox(inbox.serverId, inbox.email)
    skipped = result.skipped
    // Remove the SQL userdb row too, or a server already cut over to SQL would
    // keep authenticating a mailbox the file backend has dropped.
    await deprovisionMailboxAuth(inbox.email)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown error'
    await createLogSafe({
      organizationId,
      level: 'error',
      category: 'server',
      message: `Refused to delete inbox "${inbox.email}": mailbox could not be removed from the server`,
      metadata: { inboxId, error: message },
    })
    throw new Error(
      `Cannot delete ${inbox.email}: the mailbox could not be removed from the mail server (${message}). Deleting it here would leave a working mailbox on the server.`,
    )
  }

  const deleted = await inboxRepository.remove(organizationId, inboxId)

  if (deleted) {
    await createLog({
      organizationId,
      level: skipped ? 'warning' : 'info',
      category: 'server',
      message: skipped
        ? `Inbox "${inbox.email}" deleted without server deprovisioning (${skipped})`
        : `Inbox "${inbox.email}" deleted`,
      metadata: { inboxId, ...(skipped ? { skipped } : {}) },
    })
  }

  return deleted
}

// Warmup management operations
export const configureWarmup = async (
  organizationId: string,
  inboxId: string,
  data: {
    enabled?: boolean
    provider?: 'seed_pool' | 'smartlead'
    dailyTarget?: number
    totalWarmupPerDay?: number
    dailyRampUp?: number
    replyRatePercent?: number
    smartleadAccountId?: number
  },
) => {
  const inbox = await inboxRepository.findById(organizationId, inboxId)
  if (!inbox) {
    return null
  }

  const currentConfig = (inbox.warmupConfig as Record<string, unknown>) || {}
  const newConfig = {
    ...currentConfig,
    ...data,
    // If enabling and no startDate, set it
    ...(data.enabled && !currentConfig.startDate
      ? { startDate: new Date().toISOString(), currentDay: 0 }
      : {}),
  }

  await inboxRepository.update(organizationId, inboxId, {
    warmupConfig: newConfig,
  })

  await createLog({
    organizationId,
    level: 'info',
    category: 'inbox',
    message: `Warmup configuration updated for "${inbox.email}"`,
    metadata: { inboxId, warmupConfig: newConfig },
  })

  return newConfig
}

export const toggleWarmup = async (
  organizationId: string,
  inboxId: string,
  enabled: boolean,
  options: {
    smartleadExistingAccountId?: number
    skipDomainDnsVerification?: boolean
  } = {},
) => {
  const inbox = await inboxRepository.findById(organizationId, inboxId)
  if (!inbox) {
    return null
  }

  const currentConfig = (inbox.warmupConfig as Record<string, unknown>) || {
    provider: 'seed_pool',
    dailyTarget: 50,
    totalWarmupPerDay: 15,
    dailyRampUp: 5,
    replyRatePercent: 30,
  }

  const provider = (currentConfig.provider as string) || 'seed_pool'
  let smartleadAccountId = currentConfig.smartleadAccountId as
    | number
    | undefined

  // Sync with Smartlead if that provider is configured. Enabling must reach
  // Smartlead, but disabling should still persist locally if credentials were
  // removed or can no longer be decrypted.
  if (provider === 'smartlead' && enabled) {
    const apiKey = await settingsService.getSmartleadApiKeyForClient(
      organizationId,
      (inbox as { clientId?: string | null }).clientId ?? null,
    )

    if (!apiKey) {
      throw new Error(
        'Smartlead integration is not configured. Add your API key in Settings → Integrations.',
      )
    }

    const server = await serverRepository.findById(
      organizationId,
      inbox.serverId,
    )
    if (!server) throw new Error('Server not found for inbox')

    if (!options.skipDomainDnsVerification) {
      await ensureDomainDnsReadyForSmartlead(organizationId, inbox.domainId)
    }

    const { smtp, imap } = resolveSmartleadAccountConnection(inbox, server)

    // Register / update the account in Smartlead
    smartleadAccountId = await smartleadIntegration.upsertEmailAccount(apiKey, {
      email: inbox.email,
      displayName: inbox.displayName,
      smtp,
      imap,
      existingAccountId: options.smartleadExistingAccountId,
      totalWarmupPerDay: (currentConfig.totalWarmupPerDay as number) ?? 15,
      dailyRampUp: (currentConfig.dailyRampUp as number) ?? 5,
      replyRatePercent: (currentConfig.replyRatePercent as number) ?? 30,
    })
  } else if (provider === 'smartlead' && smartleadAccountId) {
    try {
      const apiKey = await settingsService.getSmartleadApiKeyForClient(
        organizationId,
        (inbox as { clientId?: string | null }).clientId ?? null,
      )

      if (apiKey) {
        // Pause warmup in Smartlead — all 4 fields are required by the API
        await smartleadIntegration.pauseWarmup(apiKey, smartleadAccountId, {
          totalWarmupPerDay: (currentConfig.totalWarmupPerDay as number) ?? 15,
          dailyRampUp: (currentConfig.dailyRampUp as number) ?? 5,
          replyRatePercent: (currentConfig.replyRatePercent as number) ?? 30,
        })
      }
    } catch (error) {
      logger.warn(
        { err: error, inboxId, smartleadAccountId },
        'Failed to pause Smartlead warmup; disabling locally',
      )
    }
  }

  const newConfig = {
    ...currentConfig,
    enabled,
    ...(smartleadAccountId ? { smartleadAccountId } : {}),
    ...(enabled && !currentConfig.startDate
      ? { startDate: new Date().toISOString(), currentDay: 0 }
      : {}),
  }

  await inboxRepository.update(organizationId, inboxId, {
    warmupConfig: newConfig,
  })

  await createLog({
    organizationId,
    level: 'info',
    category: 'inbox',
    message: `Warmup ${enabled ? 'enabled' : 'disabled'} for "${inbox.email}" (${provider})`,
    metadata: { inboxId, provider, smartleadAccountId },
  })

  return newConfig
}

export const getWarmupStats = async (
  organizationId: string,
  inboxId: string,
  days: number = 7,
) => {
  return await inboxRepository.getWarmupStats(organizationId, inboxId, days)
}

export const getDailyStats = async (
  organizationId: string,
  inboxId: string,
) => {
  return await inboxRepository.getDailyStats(organizationId, inboxId)
}

export const getInboxIssues = async (
  organizationId: string,
  inboxId: string,
) => {
  return await inboxRepository.getIssues(organizationId, inboxId)
}

export const testInboxConnection = async (
  organizationId: string,
  inboxId: string,
) => {
  const inbox = await inboxRepository.findById(organizationId, inboxId)
  if (!inbox) {
    return {
      smtp: { success: false, error: 'Inbox not found' },
      imap: { success: false, error: 'Inbox not found' },
    }
  }

  const server = await serverRepository.findById(organizationId, inbox.serverId)
  if (!server) {
    const result = {
      smtp: { success: false, error: 'Server not found for inbox' },
      imap: { success: false, error: 'Server not found for inbox' },
    }
    await syncInboxConnectionIssues(organizationId, inboxId, result)
    return result
  }

  const [smtpProbe, imapProbe] = await Promise.all([
    (async (): Promise<InboxConnectionProbeResult> => {
      const smtpResult = await smtpSendService.testSmtpConnection(
        smtpSendService.mergeInboxWithServer(inbox, server),
      )
      const smtpConfig =
        typeof server.smtpConfig === 'string'
          ? (JSON.parse(server.smtpConfig) as Record<string, unknown>)
          : (server.smtpConfig as Record<string, unknown>)

      if (
        (smtpResult.host && smtpResult.host !== smtpConfig?.host) ||
        (smtpResult.port && smtpResult.port !== smtpConfig?.port) ||
        (typeof smtpResult.secure === 'boolean' &&
          smtpResult.secure !== smtpConfig?.secure)
      ) {
        await serverRepository.update(organizationId, server.id, {
          smtpConfig: {
            ...smtpConfig,
            ...(smtpResult.host ? { host: smtpResult.host } : {}),
            ...(smtpResult.port ? { port: smtpResult.port } : {}),
            ...(typeof smtpResult.secure === 'boolean'
              ? { secure: smtpResult.secure }
              : {}),
          },
        })
      }

      if (
        !smtpResult.success &&
        smtpResult.error &&
        isSmtpReachabilityError(smtpResult.error)
      ) {
        const merged = smtpSendService.mergeInboxWithServer(inbox, server)
        const mergedCredentials = parseRecordObject(
          decryptInboxCredentials(merged.smtpCredentials),
        )
        const sshProbe = await probeInboxSmtpOverSsh(server, {
          host: String(mergedCredentials.host ?? server.hostname),
          port: Number(mergedCredentials.port ?? 587),
          secure: Boolean(mergedCredentials.secure),
          username: String(mergedCredentials.username ?? inbox.email),
          password: String(mergedCredentials.password ?? ''),
        })

        if (sshProbe) {
          return sshProbe
        }

        // The backend cannot reach submission and there is no working vantage
        // point on the mail server either. That is an unverified mailbox, not
        // a broken one — report it as such instead of manufacturing a failure.
        return {
          success: false,
          state: 'unknown' as const,
          error: `${smtpResult.error} (could not verify from the mail server either)`,
          latencyMs: smtpResult.responseTime,
          via: 'direct' as const,
        }
      }

      return {
        success: smtpResult.success,
        state: (smtpResult.success ? 'ok' : 'failed') as 'ok' | 'failed',
        error: smtpResult.error,
        latencyMs: smtpResult.responseTime,
        via: 'direct' as const,
      }
    })().catch((error) => ({
      success: false,
      state: 'unknown' as const,
      error: error instanceof Error ? error.message : 'SMTP connection failed',
    })),
    testImapConnection(inbox, server),
  ])

  const checkedAt = new Date().toISOString()
  const stamp = (
    probe: InboxConnectionProbeResult,
  ): InboxConnectionProbeResult => ({
    ...probe,
    state: probe.state ?? (probe.success ? 'ok' : 'failed'),
    checkedAt,
  })

  const result = {
    smtp: stamp(smtpProbe),
    imap: stamp(imapProbe),
  }

  const stats = parseRecordObject(inbox.stats)
  await inboxRepository.update(organizationId, inboxId, {
    stats: {
      ...stats,
      connectionHealth: {
        checkedAt,
        smtp: result.smtp,
        imap: result.imap,
      },
    },
  })
  await syncInboxConnectionIssues(organizationId, inboxId, result)
  return result
}

export const bulkInboxOperation = async (
  organizationId: string,
  action:
    | 'enable_warmup'
    | 'disable_warmup'
    | 'check_connection'
    | 'repair_connection'
    | 'delete'
    | 'pause'
    | 'resume',
  inboxIds: string[],
) => {
  let affected = 0
  const failed: Array<{ inboxId: string; email?: string; error: string }> = []
  const captureFailure = async (inboxId: string, error: unknown) => {
    const inbox = await inboxRepository
      .findById(organizationId, inboxId)
      .catch(() => null)
    const message =
      error instanceof Error ? error.message : `Failed to ${action} inbox`

    failed.push({
      inboxId,
      email: inbox?.email,
      error: message,
    })
    logger.warn(
      { error: message, inboxId, email: inbox?.email, action },
      'Bulk inbox operation item failed',
    )
  }

  if (action === 'check_connection') {
    await mapWithConcurrency(
      inboxIds,
      SMARTLEAD_CSV_EXPORT_PREFLIGHT_CONCURRENCY,
      async (inboxId) => {
        try {
          const inbox = await inboxRepository.findById(organizationId, inboxId)
          const result = await testInboxConnection(organizationId, inboxId)
          const failure = formatInboxConnectionProbeFailures(result)

          if (failure) {
            failed.push({
              inboxId,
              email: inbox?.email,
              error: `${inbox?.email ? `${inbox.email}: ` : ''}${failure}`,
            })
            return
          }

          affected++
        } catch (error) {
          await captureFailure(inboxId, error)
        }
      },
    )

    return { success: failed.length === 0, affected, failed }
  }

  if (action === 'repair_connection') {
    await mapWithConcurrency(
      inboxIds,
      SMARTLEAD_CSV_EXPORT_PREFLIGHT_CONCURRENCY,
      async (inboxId) => {
        try {
          await ensureInboxReadyForSmartleadCsvExport(
            organizationId,
            inboxId,
            true,
          )
          affected++
        } catch (error) {
          await captureFailure(inboxId, error)
        }
      },
    )

    return { success: failed.length === 0, affected, failed }
  }

  for (const inboxId of inboxIds) {
    try {
      switch (action) {
        case 'enable_warmup':
          await toggleWarmup(organizationId, inboxId, true)
          affected++
          break
        case 'disable_warmup':
          await toggleWarmup(organizationId, inboxId, false)
          affected++
          break
        case 'delete':
          const deleted = await deleteInbox(organizationId, inboxId)
          if (deleted) affected++
          break
        case 'pause':
          await inboxRepository.update(organizationId, inboxId, {
            status: 'paused',
          })
          affected++
          break
        case 'resume':
          await inboxRepository.update(organizationId, inboxId, {
            status: 'active',
          })
          affected++
          break
      }
    } catch (error) {
      await captureFailure(inboxId, error)
    }
  }

  return { success: failed.length === 0, affected, failed }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = []
  let nextIndex = 0

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (nextIndex < items.length) {
        const currentIndex = nextIndex
        nextIndex += 1
        results[currentIndex] = await mapper(items[currentIndex])
      }
    },
  )

  await Promise.all(workers)
  return results
}

type BulkSmartleadInbox = NonNullable<
  Awaited<ReturnType<typeof inboxRepository.findById>>
>

async function registerSmartleadInboxesNow(
  data: BulkRegisterSmartleadRequest,
  options: {
    runId?: string
    trackSyncState?: boolean
  } = {},
) {
  const uniqueInboxIds = [...new Set(data.inboxIds)]

  const inboxById = new Map<string, BulkSmartleadInbox | null>(
    await Promise.all(
      uniqueInboxIds.map(
        async (inboxId): Promise<[string, BulkSmartleadInbox | null]> => [
          inboxId,
          (await inboxRepository.findById(data.organizationId, inboxId)) ??
            null,
        ],
      ),
    ),
  )
  const smartleadApiKeyByScope = new Map<string, string | null>()
  const smartleadApiKeyByInboxId = new Map<string, string | null>()

  for (const inboxId of uniqueInboxIds) {
    const inbox = inboxById.get(inboxId)
    if (!inbox) continue

    const clientId = (inbox as { clientId?: string | null }).clientId ?? null
    const scopeKey = clientId ?? '__workspace__'

    if (!smartleadApiKeyByScope.has(scopeKey)) {
      smartleadApiKeyByScope.set(
        scopeKey,
        await settingsService.getSmartleadApiKeyForClient(
          data.organizationId,
          clientId,
        ),
      )
    }

    smartleadApiKeyByInboxId.set(
      inboxId,
      smartleadApiKeyByScope.get(scopeKey) ?? null,
    )
  }

  const inboxIdsBySmartleadApiKey = new Map<string, string[]>()
  const existingSmartleadAccountIdByInboxId = new Map<string, number>()

  for (const inboxId of uniqueInboxIds) {
    const inbox = inboxById.get(inboxId)
    if (inbox) {
      const warmupConfig = parseRecordObject(inbox.warmupConfig)
      const smartleadStats = parseRecordObject(
        parseRecordObject(inbox.stats).smartlead,
      )
      const existingAccountId = getNumberValue(
        smartleadStats.accountId ?? warmupConfig.smartleadAccountId,
        0,
      )

      if (existingAccountId) {
        existingSmartleadAccountIdByInboxId.set(inboxId, existingAccountId)
      }
    }

    const apiKey = smartleadApiKeyByInboxId.get(inboxId)
    if (!apiKey) continue

    const current = inboxIdsBySmartleadApiKey.get(apiKey) ?? []
    current.push(inboxId)
    inboxIdsBySmartleadApiKey.set(apiKey, current)
  }

  await Promise.all(
    Array.from(inboxIdsBySmartleadApiKey.entries()).map(
      async ([apiKey, inboxIds]) => {
        let accountsByAddress = new Map<
          string,
          smartleadIntegration.SmartleadEmailAccount
        >()

        try {
          accountsByAddress =
            await smartleadIntegration.listEmailAccountsByAddress(apiKey)
        } catch (error) {
          logger.warn(
            { error, inboxCount: inboxIds.length },
            'Failed to preload Smartlead accounts for bulk registration',
          )
        }

        for (const inboxId of inboxIds) {
          if (existingSmartleadAccountIdByInboxId.has(inboxId)) continue

          const inbox = inboxById.get(inboxId)
          const account = inbox?.email
            ? accountsByAddress.get(inbox.email.trim().toLowerCase())
            : undefined

          if (account?.id) {
            existingSmartleadAccountIdByInboxId.set(inboxId, account.id)
          }
        }
      },
    ),
  )

  const domainReadyByDomainId = new Map<string, Promise<void>>()
  const results = await mapWithConcurrency(
    uniqueInboxIds,
    5,
    async (inboxId): Promise<BulkSmartleadRegistrationResult> => {
      let inbox = inboxById.get(inboxId) ?? null
      const startedAt =
        options.trackSyncState && options.runId
          ? new Date().toISOString()
          : undefined

      try {
        if (!inbox) {
          throw new Error('Inbox not found')
        }

        if (options.trackSyncState && options.runId) {
          await setInboxSmartleadRegistrationState(
            inbox,
            options.runId,
            'syncing',
            {
              startedAt,
              error: null,
            },
          )
        }

        const previousWarmupConfig = inbox.warmupConfig ?? null

        await configureWarmup(data.organizationId, inboxId, {
          provider: 'smartlead',
          enabled: false,
          totalWarmupPerDay: data.totalWarmupPerDay,
          dailyRampUp: data.dailyRampUp,
          replyRatePercent: data.replyRatePercent,
        })

        let domainReady = domainReadyByDomainId.get(inbox.domainId)
        if (!domainReady) {
          domainReady = ensureDomainDnsReadyForSmartlead(
            data.organizationId,
            inbox.domainId,
          )
          domainReadyByDomainId.set(inbox.domainId, domainReady)
        }
        await domainReady

        let warmupConfig: Awaited<ReturnType<typeof toggleWarmup>>
        try {
          warmupConfig = await toggleWarmup(
            data.organizationId,
            inboxId,
            true,
            {
              smartleadExistingAccountId:
                existingSmartleadAccountIdByInboxId.get(inboxId),
              skipDomainDnsVerification: true,
            },
          )
        } catch (error) {
          await inboxRepository
            .update(data.organizationId, inboxId, {
              warmupConfig: previousWarmupConfig,
            })
            .catch((rollbackError) => {
              logger.warn(
                { error: rollbackError, inboxId },
                'Failed to restore warmup config after Smartlead registration failed',
              )
            })
          throw error
        }

        const smartleadAccountId = warmupConfig?.smartleadAccountId as
          | number
          | undefined

        if (options.trackSyncState && options.runId && inbox) {
          const completedAt = new Date().toISOString()
          const currentStats = parseRecordObject(inbox.stats)
          const currentSmartlead = parseRecordObject(currentStats.smartlead)
          const previousSync = parseRecordObject(currentSmartlead.sync)

          await patchInboxSmartleadStats(inbox, {
            ...(smartleadAccountId ? { accountId: smartleadAccountId } : {}),
            email: inbox.email,
            lastSyncedAt: completedAt,
            sync: buildSmartleadRegistrationSyncState(
              previousSync,
              options.runId,
              'synced',
              {
                startedAt,
                completedAt,
                lastSyncedAt: completedAt,
                error: null,
              },
            ),
          })
        }

        return {
          inboxId,
          email: inbox.email,
          status: 'registered',
          detail: smartleadAccountId
            ? `Registered in Smartlead as account ${smartleadAccountId}`
            : 'Registered in Smartlead',
          smartleadAccountId,
        }
      } catch (error) {
        if (options.trackSyncState && options.runId && inbox) {
          await setInboxSmartleadRegistrationState(
            inbox,
            options.runId,
            'failed',
            {
              startedAt,
              completedAt: new Date().toISOString(),
              error:
                error instanceof Error
                  ? error.message
                  : 'Smartlead registration failed',
            },
          ).catch((syncError) => {
            logger.warn(
              { error: syncError, inboxId },
              'Failed to persist Smartlead registration failure state',
            )
          })
        }

        return {
          inboxId,
          email: inbox?.email,
          status: 'failed',
          detail:
            error instanceof Error
              ? error.message
              : 'Smartlead registration failed',
        }
      }
    },
  )

  const affected = results.filter(
    (result) => result.status === 'registered',
  ).length

  return {
    success: results.every((result) => result.status === 'registered'),
    affected,
    failed: results.length - affected,
    results,
  }
}

export const bulkRegisterSmartlead = async (
  data: BulkRegisterSmartleadRequest,
) => {
  return registerSmartleadInboxesNow(data)
}

export const queueBulkRegisterSmartlead = async (
  data: BulkRegisterSmartleadRequest,
): Promise<{
  status: 'queued'
  runId: string
  queuedCount: number
  failedCount: number
  results: QueuedBulkSmartleadRegistrationResult[]
}> => {
  const uniqueInboxIds = [...new Set(data.inboxIds)]
  const runId = randomUUID()
  const requestedAt = new Date().toISOString()
  const queuedInboxes: BulkSmartleadInbox[] = []

  const results = await Promise.all(
    uniqueInboxIds.map(
      async (inboxId): Promise<QueuedBulkSmartleadRegistrationResult> => {
        const inbox = await inboxRepository.findById(
          data.organizationId,
          inboxId,
        )

        if (!inbox) {
          return {
            inboxId,
            status: 'failed',
            detail: 'Inbox not found',
          }
        }

        try {
          await setInboxSmartleadRegistrationState(inbox, runId, 'queued', {
            requestedAt,
            error: null,
          })
          queuedInboxes.push(inbox)

          return {
            inboxId,
            email: inbox.email,
            status: 'queued',
            detail: 'Queued for Smartlead registration',
          }
        } catch (error) {
          return {
            inboxId,
            email: inbox.email,
            status: 'failed',
            detail:
              error instanceof Error
                ? error.message
                : 'Failed to queue Smartlead registration',
          }
        }
      },
    ),
  )

  if (queuedInboxes.length === 0) {
    throw new Error('No valid inboxes were available to queue')
  }

  try {
    await addSmartleadInboxRegistration({
      organizationId: data.organizationId,
      inboxIds: queuedInboxes.map((inbox) => inbox.id),
      totalWarmupPerDay: data.totalWarmupPerDay,
      dailyRampUp: data.dailyRampUp,
      replyRatePercent: data.replyRatePercent,
      runId,
    })
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Failed to enqueue Smartlead registration'

    await Promise.all(
      queuedInboxes.map((inbox) =>
        setInboxSmartleadRegistrationState(inbox, runId, 'failed', {
          completedAt: new Date().toISOString(),
          error: message,
        }).catch((syncError) => {
          logger.warn(
            { error: syncError, inboxId: inbox.id },
            'Failed to persist Smartlead queue failure state',
          )
        }),
      ),
    )

    throw new Error(message)
  }

  const failedCount = results.filter(
    (result) => result.status === 'failed',
  ).length

  return {
    status: 'queued',
    runId,
    queuedCount: queuedInboxes.length,
    failedCount,
    results,
  }
}

export const processQueuedSmartleadRegistration = async (
  event: RegisterSmartleadInboxesEvent,
) => {
  return registerSmartleadInboxesNow(
    {
      organizationId: event.organizationId,
      inboxIds: event.inboxIds,
      totalWarmupPerDay: event.totalWarmupPerDay,
      dailyRampUp: event.dailyRampUp,
      replyRatePercent: event.replyRatePercent,
    },
    {
      runId: event.runId,
      trackSyncState: true,
    },
  )
}

export const exportSmartleadCsv = async (
  data: ExportSmartleadCsvRequest,
): Promise<{
  filename: string
  contentType: string
  data: string
}> => {
  const inboxIds = [...new Set(data.inboxIds)]
  const failures: Array<{ inboxId: string; error: string }> = []
  const readyInboxes = await mapWithConcurrency(
    inboxIds,
    SMARTLEAD_CSV_EXPORT_PREFLIGHT_CONCURRENCY,
    async (inboxId) => {
      try {
        return await ensureInboxReadyForSmartleadCsvExport(
          data.organizationId,
          inboxId,
          data.repairBeforeExport !== false,
        )
      } catch (error) {
        failures.push({
          inboxId,
          error: error instanceof Error ? error.message : 'Preflight failed',
        })
        return null
      }
    },
  )

  if (failures.length > 0) {
    throw new Error(
      [
        `Smartlead CSV export blocked: ${failures.length} inbox${failures.length === 1 ? '' : 'es'} failed SMTP/IMAP preflight after credential repair.`,
        failures
          .slice(0, 10)
          .map((failure) => failure.error)
          .join(' | '),
        failures.length > 10
          ? `...and ${failures.length - 10} more.`
          : undefined,
      ]
        .filter(Boolean)
        .join(' '),
    )
  }

  const passedInboxes = readyInboxes.filter(
    (item): item is SmartleadCsvExportReadyInbox => Boolean(item),
  )
  const repairedCount = passedInboxes.filter((item) => item.repaired).length

  // SMTP/IMAP passing only proves the mailbox accepts submission — it says
  // nothing about whether receivers will accept the mail. Cold inboxes on a
  // fresh IP get rejected on reputation (Gmail 550-5.7.1), so surface them
  // here rather than letting the export look unconditionally healthy.
  const coldInboxes = passedInboxes.filter(
    ({ inbox }) => !parseRecordObject(inbox.warmupConfig).enabled,
  )

  if (coldInboxes.length > 0) {
    await createLogSafe({
      organizationId: data.organizationId,
      level: 'warn',
      category: 'inbox',
      message: `${coldInboxes.length} of ${passedInboxes.length} exported mailbox${coldInboxes.length === 1 ? '' : 'es'} ${coldInboxes.length === 1 ? 'has' : 'have'} warmup disabled — expect reputation-based rejections until warmup has run`,
      metadata: {
        coldCount: coldInboxes.length,
        exportCount: passedInboxes.length,
        sampleEmails: coldInboxes.slice(0, 10).map(({ inbox }) => inbox.email),
      },
    })
  }

  if (repairedCount > 0) {
    await createLogSafe({
      organizationId: data.organizationId,
      level: 'info',
      category: 'inbox',
      message: `Repaired ${repairedCount} mailbox credential${repairedCount === 1 ? '' : 's'} before Smartlead CSV export`,
      metadata: { repairedCount, exportCount: passedInboxes.length },
    })
  }

  const rows = passedInboxes.map(({ inbox, server }) =>
    buildSmartleadCsvRow(inbox, server),
  )
  const csv = [SMARTLEAD_CSV_HEADERS, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\r\n')
  const dateStamp = new Date().toISOString().slice(0, 10)

  return {
    filename: `smartlead-inboxes-${rows.length}-${dateStamp}.csv`,
    contentType: 'text/csv; charset=utf-8',
    data: `\uFEFF${csv}\r\n`,
  }
}

// Mailboxes aggregated view operations
export const getMailboxesWithStats = async (
  organizationId: string,
  clientId?: string,
) => {
  return await inboxRepository.getMailboxesWithStats(organizationId, clientId)
}

export const getMailboxesStats = async (
  organizationId: string,
  clientId?: string,
) => {
  return await inboxRepository.getMailboxesOverviewStats(
    organizationId,
    clientId,
  )
}

export const refreshMailboxesSmartleadData = async (
  organizationId: string,
  clientId?: string,
) => {
  const scopes = clientId
    ? [{ organizationId, clientId }]
    : await smartleadSyncService.getSmartleadSyncGroups(organizationId)

  if (!clientId && !scopes.some((scope) => scope.clientId === null)) {
    const workspaceApiKey = await settingsService.getSmartleadApiKeyForClient(
      organizationId,
      null,
    )
    if (workspaceApiKey) {
      scopes.unshift({ organizationId, clientId: null })
    }
  }

  const preparedScopes = []
  for (const scope of scopes) {
    // Check live Smartlead presence first so missing inboxes are marked
    // not_found before anything is queued. Only inboxes that still exist in
    // Smartlead are queued for the detailed per-account sync.
    const runId = randomUUID()
    const presence = await smartleadSyncService.syncSmartleadMailboxPresence({
      organizationId,
      clientId: scope.clientId ?? null,
      source: 'manual',
      runId,
    })
    const prepared = await smartleadSyncService.prepareSmartleadMailboxSync(
      organizationId,
      scope.clientId ?? null,
      'manual',
      { runId, excludeInboxIds: presence.missingInboxIds },
    )
    preparedScopes.push({ ...scope, ...prepared, presence })
  }

  for (const prepared of preparedScopes) {
    if (prepared.queuedCount === 0) continue
    await addSmartleadMailboxSync({
      organizationId,
      clientId: prepared.clientId ?? null,
      source: 'manual',
      runId: prepared.runId,
    })
  }

  const queuedCount = preparedScopes.reduce(
    (sum, prepared) => sum + prepared.queuedCount,
    0,
  )
  const reconciliations = preparedScopes
    .map((prepared) => prepared.presence.reconciliation)
    .filter(Boolean)
  const latestCheckedAt = reconciliations.reduce<string | null>(
    (latest, reconciliation) => {
      if (!latest) return reconciliation.checkedAt
      return new Date(reconciliation.checkedAt) > new Date(latest)
        ? reconciliation.checkedAt
        : latest
    },
    null,
  )
  const smartleadReconciliation =
    reconciliations.length > 0
      ? {
          checkedAt: latestCheckedAt,
          localTotal: reconciliations.reduce(
            (sum, reconciliation) => sum + reconciliation.localTotal,
            0,
          ),
          smartleadLiveTotal: reconciliations.reduce(
            (sum, reconciliation) => sum + reconciliation.smartleadLiveTotal,
            0,
          ),
          matched: reconciliations.reduce(
            (sum, reconciliation) => sum + reconciliation.matched,
            0,
          ),
          missingFromSmartlead: reconciliations.reduce(
            (sum, reconciliation) => sum + reconciliation.missingFromSmartlead,
            0,
          ),
          externalOnly: reconciliations.reduce(
            (sum, reconciliation) => sum + reconciliation.externalOnly,
            0,
          ),
          duplicateSmartleadAccounts: reconciliations.reduce(
            (sum, reconciliation) =>
              sum + reconciliation.duplicateSmartleadAccounts,
            0,
          ),
          missingFromSmartleadSample: reconciliations.flatMap(
            (reconciliation) => reconciliation.missingFromSmartleadSample,
          ),
          externalOnlySample: reconciliations.flatMap(
            (reconciliation) => reconciliation.externalOnlySample,
          ),
          source: 'smartlead_api' as const,
        }
      : null

  return {
    status: queuedCount > 0 ? 'queued' : 'empty',
    runId: preparedScopes[0]?.runId ?? '',
    runIds: preparedScopes.map((prepared) => prepared.runId),
    queuedCount,
    skipAutoUntil: preparedScopes[0]?.skipAutoUntil ?? null,
    smartleadReconciliation,
  }
}

// Send a one-off email from a mailbox
export const sendInboxEmail = async (
  organizationId: string,
  inboxId: string,
  { to, subject, body }: { to: string; subject: string; body: string },
) => {
  const inbox = await inboxRepository.findById(organizationId, inboxId)
  if (!inbox) {
    throw new Error('Inbox not found')
  }

  // Get SMTP host/port/secure from the server, credentials from the inbox
  const server = await serverRepository.findById(organizationId, inbox.serverId)
  if (!server) {
    throw new Error('Server not found for this inbox')
  }

  const smtpConfig =
    typeof server.smtpConfig === 'string'
      ? JSON.parse(server.smtpConfig)
      : server.smtpConfig

  if (!smtpConfig?.host) {
    throw new Error('Server has no SMTP host configured')
  }

  const resolvedInbox = smtpSendService.mergeInboxWithServer(inbox, server)
  const sendResult = await smtpSendService.sendEmail(resolvedInbox, {
    from: `"${inbox.displayName}" <${inbox.email}>`,
    to,
    subject,
    html: body,
  })

  if (!sendResult.success) {
    try {
      await inboxRepository.incrementDailySendStats(inboxId, { failed: true })
    } catch (error) {
      logger.error({ error, inboxId }, 'Failed to update inbox failed stats')
    }

    try {
      await testInboxConnection(organizationId, inboxId)
    } catch (error) {
      logger.warn(
        { error, inboxId },
        'Failed to refresh inbox health after send failure',
      )
    }

    return sendResult
  }

  try {
    await inboxRepository.incrementDailySendStats(inboxId)
  } catch (error) {
    logger.error({ error, inboxId }, 'Failed to update inbox sent stats')
  }

  if (sendResult.host && sendResult.host !== smtpConfig.host) {
    await serverRepository.update(organizationId, server.id, {
      smtpConfig: {
        ...smtpConfig,
        host: sendResult.host,
      },
    })
  }

  let uniboxResult: Awaited<ReturnType<typeof uniboxService.recordSentEmail>>
  try {
    uniboxResult = await uniboxService.recordSentEmail({
      organizationId,
      inboxId,
      fromAddress: resolvedInbox.email,
      toAddress: to,
      subject,
      body,
      messageId: sendResult.messageId,
    })
  } catch (error) {
    const uniboxError =
      error instanceof Error
        ? error.message
        : 'Failed to record email in Unibox'

    logger.error(
      {
        error,
        organizationId,
        inboxId,
        to,
        messageId: sendResult.messageId,
      },
      'Email sent but failed to record in Unibox',
    )

    return {
      ...sendResult,
      uniboxError,
    }
  }

  return {
    ...sendResult,
    threadId: uniboxResult.thread.id,
    emailId: uniboxResult.email.id,
  }
}

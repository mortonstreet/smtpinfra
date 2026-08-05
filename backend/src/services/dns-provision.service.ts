import { db } from '@/lib/db'
import { execSsh, SshTarget } from '@/integrations/ssh.integration'
import * as powerdns from '@/integrations/powerdns.integration'
import { config } from '@/config'
import {
  getAdvertisedNameservers,
  getPorkbunCredentials,
  resolveDbPowerDnsTargets,
} from '@/services/infrastructure.service'
import * as porkbun from '@/integrations/porkbun.integration'
import {
  DEFAULT_PLATFORM_NAMESERVERS,
  resolveMailServerNameserverHosts,
} from '@/services/nameserver-topology'
import logger from '@/lib/logger'
import { isDedicatedMailServerNameserverHost } from '@shared/types'
import { isLegacyClientSchemaError } from '@/repositories/clientSchemaCompat'

// ── Types ──────────────────────────────────────────────────────────────────

interface ServerSshConfig {
  host?: string
  ipv6Address?: string | null
  port?: number
  username?: string
  pdnsApiKey?: string
  dnsAuthority?: 'shared' | 'local'
  nameservers?: Array<{ host: string; ip?: string; ipv6?: string }>
}

interface MailServerInfo {
  target: SshTarget
  serverIp: string
  serverIpv6?: string | null
  hostname: string
  clientId?: string | null
  pdnsApiKey?: string
  dnsAuthority?: 'shared' | 'local'
  nameservers?: string[]
}

interface ClientDeliverabilityProfile {
  primaryDomain: string | null
  privacyPolicyUrl: string | null
  whoisStatus: string
}

interface PowerDnsProvisionTarget {
  label: string
  target: SshTarget
  pdnsApiKey?: string
  source: 'shared' | 'server' | 'legacy'
}

export interface UrlForwardingRecord {
  status: 'configured' | 'pending'
  target: string
  hosts: string[]
  source: 'request' | 'client'
  dnsTarget?: {
    type: 'A' | 'CNAME'
    values: string[]
  }
  error?: string
}

export interface ProvisionResult {
  success: boolean
  dkimSelector: string
  dkimPublicKey: string | null
  steps: StepResult[]
  dnsRecords: {
    a: { host: string; value: string } | null
    aaaa: { host: string; values: string[] } | null
    nameservers: { host: string }[]
    spf: string
    dkim: { selector: string; publicKey: string; host: string } | null
    dmarc: string
    mx: { priority: number; host: string }[]
    urlForwarding: UrlForwardingRecord | null
  }
}

interface StepResult {
  step: string
  success: boolean
  error?: string
  detail?: string
  target?: string
}

// ── Helpers ────────────────────────────────────────────────────────────────

async function getSshTarget(
  organizationId: string,
  serverId: string,
): Promise<MailServerInfo | null> {
  const server = await db
    .selectFrom('server')
    .where('organizationId', '=', organizationId)
    .where('id', '=', serverId)
    .select(['hostname', 'ipAddress', 'clientId', 'sshConfig'])
    .executeTakeFirst()

  if (!server) return null

  const sshConfig = server.sshConfig as ServerSshConfig | null
  return {
    target: {
      host: sshConfig?.host ?? server.ipAddress ?? server.hostname,
      port: sshConfig?.port ?? 22,
      username: sshConfig?.username,
    },
    serverIp: server.ipAddress,
    serverIpv6: sshConfig?.ipv6Address,
    hostname: server.hostname,
    clientId: server.clientId,
    pdnsApiKey: sshConfig?.pdnsApiKey,
    dnsAuthority: sshConfig?.dnsAuthority,
    nameservers: resolveMailServerNameserverHosts(
      server.hostname,
      sshConfig?.nameservers,
    ),
  }
}

function normalizeHost(value: string) {
  return value.trim().toLowerCase().replace(/\.+$/, '')
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function hasDedicatedServerNameservers(nameservers?: string[]) {
  const hosts = (nameservers ?? []).map(normalizeHost).filter(Boolean)
  if (hosts.length === 0) return false

  return hosts.every((host) =>
    isDedicatedMailServerNameserverHost(host, config.platformDns.zone),
  )
}

function usesLocalPowerDns(serverInfo: MailServerInfo) {
  if (serverInfo.dnsAuthority === 'local') return true
  if (serverInfo.dnsAuthority === 'shared') return false
  return hasDedicatedServerNameservers(serverInfo.nameservers)
}

function escapeSedPattern(value: string): string {
  return value.replace(/[\\#.^$*+?()[\]{}|/]/g, '\\$&')
}

const buildSpfValue = (ips: string[]) => {
  const mechanisms = ips
    .map((ip) => ip.trim())
    .filter(Boolean)
    .map((ip) => `${ip.includes(':') ? 'ip6' : 'ip4'}:${ip}`)
    .join(' ')

  return `v=spf1 ${mechanisms} ~all`
}

async function resolveAdvertisedNameservers(
  organizationId: string,
  clientId?: string | null,
  serverInfo?: MailServerInfo,
): Promise<string[]> {
  if (serverInfo?.nameservers && serverInfo.nameservers.length > 0) {
    return serverInfo.nameservers
  }

  const dbNameservers = await getAdvertisedNameservers(organizationId, clientId)
  if (dbNameservers.length > 0) {
    return dbNameservers
  }

  if (config.powerdns.nameservers.length > 0) {
    return config.powerdns.nameservers
  }

  return [...DEFAULT_PLATFORM_NAMESERVERS]
}

async function resolvePowerDnsTargets(
  organizationId: string,
  serverInfo: MailServerInfo,
): Promise<PowerDnsProvisionTarget[]> {
  if (usesLocalPowerDns(serverInfo)) {
    return [
      {
        label: `${serverInfo.target.host}:${serverInfo.target.port ?? 22}`,
        target: serverInfo.target,
        pdnsApiKey: serverInfo.pdnsApiKey,
        source: 'server',
      },
    ]
  }

  const dbTargets = await resolveDbPowerDnsTargets(organizationId)
  if (dbTargets.length > 0) {
    return dbTargets.map((target) => ({
      label: target.label,
      target: target.target,
      pdnsApiKey: target.pdnsApiKey,
      source: 'shared',
    }))
  }

  if (config.powerdns.targets.length > 0) {
    return config.powerdns.targets.map((target, index) => ({
      label: target.name || target.host || `shared-dns-${index + 1}`,
      target: {
        host: target.host,
        port: target.port,
      },
      pdnsApiKey: target.pdnsApiKey,
      source: 'shared',
    }))
  }

  return [
    {
      label: `${serverInfo.target.host}:${serverInfo.target.port ?? 22}`,
      target: serverInfo.target,
      pdnsApiKey: serverInfo.pdnsApiKey,
      source: 'legacy',
    },
  ]
}

async function resolveClientDeliverabilityProfile(
  organizationId: string,
  clientId?: string | null,
): Promise<ClientDeliverabilityProfile | null> {
  if (!clientId) return null

  try {
    const client = await db
      .selectFrom('client')
      .where('organizationId', '=', organizationId)
      .where('id', '=', clientId)
      .select(['primaryDomain', 'privacyPolicyUrl', 'whoisStatus'])
      .executeTakeFirst()

    return client ?? null
  } catch (error) {
    if (isLegacyClientSchemaError(error)) {
      logger.warn(
        { organizationId, clientId, error },
        'Client deliverability profile schema is not installed; falling back to request-only forwarding settings',
      )
      return null
    }

    throw error
  }
}

function normalizeDomain(value?: string | null): string | null {
  const trimmed = value?.trim()
  if (!trimmed) return null

  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`

  try {
    return new URL(withProtocol).hostname.toLowerCase().replace(/\.+$/, '')
  } catch {
    return trimmed
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '')
      .replace(/\.+$/, '')
  }
}

function sameRecordIdentity(a: powerdns.PdnsRRSet, b: powerdns.PdnsRRSet) {
  return a.name === b.name && a.type.toUpperCase() === b.type.toUpperCase()
}

function applyUrlForwardingRecords(
  rrsets: powerdns.PdnsRRSet[],
  forwardingRrsets: powerdns.PdnsRRSet[],
) {
  if (forwardingRrsets.length === 0) return rrsets

  return [
    ...rrsets.filter(
      (rrset) =>
        !forwardingRrsets.some((forwardingRrset) =>
          sameRecordIdentity(rrset, forwardingRrset),
        ),
    ),
    ...forwardingRrsets,
  ]
}

function buildUrlForwardingPlan(
  domainName: string,
  profile: ClientDeliverabilityProfile | null,
  primaryDomainOverride?: string | null,
): { record: UrlForwardingRecord; rrsets: powerdns.PdnsRRSet[] } | null {
  const overridePrimaryDomain = normalizeDomain(primaryDomainOverride)
  const profilePrimaryDomain = normalizeDomain(profile?.primaryDomain)
  const primaryDomain = overridePrimaryDomain ?? profilePrimaryDomain
  const normalizedDomain = normalizeDomain(domainName)
  const source = overridePrimaryDomain ? 'request' : 'client'

  if (
    !primaryDomain ||
    !normalizedDomain ||
    primaryDomain === normalizedDomain
  ) {
    return null
  }

  const target = `https://${primaryDomain}`
  const hosts = [domainName, `www.${domainName}`]
  const ttl = config.urlForwarding.ttl

  if (config.urlForwarding.targetIps.length > 0) {
    const rrsets = hosts.map((host) =>
      powerdns.aRecords(host, config.urlForwarding.targetIps, ttl),
    )
    return {
      record: {
        status: 'configured',
        target,
        hosts,
        source,
        dnsTarget: {
          type: 'A',
          values: config.urlForwarding.targetIps,
        },
      },
      rrsets,
    }
  }

  if (config.urlForwarding.targetHost) {
    const cnameHosts = [`www.${domainName}`]
    return {
      record: {
        status: 'pending',
        target,
        hosts: cnameHosts,
        source,
        dnsTarget: {
          type: 'CNAME',
          values: [config.urlForwarding.targetHost],
        },
        error:
          'Apex forwarding requires URL_FORWARDING_TARGET_IPS; only subdomain CNAME targets can use URL_FORWARDING_TARGET_HOST.',
      },
      rrsets: [
        powerdns.cnameRecord(
          `www.${domainName}`,
          config.urlForwarding.targetHost,
          ttl,
        ),
      ],
    }
  }

  return {
    record: {
      status: 'pending',
      target,
      hosts,
      source,
      error:
        'Set URL_FORWARDING_TARGET_IPS to point forwarding domains at the redirect service.',
    },
    rrsets: [],
  }
}

async function publishZoneToPowerDnsTargets(
  domainName: string,
  rrsets: powerdns.PdnsRRSet[],
  nameservers: string[],
  targets: PowerDnsProvisionTarget[],
): Promise<StepResult[]> {
  const steps: StepResult[] = []

  for (const dnsTarget of targets) {
    try {
      const apiKey = await powerdns.getApiKey(
        dnsTarget.target,
        dnsTarget.pdnsApiKey ?? config.powerdns.apiKey,
      )
      await powerdns.createZone(
        dnsTarget.target,
        apiKey,
        domainName,
        rrsets,
        nameservers,
      )
      steps.push({
        step: 'powerdns_zone',
        success: true,
        target: dnsTarget.label,
        detail:
          dnsTarget.source === 'shared'
            ? 'Published to shared authoritative DNS'
            : 'Published to the assigned mail server PowerDNS',
      })
    } catch (err) {
      steps.push({
        step: 'powerdns_zone',
        success: false,
        target: dnsTarget.label,
        error: err instanceof Error ? err.message : 'Unknown error',
      })
    }
  }

  return steps
}

async function deleteZoneFromPowerDnsTargets(
  domainName: string,
  targets: PowerDnsProvisionTarget[],
): Promise<StepResult[]> {
  const steps: StepResult[] = []

  for (const dnsTarget of targets) {
    try {
      const apiKey = await powerdns.getApiKey(
        dnsTarget.target,
        dnsTarget.pdnsApiKey ?? config.powerdns.apiKey,
      )
      await powerdns.deleteZone(dnsTarget.target, apiKey, domainName)
      steps.push({
        step: 'powerdns_zone_delete',
        success: true,
        target: dnsTarget.label,
      })
    } catch (err) {
      steps.push({
        step: 'powerdns_zone_delete',
        success: false,
        target: dnsTarget.label,
        error: err instanceof Error ? err.message : 'Unknown error',
      })
    }
  }

  return steps
}

// ── DKIM Key Generation ────────────────────────────────────────────────────

/**
 * Generate a DKIM key pair on the server via opendkim-genkey.
 * Returns the public key string (just the p= value) or null on failure.
 */
async function generateDkimKeys(
  target: SshTarget,
  domain: string,
  selector: string,
): Promise<{ publicKey: string | null; error?: string }> {
  // Create key directory and generate keys
  const genCmd = [
    `sudo mkdir -p /etc/opendkim/keys/${domain}`,
    `sudo opendkim-genkey -s ${selector} -d ${domain} -b 2048 -D /etc/opendkim/keys/${domain}/`,
    `sudo chown -R opendkim:opendkim /etc/opendkim/keys/${domain}/`,
    `sudo chmod 600 /etc/opendkim/keys/${domain}/${selector}.private`,
  ].join(' && ')

  const genResult = await execSsh(target, genCmd)

  if (genResult.code !== 0) {
    // Key might already exist — check for it
    const checkResult = await execSsh(
      target,
      `sudo cat /etc/opendkim/keys/${domain}/${selector}.txt 2>/dev/null`,
    )
    if (checkResult.code !== 0) {
      return {
        publicKey: null,
        error: `opendkim-genkey failed: ${genResult.stderr}`,
      }
    }
    // Key exists, extract it
    return { publicKey: extractDkimPublicKey(checkResult.stdout) }
  }

  // Read the generated public key file
  const readResult = await execSsh(
    target,
    `sudo cat /etc/opendkim/keys/${domain}/${selector}.txt`,
  )

  if (readResult.code !== 0) {
    return {
      publicKey: null,
      error: `Could not read DKIM public key: ${readResult.stderr}`,
    }
  }

  return { publicKey: extractDkimPublicKey(readResult.stdout) }
}

/**
 * Extract the raw public key (p= value) from an opendkim-genkey .txt file.
 * Input format:
 *   default._domainkey IN TXT ( "v=DKIM1; h=sha256; k=rsa; "
 *     "p=MIIBIjANBgk..." )
 */
function extractDkimPublicKey(txtFileContent: string): string | null {
  // A TXT string cannot exceed 255 characters, so opendkim-genkey splits a
  // 2048-bit key across several ADJACENT QUOTED STRINGS. DNS concatenates those
  // with no separator at all.
  //
  // Joining them on whitespace instead truncates the key at the first chunk
  // boundary: `p=<255 chars> <rest>` matched against [A-Za-z0-9+/=]+ stops at
  // the space. The result looks like a plausible key, publishes without
  // complaint, and then fails every signature verification — visible only to
  // receivers. So concatenate the quoted parts directly.
  const quoted = txtFileContent.match(/"[^"]*"/g)
  const joined = quoted
    ? quoted.map((chunk) => chunk.slice(1, -1)).join('')
    : txtFileContent.replace(/[()"]/g, '').replace(/\s+/g, ' ').trim()

  const match = joined.match(/p=([A-Za-z0-9+/=]+)/)
  return match?.[1] ?? null
}

// ── OpenDKIM Configuration ─────────────────────────────────────────────────

/**
 * Add domain to OpenDKIM signing table, key table, and trusted hosts.
 * Idempotent — checks if entries already exist before adding.
 */
async function configureOpenDkim(
  target: SshTarget,
  domain: string,
  selector: string,
): Promise<StepResult> {
  const signingEntry = `*@${domain} ${selector}._domainkey.${domain}`
  const keyEntry = `${selector}._domainkey.${domain} ${domain}:${selector}:/etc/opendkim/keys/${domain}/${selector}.private`
  const trustedEntry = domain

  // Idempotent: add entries only if not already present
  const cmd = [
    // Signing table
    `sudo grep -qxF '${signingEntry}' /etc/opendkim/signing.table 2>/dev/null || echo '${signingEntry}' | sudo tee -a /etc/opendkim/signing.table > /dev/null`,
    // Key table
    `sudo grep -qxF '${keyEntry}' /etc/opendkim/key.table 2>/dev/null || echo '${keyEntry}' | sudo tee -a /etc/opendkim/key.table > /dev/null`,
    // Trusted hosts
    `sudo grep -qxF '${trustedEntry}' /etc/opendkim/trusted.hosts 2>/dev/null || echo '${trustedEntry}' | sudo tee -a /etc/opendkim/trusted.hosts > /dev/null`,
  ].join(' && ')

  const result = await execSsh(target, cmd)

  if (result.code !== 0) {
    return {
      step: 'opendkim_config',
      success: false,
      error: `Failed to configure OpenDKIM: ${result.stderr}`,
    }
  }

  return { step: 'opendkim_config', success: true }
}

/**
 * Remove domain from OpenDKIM signing table, key table, trusted hosts,
 * and delete the key files.
 */
async function removeOpenDkimConfig(
  target: SshTarget,
  domain: string,
  selector: string,
): Promise<StepResult> {
  const signingEntry = `*@${domain} ${selector}._domainkey.${domain}`
  const keyEntry = `${selector}._domainkey.${domain} ${domain}:${selector}:/etc/opendkim/keys/${domain}/${selector}.private`
  const trustedEntry = domain
  const escapedSigningEntry = escapeSedPattern(signingEntry)
  const escapedKeyEntry = escapeSedPattern(keyEntry)
  const escapedTrustedEntry = escapeSedPattern(trustedEntry)
  const cmd = [
    // Remove from signing table
    `sudo sed -i '\\#^${escapedSigningEntry}$#d' /etc/opendkim/signing.table 2>/dev/null || true`,
    // Remove from key table
    `sudo sed -i '\\#^${escapedKeyEntry}$#d' /etc/opendkim/key.table 2>/dev/null || true`,
    // Remove from trusted hosts
    `sudo sed -i '\\#^${escapedTrustedEntry}$#d' /etc/opendkim/trusted.hosts 2>/dev/null || true`,
    // Remove key files
    `sudo rm -rf /etc/opendkim/keys/${domain}/`,
  ].join(' && ')

  const result = await execSsh(target, cmd)

  if (result.code !== 0) {
    return {
      step: 'opendkim_cleanup',
      success: false,
      error: `Failed to remove OpenDKIM config: ${result.stderr}`,
    }
  }

  return { step: 'opendkim_cleanup', success: true }
}

// ── Postfix Virtual Domains ────────────────────────────────────────────────

/**
 * Add domain to Postfix virtual domain maps.
 * Idempotent — checks if domain is already present.
 */
async function configurePostfixDomain(
  target: SshTarget,
  domain: string,
): Promise<StepResult> {
  const domainEntry = `${domain}  OK`
  const cmd = [
    // Add to virtual domains if not present
    `sudo grep -qxF '${domainEntry}' /etc/postfix/virtual/domains 2>/dev/null || echo '${domainEntry}' | sudo tee -a /etc/postfix/virtual/domains > /dev/null`,
    // Rebuild the hash map
    `sudo postmap /etc/postfix/virtual/domains`,
  ].join(' && ')

  const result = await execSsh(target, cmd)

  if (result.code !== 0) {
    return {
      step: 'postfix_domain',
      success: false,
      error: `Failed to configure Postfix virtual domain: ${result.stderr}`,
    }
  }

  return { step: 'postfix_domain', success: true }
}

/**
 * Remove domain from Postfix virtual domain maps.
 */
async function removePostfixDomain(
  target: SshTarget,
  domain: string,
): Promise<StepResult> {
  const escapedDomain = escapeSedPattern(domain)
  const cmd = [
    `sudo sed -i '\\#^${escapedDomain}[[:space:]][[:space:]]*OK$#d' /etc/postfix/virtual/domains 2>/dev/null || true`,
    `sudo postmap /etc/postfix/virtual/domains 2>/dev/null || true`,
  ].join(' && ')

  const result = await execSsh(target, cmd)

  if (result.code !== 0) {
    return {
      step: 'postfix_cleanup',
      success: false,
      error: `Failed to remove Postfix domain: ${result.stderr}`,
    }
  }

  return { step: 'postfix_cleanup', success: true }
}

// ── Service Reloads ────────────────────────────────────────────────────────

async function reloadServices(target: SshTarget): Promise<StepResult> {
  const cmd = [
    'sudo systemctl reload opendkim 2>/dev/null || sudo systemctl restart opendkim',
    'sudo systemctl reload opendmarc 2>/dev/null || sudo systemctl restart opendmarc',
    'sudo systemctl reload postfix 2>/dev/null || sudo systemctl restart postfix',
  ].join(' && ')

  const result = await execSsh(target, cmd)

  if (result.code !== 0) {
    return {
      step: 'service_reload',
      success: false,
      error: `Failed to reload services: ${result.stderr}`,
    }
  }

  return { step: 'service_reload', success: true }
}

// ── Main Provisioning Pipeline ─────────────────────────────────────────────

/**
 * Full domain provisioning pipeline:
 * 1. Generate DKIM key pair
 * 2. Publish A/AAAA, MX, SPF, DKIM, DMARC records to the selected authoritative PowerDNS targets
 * 3. Configure OpenDKIM signing/key tables on the assigned mail server
 * 4. Add domain to Postfix virtual domains on the assigned mail server
 * 5. Reload Postfix + OpenDKIM + OpenDMARC on the assigned mail server
 *
 * Each step is independent and logged. Failures in one step don't block others.
 */
export async function provisionDomain(
  organizationId: string,
  serverId: string,
  domainName: string,
  allServerIps?: string[],
  clientId?: string | null,
  primaryDomain?: string | null,
): Promise<ProvisionResult> {
  const selector = 'default'
  const steps: StepResult[] = []
  let dkimPublicKey: string | null = null

  const serverInfo = await getSshTarget(organizationId, serverId)
  if (!serverInfo) {
    return {
      success: false,
      dkimSelector: selector,
      dkimPublicKey: null,
      steps: [
        { step: 'ssh_connect', success: false, error: 'Server not found' },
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

  if (!process.env.SSH_PROVISION_PRIVATE_KEY) {
    return {
      success: false,
      dkimSelector: selector,
      dkimPublicKey: null,
      steps: [
        {
          step: 'ssh_connect',
          success: false,
          error: 'SSH_PROVISION_PRIVATE_KEY not set',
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

  const { target, serverIp, serverIpv6, hostname } = serverInfo
  const ips =
    allServerIps ||
    [serverIp, serverIpv6].filter((ip): ip is string => Boolean(ip))
  const advertisedNameservers = await resolveAdvertisedNameservers(
    organizationId,
    clientId ?? serverInfo.clientId,
    serverInfo,
  )
  const deliverabilityProfile = primaryDomain
    ? null
    : await resolveClientDeliverabilityProfile(
        organizationId,
        clientId ?? serverInfo.clientId,
      )
  const urlForwardingPlan = buildUrlForwardingPlan(
    domainName,
    deliverabilityProfile,
    primaryDomain,
  )
  const powerDnsTargets = await resolvePowerDnsTargets(
    organizationId,
    serverInfo,
  )

  logger.info(
    {
      serverId,
      domain: domainName,
      serverIp,
      dnsTargets: powerDnsTargets.map((dnsTarget) => dnsTarget.label),
    },
    'Starting domain provisioning',
  )

  // Step 1: Generate DKIM keys
  try {
    const dkimResult = await generateDkimKeys(target, domainName, selector)
    dkimPublicKey = dkimResult.publicKey
    steps.push({
      step: 'dkim_keygen',
      success: !!dkimPublicKey,
      error: dkimResult.error,
    })
    if (dkimPublicKey) {
      logger.info(
        { domain: domainName, keyLength: dkimPublicKey.length },
        'DKIM key pair generated',
      )
    }
  } catch (err) {
    steps.push({
      step: 'dkim_keygen',
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    })
  }

  // Step 2: Publish DNS zone to the selected authoritative PowerDNS targets.
  const mailserverHostname = hostname || `smtp2.smtpinfra.com`
  const zoneSerial = Math.floor(Date.now() / 1000)
  const baseRrsets = powerdns.buildEmailDomainRecords(
    domainName,
    serverIp,
    mailserverHostname,
    dkimPublicKey || '',
    selector,
    ips,
  )
  const rrsets = applyUrlForwardingRecords(
    baseRrsets,
    urlForwardingPlan?.rrsets ?? [],
  )
  rrsets.unshift(
    powerdns.nsRecord(domainName, advertisedNameservers),
    powerdns.soaRecord(
      domainName,
      advertisedNameservers[0] ?? DEFAULT_PLATFORM_NAMESERVERS[0],
      zoneSerial,
    ),
  )
  const filteredRrsets = dkimPublicKey
    ? rrsets
    : rrsets.filter((rs) => !rs.name.includes('_domainkey'))
  const powerDnsSteps = await publishZoneToPowerDnsTargets(
    domainName,
    filteredRrsets,
    advertisedNameservers,
    powerDnsTargets,
  )
  steps.push(...powerDnsSteps)
  if (urlForwardingPlan) {
    steps.push({
      step: 'url_forwarding',
      success: true,
      detail:
        urlForwardingPlan.record.status === 'configured'
          ? `Forwarding DNS points ${urlForwardingPlan.record.hosts.join(', ')} to ${urlForwardingPlan.record.target}`
          : urlForwardingPlan.record.error,
    })
  }

  // Step 3: Configure OpenDKIM
  if (dkimPublicKey) {
    try {
      const opendkimResult = await configureOpenDkim(
        target,
        domainName,
        selector,
      )
      steps.push(opendkimResult)
    } catch (err) {
      steps.push({
        step: 'opendkim_config',
        success: false,
        error: err instanceof Error ? err.message : 'Unknown error',
      })
    }
  } else {
    steps.push({
      step: 'opendkim_config',
      success: false,
      error: 'Skipped because DKIM key generation failed',
    })
  }

  // Step 4: Configure Postfix virtual domain
  try {
    const postfixResult = await configurePostfixDomain(target, domainName)
    steps.push(postfixResult)
  } catch (err) {
    steps.push({
      step: 'postfix_domain',
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    })
  }

  // Step 5: Reload services
  try {
    const reloadResult = await reloadServices(target)
    steps.push(reloadResult)
  } catch (err) {
    steps.push({
      step: 'service_reload',
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    })
  }

  // Delegation. Everything above made this server AUTHORITATIVE for the domain,
  // but authority is worthless until the registry points at it — otherwise the
  // zone sits there and no resolver ever asks. Glue records do not do this: they
  // publish the address of a nameserver host, not the delegation of a domain.
  //
  // Non-fatal. A domain registered away from Porkbun cannot be delegated from
  // here, and that is an ordinary case — it is reported with the exact
  // nameservers to set rather than failing a provision that otherwise worked.
  await (async () => {
    if (advertisedNameservers.length === 0) {
      steps.push({
        step: 'registry_delegation',
        success: true,
        detail: 'No advertised nameservers to delegate to; skipped',
      })
      return
    }

    const credentials = await getPorkbunCredentials(organizationId)
    if (!credentials) {
      steps.push({
        step: 'registry_delegation',
        success: true,
        detail: `No active Porkbun provider, so delegation was not changed. Point ${domainName} at ${advertisedNameservers.join(
          ', ',
        )} at its registrar, or mail will not authenticate.`,
      })
      return
    }

    try {
      const result = await porkbun.ensureNameservers(
        credentials,
        domainName,
        advertisedNameservers,
      )
      steps.push({
        step: 'registry_delegation',
        success: true,
        detail:
          result.action === 'skipped'
            ? result.reason
            : `Registry delegation ${result.action}: ${domainName} -> ${advertisedNameservers.join(', ')}`,
      })
    } catch (error) {
      steps.push({
        step: 'registry_delegation',
        success: false,
        error: `Could not set registry delegation for ${domainName} (${
          error instanceof Error ? error.message : 'unknown error'
        }). Set its nameservers to ${advertisedNameservers.join(', ')} manually — DKIM and SPF will not be visible until you do.`,
      })
    }
  })()

  const allSucceeded = steps.every((s) => s.success)
  const spfValue = buildSpfValue(ips)
  const ipv6Addresses = ips.filter((ip) => ip.includes(':'))
  const mailserver = hostname || 'smtp2.smtpinfra.com'
  const apexAValue =
    urlForwardingPlan?.record.status === 'configured' &&
    urlForwardingPlan.record.dnsTarget?.type === 'A'
      ? (urlForwardingPlan.record.dnsTarget.values[0] ?? serverIp)
      : serverIp

  logger.info(
    {
      domain: domainName,
      success: allSucceeded,
      steps: steps.map((s) => `${s.step}:${s.success ? 'ok' : 'FAIL'}`),
    },
    'Domain DNS provisioning complete',
  )

  return {
    success: allSucceeded,
    dkimSelector: selector,
    dkimPublicKey,
    steps,
    dnsRecords: {
      a: { host: domainName, value: apexAValue },
      aaaa:
        ipv6Addresses.length > 0
          ? { host: domainName, values: ipv6Addresses }
          : null,
      nameservers: advertisedNameservers.map((host) => ({ host })),
      spf: spfValue,
      dkim: dkimPublicKey
        ? {
            selector,
            publicKey: dkimPublicKey,
            host: `${selector}._domainkey`,
          }
        : null,
      dmarc: `v=DMARC1; p=none; rua=mailto:dmarc@${domainName}`,
      mx: [{ priority: 10, host: `${mailserver}.` }],
      urlForwarding: urlForwardingPlan?.record ?? null,
    },
  }
}

/**
 * Full domain deprovisioning pipeline:
 * 1. Delete the PowerDNS zone from the selected authoritative DNS targets
 * 2. Remove OpenDKIM config + key files from the assigned mail server
 * 3. Remove from Postfix virtual domains on the assigned mail server
 * 4. Reload mail services on the assigned mail server
 */
export async function deprovisionDomain(
  organizationId: string,
  serverId: string,
  domainName: string,
): Promise<StepResult[]> {
  const steps: StepResult[] = []

  const serverInfo = await getSshTarget(organizationId, serverId)
  if (!serverInfo) {
    return [{ step: 'ssh_connect', success: false, error: 'Server not found' }]
  }

  if (!process.env.SSH_PROVISION_PRIVATE_KEY) {
    return [
      {
        step: 'ssh_connect',
        success: false,
        error: 'SSH_PROVISION_PRIVATE_KEY not set',
      },
    ]
  }

  const { target } = serverInfo

  // Refuse to tear down a zone the registry still delegates here. Deleting it
  // while the delegation stands takes the domain fully dark: its nameservers
  // would answer for nothing at all, which is worse than pointing at stale
  // records. This mirrors the server-level guard that refuses to deprovision
  // while domains or inboxes remain.
  //
  // Only applicable because provisionDomain now sets delegation; a domain
  // delegated by hand elsewhere is still caught, which is the point.
  const serverNameservers = await resolveAdvertisedNameservers(
    organizationId,
    serverInfo.clientId,
    serverInfo,
  )
  if (serverNameservers.length > 0) {
    const porkbunCredentials = await getPorkbunCredentials(organizationId)
    if (porkbunCredentials) {
      try {
        const registryNs = await porkbun.getNameservers(
          porkbunCredentials,
          domainName,
        )
        const normalize = (host: string) =>
          host.trim().toLowerCase().replace(/\.+$/, '')
        const stillDelegated = registryNs
          .map(normalize)
          .some((host) => serverNameservers.map(normalize).includes(host))

        if (stillDelegated) {
          return [
            {
              step: 'registry_delegation',
              success: false,
              error: `${domainName} is still delegated to this server (${registryNs.join(
                ', ',
              )}). Repoint its nameservers at the registrar before deprovisioning, or the domain will stop resolving entirely.`,
            },
          ]
        }
      } catch {
        // Not readable from Porkbun — almost certainly registered elsewhere,
        // so there is no delegation of ours to strand. Continue.
      }
    }
  }

  const selector = 'default'
  const powerDnsTargets = await resolvePowerDnsTargets(
    organizationId,
    serverInfo,
  )

  logger.info(
    {
      serverId,
      domain: domainName,
      dnsTargets: powerDnsTargets.map((dnsTarget) => dnsTarget.label),
    },
    'Starting domain deprovisioning',
  )

  // Step 1: Delete the PowerDNS zone from the selected authoritative targets.
  steps.push(
    ...(await deleteZoneFromPowerDnsTargets(domainName, powerDnsTargets)),
  )

  // Step 2: Remove OpenDKIM config
  try {
    const result = await removeOpenDkimConfig(target, domainName, selector)
    steps.push(result)
  } catch (err) {
    steps.push({
      step: 'opendkim_cleanup',
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    })
  }

  // Step 3: Remove Postfix virtual domain
  try {
    const result = await removePostfixDomain(target, domainName)
    steps.push(result)
  } catch (err) {
    steps.push({
      step: 'postfix_cleanup',
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    })
  }

  // Step 4: Reload services
  try {
    const result = await reloadServices(target)
    steps.push(result)
  } catch (err) {
    steps.push({
      step: 'service_reload',
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    })
  }

  logger.info(
    {
      domain: domainName,
      steps: steps.map((s) => `${s.step}:${s.success ? 'ok' : 'FAIL'}`),
    },
    'Domain deprovisioning complete',
  )

  return steps
}

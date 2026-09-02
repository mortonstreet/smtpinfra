'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useActiveOrganization } from '@/lib/auth-client'
import { ENDPOINTS, QUERY_KEYS, env } from '@/lib/config'
import { get, post, patch, del } from '@/lib/api'
import type { InboxIssueSeverity } from '@shared/types/src'
import type { Inbox, Server } from './useServers'

// Types
export interface WarmupConfig {
  enabled: boolean
  provider: 'seed_pool' | 'smartlead'
  // Seed pool options
  dailyTarget: number
  totalWarmupPerDay?: number
  dailyRampUp?: number
  replyRatePercent?: number
  currentDay?: number
  startDate?: string
  // Smartlead options
  smartleadAccountId?: number
}

export interface ConnectionProbeHealth {
  success: boolean
  error?: string
  latencyMs?: number
  /**
   * 'unknown' means the probe could not be carried out (for example the
   * backend's egress to the submission port is blocked) — it is not evidence
   * that the mailbox is broken.
   */
  state?: 'ok' | 'failed' | 'unknown'
  /** Which vantage point produced the result. */
  via?: 'direct' | 'ssh'
  checkedAt?: string
}

export interface MailboxWithStats {
  id: string
  organizationId: string
  serverId: string
  domainId: string
  clientId?: string | null
  email: string
  displayName: string
  status: string
  warmupConfig: WarmupConfig | null
  createdAt: string
  updatedAt: string
  // Computed / joined fields
  serverName?: string
  domainName?: string
  clientName?: string
  dailySent: number
  dailyLimit: number
  warmupEnabled: boolean
  warmupReputation: number | null
  hasIssue: boolean
  issueSeverity?: InboxIssueSeverity
  issueMessage?: string
  smartleadAccountId?: number | null
  smartleadLastSyncedAt?: string
  smartleadSyncStatus?:
    | 'queued'
    | 'syncing'
    | 'synced'
    | 'failed'
    | 'not_found'
    | 'skipped'
  smartleadSyncSource?: 'auto' | 'manual'
  smartleadSyncStartedAt?: string
  smartleadSyncCompletedAt?: string
  smartleadSyncError?: string
  smartleadCampaignCount?: number | null
  smartleadSmtpSuccess?: boolean | null
  smartleadImapSuccess?: boolean | null
  smartleadWarmupStatus?: string
  smtpHealth?: ConnectionProbeHealth | null
  imapHealth?: ConnectionProbeHealth | null
  connectionLastCheckedAt?: string
  recentBounceCount?: number
  recentMailDaemonCount?: number
  lastBounceAt?: string
  lastBounceCode?: string
  lastBounceMessage?: string
  lastMailDaemonAt?: string
  lastMailDaemonFromAddress?: string
  lastMailDaemonSubject?: string
  lastMailDaemonPreview?: string
  deliveryImpaired?: boolean
  deliveryImpairmentReason?: string
  deliveryLastSignalAt?: string
}

export interface WarmupStats {
  date: string
  sentCount: number
  warmupSent: number
  campaignSent: number
  failedCount: number
  openRate?: number
  replyRate?: number
}

export interface InboxIssue {
  id: string
  inboxId: string
  type: string
  severity: InboxIssueSeverity
  message: string
  details?: Record<string, unknown>
  createdAt: string
  resolvedAt?: string
}

export interface DailyStats {
  sentToday: number
  dailyLimit: number
  warmupSentToday: number
  campaignSentToday: number
}

interface ConfigureWarmupData {
  enabled?: boolean
  provider?: 'seed_pool' | 'smartlead'
  dailyTarget?: number
  totalWarmupPerDay?: number
  dailyRampUp?: number
  replyRatePercent?: number
}

interface BulkOperation {
  action:
    | 'enable_warmup'
    | 'disable_warmup'
    | 'check_connection'
    | 'repair_connection'
    | 'delete'
    | 'pause'
    | 'resume'
  inboxIds: string[]
}

interface BulkOperationResult {
  success: boolean
  affected: number
  failed?: Array<{ inboxId: string; email?: string; error: string }>
}

interface BulkSmartleadRegistrationData {
  inboxIds: string[]
  totalWarmupPerDay?: number
  dailyRampUp?: number
  replyRatePercent?: number
}

interface RefreshSmartleadMailboxesData {
  clientId?: string
}

export interface SmartleadMailboxReconciliationSummary {
  checkedAt: string | null
  scopeClientId?: string | null
  localTotal: number
  smartleadLiveTotal: number
  matched: number
  missingFromSmartlead: number
  externalOnly: number
  duplicateSmartleadAccounts: number
  missingFromSmartleadSample: string[]
  externalOnlySample: string[]
  source: 'smartlead_api'
}

export interface MailboxesOverviewStats {
  totalMailboxes: number
  activeMailboxes: number
  warmupEnabled: number
  withIssues: number
  totalSentToday: number
  avgWarmupReputation: number | null
  smartleadLiveTotal: number | null
  smartleadMatched: number | null
  smartleadMissing: number
  smartleadExternalOnly: number | null
  smartleadSynced: number
  smartleadFailed: number
  smartleadQueued: number
  smartleadSyncing: number
  smartleadUnscanned: number
  smartleadLastCheckedAt: string | null
}

interface TestConnectionResult {
  smtp: {
    success: boolean
    error?: string
    latencyMs?: number
  }
  imap: {
    success: boolean
    error?: string
    latencyMs?: number
  }
}

export interface SmartleadCsvExportSkippedInbox {
  inboxId: string
  email?: string
  reason: string
}

export interface SmartleadCsvExportResult {
  exportedCount: number
  skipped: SmartleadCsvExportSkippedInbox[]
}

const SMARTLEAD_REGISTRATION_BATCH_SIZE = 100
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

function splitIntoBatches<T>(items: T[], batchSize: number) {
  const batches: T[][] = []

  for (let index = 0; index < items.length; index += batchSize) {
    batches.push(items.slice(index, index + batchSize))
  }

  return batches
}

function parseObject<T>(value: unknown): T | null {
  if (!value) return null

  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T
    } catch {
      return null
    }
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

function normalizeHostList(hosts: unknown[]): string[] {
  return hosts
    .flatMap((host) => (Array.isArray(host) ? host : [host]))
    .map(getStringValue)
    .filter((host): host is string => Boolean(host))
    .filter((host, index, values) => values.indexOf(host) === index)
}

function resolveImapCredentials(inbox: Inbox, server: Server) {
  const inboxImap = parseObject<Record<string, unknown>>(inbox.imapCredentials)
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
  const inboxPassword =
    getStringValue(inboxImap?.password) ?? getStringValue(inboxImap?.pass)

  if (inboxUser && inboxPassword) {
    return {
      host,
      port,
      user: inboxUser,
      password: inboxPassword,
      secure,
    }
  }

  const masterUser = getStringValue(serverImap?.username)
  const masterPassword = getStringValue(serverImap?.password)
  if (masterUser && masterPassword) {
    return {
      host,
      port,
      user: `${inbox.email}*${masterUser}`,
      password: masterPassword,
      secure,
    }
  }

  throw new Error('IMAP credentials are not configured for this inbox')
}

function resolveSmartleadSmtpCredentials(inbox: Inbox, server: Server) {
  const smtpConfig = parseRecordObject(server.smtpConfig)
  const smtpCredentials = parseRecordObject(inbox.smtpCredentials)
  const port = getNumberValue(smtpConfig.port, 587)
  const secure =
    smtpConfig.secure !== undefined
      ? getBooleanValue(smtpConfig.secure, port === 465)
      : port === 465
  const fallbackHosts = normalizeHostList([
    smtpConfig.host,
    server.hostname,
    server.ipAddress,
  ])
  const host = fallbackHosts[0]
  const username =
    getStringValue(smtpCredentials.username) ??
    getStringValue(smtpCredentials.user)
  const password =
    getStringValue(smtpCredentials.password) ??
    getStringValue(smtpCredentials.pass)

  if (!host) {
    throw new Error('SMTP host is missing for this inbox server')
  }

  if (!username || !password) {
    throw new Error('SMTP credentials are missing for this inbox')
  }

  return {
    host,
    port,
    secure,
    username,
    password,
  }
}

function escapeCsvCell(value: string | number | boolean) {
  return `"${String(value).replace(/"/g, '""')}"`
}

function buildSmartleadCsvRow(inbox: Inbox, server: Server) {
  const smtp = resolveSmartleadSmtpCredentials(inbox, server)
  const imap = resolveImapCredentials(inbox, server)
  const warmupConfig = parseObject<Record<string, unknown>>(inbox.warmupConfig)
  const smartleadWarmupEnabled =
    getBooleanValue(warmupConfig?.enabled, false) &&
    (((warmupConfig?.provider as string | undefined) ?? 'seed_pool') ===
      'smartlead' ||
      typeof warmupConfig?.smartleadAccountId === 'number')
  const usesDifferentImap =
    imap.user !== smtp.username || imap.password !== smtp.password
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
    usesDifferentImap ? imap.user : '',
    usesDifferentImap ? imap.password : '',
  ] as const
}

async function buildSmartleadCsvFallback(orgId: string, inboxIds: string[]) {
  const uniqueInboxIds = [...new Set(inboxIds)]
  const inboxResults = await Promise.all(
    uniqueInboxIds.map(async (inboxId) => {
      try {
        const result = await get<{ inbox: Inbox }>(
          ENDPOINTS.INBOXES.GET(orgId, inboxId),
        )
        return {
          inboxId,
          inbox: result.inbox,
          error: null,
        }
      } catch (error) {
        return {
          inboxId,
          inbox: null,
          error:
            error instanceof Error
              ? error.message
              : 'Inbox could not be loaded',
        }
      }
    }),
  )
  const skipped: SmartleadCsvExportSkippedInbox[] = []
  const inboxes = inboxResults
    .map((result) => {
      if (!result.inbox) {
        skipped.push({
          inboxId: result.inboxId,
          reason: result.error ?? 'Inbox could not be loaded',
        })
        return null
      }

      return result.inbox
    })
    .filter((inbox): inbox is Inbox => Boolean(inbox))

  const uniqueServerIds = [...new Set(inboxes.map((inbox) => inbox.serverId))]
  const serverResults = await Promise.all(
    uniqueServerIds.map(async (serverId) => {
      try {
        const result = await get<{ server: Server }>(
          ENDPOINTS.SERVERS.GET(orgId, serverId),
        )
        return {
          serverId,
          server: result.server,
          error: null,
        }
      } catch (error) {
        return {
          serverId,
          server: null,
          error:
            error instanceof Error
              ? error.message
              : 'Server could not be loaded',
        }
      }
    }),
  )
  const inboxById = new Map(inboxes.map((inbox) => [inbox.id, inbox] as const))
  const serverById = new Map<string, Server>()
  const serverErrorById = new Map<string, string>()

  for (const result of serverResults) {
    if (result.server) {
      serverById.set(result.server.id, result.server)
    } else {
      serverErrorById.set(
        result.serverId,
        result.error ?? 'Server could not be loaded',
      )
    }
  }

  const rows: Array<ReadonlyArray<string | number | boolean>> = []

  for (const inboxId of uniqueInboxIds) {
    const inbox = inboxById.get(inboxId)
    if (!inbox) {
      continue
    }

    const server = serverById.get(inbox.serverId)
    if (!server) {
      skipped.push({
        inboxId,
        email: inbox.email,
        reason:
          serverErrorById.get(inbox.serverId) ??
          `Server not found for inbox ${inbox.email}`,
      })
      continue
    }

    try {
      rows.push(buildSmartleadCsvRow(inbox, server))
    } catch (error) {
      skipped.push({
        inboxId,
        email: inbox.email,
        reason:
          error instanceof Error
            ? error.message
            : 'Inbox could not be exported',
      })
    }
  }

  if (rows.length === 0) {
    throw new Error(skipped[0]?.reason ?? 'No exportable inboxes found')
  }

  const csv = [SMARTLEAD_CSV_HEADERS, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\r\n')
  const dateStamp = new Date().toISOString().slice(0, 10)

  return {
    filename: `smartlead-inboxes-${rows.length}-${dateStamp}.csv`,
    blob: new Blob([`\uFEFF${csv}\r\n`], {
      type: 'text/csv; charset=utf-8',
    }),
    exportedCount: rows.length,
    skipped,
  }
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const download = document.createElement('a')

  download.href = url
  download.download = filename
  document.body.appendChild(download)
  download.click()
  document.body.removeChild(download)
  URL.revokeObjectURL(url)
}

// Mailboxes list with enhanced stats
export function useMailboxes(clientId?: string) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.mailboxes(orgId, clientId),
    queryFn: async () => {
      const result = await get<{ mailboxes: MailboxWithStats[] }>(
        ENDPOINTS.MAILBOXES.LIST(orgId!, clientId),
      )
      return result.mailboxes ?? []
    },
    enabled: !!orgId,
    refetchInterval: (query) => {
      const data = query.state.data as MailboxWithStats[] | undefined
      const hasActiveSync = data?.some((mailbox) =>
        ['queued', 'syncing'].includes(mailbox.smartleadSyncStatus ?? ''),
      )
      return hasActiveSync ? 2500 : 15 * 60 * 1000
    },
  })
}

// Get mailboxes overview stats
export function useMailboxesStats(clientId?: string) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.mailboxesStats(orgId, clientId),
    queryFn: async () => {
      const result = await get<MailboxesOverviewStats>(
        ENDPOINTS.MAILBOXES.STATS(orgId!, clientId),
      )
      return result
    },
    enabled: !!orgId,
    refetchInterval: (query) => {
      const data = query.state.data as MailboxesOverviewStats | undefined
      const hasActiveSync =
        (data?.smartleadQueued ?? 0) > 0 || (data?.smartleadSyncing ?? 0) > 0
      return hasActiveSync ? 2500 : 15 * 60 * 1000
    },
  })
}

// Configure warmup settings for an inbox
export function useConfigureWarmup() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async ({
      inboxId,
      data,
    }: {
      inboxId: string
      data: ConfigureWarmupData
    }) => {
      const result = await patch<{ warmupConfig: WarmupConfig }>(
        ENDPOINTS.INBOXES.WARMUP.CONFIG(orgId!, inboxId),
        data,
      )
      return result.warmupConfig
    },
    onSuccess: (_, { inboxId }) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.mailboxes(orgId) })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.inbox(orgId, inboxId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.inboxWarmupConfig(orgId, inboxId),
      })
    },
  })
}

// Quick toggle warmup on/off
export function useToggleWarmup() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async ({
      inboxId,
      enabled,
    }: {
      inboxId: string
      enabled: boolean
    }) => {
      if (!orgId) throw new Error('No active organization')

      const result = await post<{ warmupConfig: WarmupConfig }>(
        ENDPOINTS.INBOXES.WARMUP.TOGGLE(orgId, inboxId),
        { enabled },
      )
      return result.warmupConfig
    },
    onMutate: async ({ inboxId, enabled }) => {
      if (!orgId) return { previousMailboxes: [] }

      await queryClient.cancelQueries({ queryKey: QUERY_KEYS.mailboxes(orgId) })

      const previousMailboxes = queryClient.getQueriesData<MailboxWithStats[]>({
        queryKey: QUERY_KEYS.mailboxes(orgId),
      })

      queryClient.setQueriesData<MailboxWithStats[]>(
        { queryKey: QUERY_KEYS.mailboxes(orgId) },
        (old) =>
          old?.map((mailbox) => {
            if (mailbox.id !== inboxId) return mailbox

            const warmupConfig: WarmupConfig = {
              provider: 'seed_pool',
              dailyTarget: 50,
              totalWarmupPerDay: 15,
              dailyRampUp: 5,
              replyRatePercent: 30,
              ...mailbox.warmupConfig,
              enabled,
            }

            return {
              ...mailbox,
              warmupConfig,
              warmupEnabled: enabled,
              warmupReputation: enabled ? mailbox.warmupReputation : null,
            }
          }),
      )

      return { previousMailboxes }
    },
    onError: (_error, _variables, context) => {
      context?.previousMailboxes.forEach(([queryKey, data]) => {
        queryClient.setQueryData(queryKey, data)
      })
    },
    onSuccess: (_, { inboxId }) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.mailboxes(orgId) })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.mailboxesStats(orgId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.inbox(orgId, inboxId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.inboxWarmupConfig(orgId, inboxId),
      })
    },
  })
}

// Get 7-day warmup stats for an inbox
export function useWarmupStats(inboxId?: string) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.inboxWarmupStats(orgId, inboxId),
    queryFn: async () => {
      const result = await get<{ stats: WarmupStats[] }>(
        ENDPOINTS.INBOXES.WARMUP.STATS(orgId!, inboxId!),
      )
      return result.stats ?? []
    },
    enabled: !!orgId && !!inboxId,
  })
}

// Get daily stats for an inbox
export function useDailyStats(inboxId?: string) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.inboxDailyStats(orgId, inboxId),
    queryFn: async () => {
      const result = await get<DailyStats>(
        ENDPOINTS.INBOXES.DAILY_STATS(orgId!, inboxId!),
      )
      return result
    },
    enabled: !!orgId && !!inboxId,
  })
}

// Get issues for an inbox
export function useInboxIssues(inboxId?: string) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.inboxIssues(orgId, inboxId),
    queryFn: async () => {
      const result = await get<{ issues: InboxIssue[] }>(
        ENDPOINTS.INBOXES.ISSUES(orgId!, inboxId!),
      )
      return result.issues ?? []
    },
    enabled: !!orgId && !!inboxId,
  })
}

// Bulk operations on mailboxes
export function useBulkMailboxOperation() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (data: BulkOperation) => {
      const result = await post<BulkOperationResult>(
        ENDPOINTS.INBOXES.BULK(orgId!),
        data,
      )
      return result
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.mailboxes(orgId) })
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.inboxes(orgId) })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.mailboxesStats(orgId),
      })
    },
    onError: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.mailboxes(orgId) })
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.inboxes(orgId) })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.mailboxesStats(orgId),
      })
    },
  })
}

export function useBulkRegisterSmartlead() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (data: BulkSmartleadRegistrationData) => {
      if (!orgId) {
        throw new Error('No active organization')
      }

      const batches = splitIntoBatches(
        [...new Set(data.inboxIds)],
        SMARTLEAD_REGISTRATION_BATCH_SIZE,
      )
      const aggregatedResults: Array<{
        inboxId: string
        email?: string
        status: 'queued' | 'failed'
        detail: string
      }> = []
      let queuedCount = 0
      let failedCount = 0
      let firstRunId: string | null = null
      let lastBatchError: string | null = null

      for (const batch of batches) {
        try {
          const response = await post<{
            status: 'queued'
            runId: string
            queuedCount: number
            failedCount: number
            results: Array<{
              inboxId: string
              email?: string
              status: 'queued' | 'failed'
              detail: string
            }>
          }>(ENDPOINTS.INBOXES.BULK_REGISTER_SMARTLEAD(orgId), {
            ...data,
            inboxIds: batch,
          })

          firstRunId ??= response.runId
          queuedCount += response.queuedCount
          failedCount += response.failedCount
          aggregatedResults.push(...response.results)
        } catch (error) {
          lastBatchError =
            error instanceof Error
              ? error.message
              : 'Smartlead registration failed'
          failedCount += batch.length
          aggregatedResults.push(
            ...batch.map((inboxId) => ({
              inboxId,
              status: 'failed' as const,
              detail: lastBatchError ?? 'Smartlead registration failed',
            })),
          )
        }
      }

      if (!firstRunId) {
        throw new Error(lastBatchError ?? 'Smartlead registration failed')
      }

      return {
        status: 'queued' as const,
        runId: firstRunId,
        queuedCount,
        failedCount,
        results: aggregatedResults,
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.mailboxes(orgId) })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.mailboxesStats(orgId),
      })
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.inboxes(orgId) })
    },
  })
}

export function useRefreshMailboxesSmartleadData() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (data: RefreshSmartleadMailboxesData = {}) => {
      return await post<{
        status: 'queued' | 'empty'
        runId: string
        runIds?: string[]
        queuedCount: number
        skipAutoUntil: string | null
        smartleadReconciliation: SmartleadMailboxReconciliationSummary | null
      }>(ENDPOINTS.MAILBOXES.REFRESH_SMARTLEAD(orgId!), data)
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.mailboxes(orgId, variables?.clientId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.mailboxesStats(orgId, variables?.clientId),
      })
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.inboxes(orgId) })
    },
  })
}

export function useExportSmartleadCsv() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async ({
      inboxIds,
    }: {
      inboxIds: string[]
    }): Promise<SmartleadCsvExportResult> => {
      if (!orgId) {
        throw new Error('No active organization')
      }

      const response = await fetch(
        `${env.API_URL}${ENDPOINTS.INBOXES.EXPORT_SMARTLEAD_CSV(orgId)}`,
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ inboxIds }),
        },
      )

      if (!response.ok) {
        if (response.status === 404) {
          const fallback = await buildSmartleadCsvFallback(orgId, inboxIds)
          downloadBlob(fallback.blob, fallback.filename)
          return {
            exportedCount: fallback.exportedCount,
            skipped: fallback.skipped,
          }
        }

        const clonedResponse = response.clone()
        const body = await response.json().catch(() => null)
        const fallbackText = await clonedResponse.text().catch(() => '')
        throw new Error(
          body?.error ||
            body?.message ||
            `Export failed (${response.status} ${response.statusText})${
              fallbackText && !fallbackText.startsWith('<!DOCTYPE')
                ? `: ${fallbackText}`
                : ''
            }`,
        )
      }

      const blob = await response.blob()
      const disposition = response.headers.get('content-disposition') ?? ''
      const filenameMatch = disposition.match(/filename="([^"]+)"/i)

      downloadBlob(blob, filenameMatch?.[1] ?? 'smartlead-inboxes.csv')
      return {
        exportedCount: [...new Set(inboxIds)].length,
        skipped: [],
      }
    },
  })
}

// Test SMTP/IMAP connection for an inbox
export function useTestMailboxConnection() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (inboxId: string) => {
      const result = await post<TestConnectionResult>(
        ENDPOINTS.INBOXES.TEST(orgId!, inboxId),
      )
      return result
    },
    onSuccess: (_, inboxId) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.mailboxes(orgId) })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.inbox(orgId, inboxId),
      })
    },
  })
}

// Send a one-off email from a mailbox
export function useSendInboxEmail() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({
      inboxId,
      to,
      subject,
      body,
    }: {
      inboxId: string
      to: string
      subject: string
      body: string
    }) => {
      const result = await post<{
        success: boolean
        messageId?: string
        threadId?: string
        emailId?: string
        uniboxError?: string
      }>(ENDPOINTS.INBOXES.SEND(orgId!, inboxId), { to, subject, body })
      return result
    },
    onSuccess: (result, { inboxId }) => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxThreads(orgId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxEmails(orgId),
      })
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.uniboxStats(orgId) })
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.mailboxes(orgId) })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.mailboxesStats(orgId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.inboxDailyStats(orgId, inboxId),
      })
      if (result.threadId) {
        queryClient.invalidateQueries({
          queryKey: QUERY_KEYS.uniboxThread(orgId, result.threadId),
        })
      }
    },
    onError: (_error, { inboxId }) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.mailboxes(orgId) })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.mailboxesStats(orgId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.inboxDailyStats(orgId, inboxId),
      })
    },
  })
}

// Delete inbox
export function useDeleteMailbox() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (inboxId: string) => {
      await del(ENDPOINTS.INBOXES.DELETE(orgId!, inboxId))
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.mailboxes(orgId) })
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.inboxes(orgId) })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.mailboxesStats(orgId),
      })
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.servers(orgId) })
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.domains(orgId) })
    },
  })
}

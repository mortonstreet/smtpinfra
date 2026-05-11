'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useActiveOrganization } from '@/lib/auth-client'
import { ENDPOINTS, QUERY_KEYS, env } from '@/lib/config'
import { get, post, patch, del } from '@/lib/api'
import type { InboxIssueSeverity } from '@shared/types/src'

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
  action: 'enable_warmup' | 'disable_warmup' | 'delete' | 'pause' | 'resume'
  inboxIds: string[]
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
      const result = await get<{
        totalMailboxes: number
        activeMailboxes: number
        warmupEnabled: number
        withIssues: number
        totalSentToday: number
        avgWarmupReputation: number | null
      }>(ENDPOINTS.MAILBOXES.STATS(orgId!, clientId))
      return result
    },
    enabled: !!orgId,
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
      const result = await post<{ success: boolean; affected: number }>(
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
  })
}

export function useBulkRegisterSmartlead() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (data: BulkSmartleadRegistrationData) => {
      return await post<{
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
      }>(ENDPOINTS.INBOXES.BULK_REGISTER_SMARTLEAD(orgId!), data)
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
    mutationFn: async ({ inboxIds }: { inboxIds: string[] }) => {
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
      const url = URL.createObjectURL(blob)
      const download = document.createElement('a')
      const disposition = response.headers.get('content-disposition') ?? ''
      const filenameMatch = disposition.match(/filename="([^"]+)"/i)

      download.href = url
      download.download =
        filenameMatch?.[1] ?? 'smartlead-inboxes.csv'
      document.body.appendChild(download)
      download.click()
      document.body.removeChild(download)
      URL.revokeObjectURL(url)
    },
  })
}

// Test SMTP/IMAP connection for an inbox
export function useTestMailboxConnection() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (inboxId: string) => {
      const result = await post<TestConnectionResult>(
        ENDPOINTS.INBOXES.TEST(orgId!, inboxId),
      )
      return result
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

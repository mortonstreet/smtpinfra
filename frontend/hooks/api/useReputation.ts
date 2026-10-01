'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useActiveOrganization } from '@/lib/auth-client'
import { ENDPOINTS, QUERY_KEYS } from '@/lib/config'
import { get, post, del } from '@/lib/api'
import {
  IpReputationWithDetails,
  DomainHealthWithDetails,
  WarmupStatsWithDetails,
  ProviderDeliverabilityStats,
  ReputationAlertResponse,
  ReputationOverviewStats,
  IpReputationHistoryPoint,
  DomainHealthHistoryPoint,
  WarmupHistoryPoint,
  RblCheckSummary,
  RblDiscoverResponse,
  RblEvent,
  RblMonitorStatus,
  RblTarget,
  RblTargetStatus,
  DomainAuditReport,
} from '@shared/types/src'

// ==========================================
// Overview Hooks
// ==========================================

export function useReputationOverview() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.reputationOverview(orgId),
    queryFn: async () => {
      const result = await get<{ data: ReputationOverviewStats }>(
        ENDPOINTS.REPUTATION.OVERVIEW(orgId!),
      )
      return result.data
    },
    enabled: !!orgId,
  })
}

// ==========================================
// IP Reputation Hooks
// ==========================================

export function useIpReputations() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.reputationIps(orgId),
    queryFn: async () => {
      const result = await get<{ data: IpReputationWithDetails[] }>(
        ENDPOINTS.REPUTATION.IPS.LIST(orgId!),
      )
      return result.data
    },
    enabled: !!orgId,
  })
}

export function useIpReputation(ipId: string | undefined) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.reputationIp(orgId, ipId),
    queryFn: async () => {
      const result = await get<{ data: IpReputationWithDetails }>(
        ENDPOINTS.REPUTATION.IPS.GET(orgId!, ipId!),
      )
      return result.data
    },
    enabled: !!orgId && !!ipId,
  })
}

export function useIpReputationHistory(
  ipId: string | undefined,
  days: number = 30,
) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.reputationIpHistory(orgId, ipId),
    queryFn: async () => {
      const result = await get<{ data: IpReputationHistoryPoint[] }>(
        `${ENDPOINTS.REPUTATION.IPS.HISTORY(orgId!, ipId!)}?days=${days}`,
      )
      return result.data
    },
    enabled: !!orgId && !!ipId,
  })
}

export function useTriggerBlacklistCheck() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (ipId: string) => {
      const result = await post<{ data: IpReputationWithDetails }>(
        ENDPOINTS.REPUTATION.IPS.CHECK(orgId!, ipId),
      )
      return result.data
    },
    onSuccess: (_, ipId) => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.reputationIps(orgId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.reputationIp(orgId, ipId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.reputationOverview(orgId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.reputationAlerts(orgId),
      })
    },
  })
}

// ==========================================
// Domain Health Hooks
// ==========================================

export function useDomainHealths() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.reputationDomains(orgId),
    queryFn: async () => {
      const result = await get<{ data: DomainHealthWithDetails[] }>(
        ENDPOINTS.REPUTATION.DOMAINS.LIST(orgId!),
      )
      return result.data
    },
    enabled: !!orgId,
  })
}

export function useDomainHealth(domainId: string | undefined) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.reputationDomain(orgId, domainId),
    queryFn: async () => {
      const result = await get<{ data: DomainHealthWithDetails }>(
        ENDPOINTS.REPUTATION.DOMAINS.GET(orgId!, domainId!),
      )
      return result.data
    },
    enabled: !!orgId && !!domainId,
  })
}

export function useDomainHealthHistory(
  domainId: string | undefined,
  days: number = 30,
) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.reputationDomainHistory(orgId, domainId),
    queryFn: async () => {
      const result = await get<{ data: DomainHealthHistoryPoint[] }>(
        `${ENDPOINTS.REPUTATION.DOMAINS.HISTORY(orgId!, domainId!)}?days=${days}`,
      )
      return result.data
    },
    enabled: !!orgId && !!domainId,
  })
}

export function useTriggerDnsCheck() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (domainId: string) => {
      const result = await post<{ data: DomainHealthWithDetails }>(
        ENDPOINTS.REPUTATION.DOMAINS.CHECK(orgId!, domainId),
      )
      return result.data
    },
    onSuccess: (_, domainId) => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.reputationDomains(orgId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.reputationDomain(orgId, domainId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.reputationDomainHistory(orgId, domainId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.reputationOverview(orgId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.reputationAlerts(orgId),
      })
    },
  })
}

// ==========================================
// Warmup Stats Hooks
// ==========================================

export function useWarmupOverview() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.reputationWarmup(orgId),
    queryFn: async () => {
      const result = await get<{ data: WarmupStatsWithDetails[] }>(
        ENDPOINTS.REPUTATION.WARMUP.LIST(orgId!),
      )
      return result.data
    },
    enabled: !!orgId,
  })
}

export function useWarmupStats(inboxId: string | undefined) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.reputationWarmupInbox(orgId, inboxId),
    queryFn: async () => {
      const result = await get<{ data: WarmupStatsWithDetails }>(
        ENDPOINTS.REPUTATION.WARMUP.GET(orgId!, inboxId!),
      )
      return result.data
    },
    enabled: !!orgId && !!inboxId,
  })
}

export function useWarmupHistory(
  inboxId: string | undefined,
  days: number = 30,
) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.reputationWarmupHistory(orgId, inboxId),
    queryFn: async () => {
      const result = await get<{ data: WarmupHistoryPoint[] }>(
        `${ENDPOINTS.REPUTATION.WARMUP.HISTORY(orgId!, inboxId!)}?days=${days}`,
      )
      return result.data
    },
    enabled: !!orgId && !!inboxId,
  })
}

// ==========================================
// Deliverability Hooks
// ==========================================

export function useDeliverability(days: number = 30) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.reputationDeliverability(orgId),
    queryFn: async () => {
      const result = await get<{ data: ProviderDeliverabilityStats[] }>(
        `${ENDPOINTS.REPUTATION.DELIVERABILITY.LIST(orgId!)}?days=${days}`,
      )
      return result.data
    },
    enabled: !!orgId,
  })
}

export function useProviderDeliverability(
  provider: string | undefined,
  days: number = 30,
) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.reputationDeliverabilityProvider(orgId, provider),
    queryFn: async () => {
      const result = await get<{ data: unknown[] }>(
        `${ENDPOINTS.REPUTATION.DELIVERABILITY.PROVIDER(orgId!, provider!)}?days=${days}`,
      )
      return result.data
    },
    enabled: !!orgId && !!provider,
  })
}

// ==========================================
// Alerts Hooks
// ==========================================

export function useReputationAlerts(filters?: {
  severity?: string
  acknowledged?: boolean
}) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.reputationAlerts(orgId),
    queryFn: async () => {
      let url = ENDPOINTS.REPUTATION.ALERTS.LIST(orgId!)
      const params = new URLSearchParams()
      if (filters?.severity) params.append('severity', filters.severity)
      if (filters?.acknowledged !== undefined)
        params.append('acknowledged', String(filters.acknowledged))
      if (params.toString()) url += `?${params.toString()}`

      const result = await get<{ data: ReputationAlertResponse[] }>(url)
      return result.data
    },
    enabled: !!orgId,
  })
}

export function useAcknowledgeAlert() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (alertId: string) => {
      const result = await post<{ data: ReputationAlertResponse }>(
        ENDPOINTS.REPUTATION.ALERTS.ACKNOWLEDGE(orgId!, alertId),
      )
      return result.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.reputationAlerts(orgId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.reputationOverview(orgId),
      })
    },
  })
}

export function useDismissAlert() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (alertId: string) => {
      await del<{ success: boolean }>(
        ENDPOINTS.REPUTATION.ALERTS.DISMISS(orgId!, alertId),
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.reputationAlerts(orgId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.reputationOverview(orgId),
      })
    },
  })
}

// ==========================================
// Infrastructure RBL Monitor Hooks
// ==========================================

const invalidateRblQueries = (
  queryClient: ReturnType<typeof useQueryClient>,
  orgId: string | undefined,
) => {
  queryClient.invalidateQueries({ queryKey: QUERY_KEYS.rblStatus(orgId) })
  queryClient.invalidateQueries({ queryKey: QUERY_KEYS.rblTargetStatus(orgId) })
  queryClient.invalidateQueries({ queryKey: QUERY_KEYS.rblEvents(orgId) })
  queryClient.invalidateQueries({ queryKey: QUERY_KEYS.rblTargets(orgId) })
}

export function useRblStatus() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.rblStatus(orgId),
    queryFn: async () => {
      const result = await get<{ data: RblMonitorStatus }>(
        ENDPOINTS.REPUTATION.INFRA.STATUS(orgId!),
      )
      return result.data
    },
    enabled: !!orgId,
    refetchOnWindowFocus: false,
  })
}

export function useRblTargetStatus(target: string | undefined) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.rblTargetStatus(orgId, target),
    queryFn: async () => {
      const result = await get<{ data: RblTargetStatus }>(
        ENDPOINTS.REPUTATION.INFRA.TARGET_STATUS(orgId!, target!),
      )
      return result.data
    },
    enabled: !!orgId && !!target,
    refetchOnWindowFocus: false,
  })
}

export function useRblEvents(filters?: {
  limit?: number
  event_type?: 'listed' | 'delisted'
}) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.rblEvents(orgId, filters),
    queryFn: async () => {
      const params = new URLSearchParams()
      if (filters?.limit) params.set('limit', String(filters.limit))
      if (filters?.event_type) params.set('event_type', filters.event_type)
      const query = params.toString()
      const result = await get<{ data: RblEvent[] }>(
        `${ENDPOINTS.REPUTATION.INFRA.EVENTS(orgId!)}${query ? `?${query}` : ''}`,
      )
      return result.data
    },
    enabled: !!orgId,
    refetchInterval: 60000,
  })
}

export function useRblTargets() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.rblTargets(orgId),
    queryFn: async () => {
      const result = await get<{ data: RblTarget[] }>(
        ENDPOINTS.REPUTATION.INFRA.TARGETS(orgId!),
      )
      return result.data
    },
    enabled: !!orgId,
  })
}

export function useRunRblCheck() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (target?: string) => {
      const params = new URLSearchParams()
      if (target) params.set('target', target)
      const query = params.toString()
      const result = await post<{ data: RblCheckSummary }>(
        `${ENDPOINTS.REPUTATION.INFRA.CHECK(orgId!)}${query ? `?${query}` : ''}`,
      )
      return result.data
    },
    onSuccess: () => invalidateRblQueries(queryClient, orgId),
  })
}

export function useRunRblInfrastructureCheck() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (targetType: 'ip' | 'domain' | 'all' = 'all') => {
      const result = await post<{ data: RblCheckSummary }>(
        `${ENDPOINTS.REPUTATION.INFRA.CHECK_INFRASTRUCTURE(orgId!)}?target_type=${targetType}`,
      )
      return result.data
    },
    onSuccess: () => invalidateRblQueries(queryClient, orgId),
  })
}

export function useDiscoverRblTargets() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (domains: string[]) => {
      const result = await post<{ data: RblDiscoverResponse }>(
        ENDPOINTS.REPUTATION.INFRA.DISCOVER(orgId!),
        { domains },
      )
      return result.data
    },
    onSuccess: () => invalidateRblQueries(queryClient, orgId),
  })
}

export function useAddRblTarget() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (body: {
      value: string
      type: 'ip' | 'domain'
      label?: string
    }) => {
      const result = await post<{ data: RblTarget }>(
        ENDPOINTS.REPUTATION.INFRA.TARGETS(orgId!),
        body,
      )
      return result.data
    },
    onSuccess: () => invalidateRblQueries(queryClient, orgId),
  })
}

export function useRemoveRblTarget() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (target: string) => {
      await del<{ success: boolean }>(
        `${ENDPOINTS.REPUTATION.INFRA.TARGETS(orgId!)}/${encodeURIComponent(target)}`,
      )
    },
    onSuccess: () => invalidateRblQueries(queryClient, orgId),
  })
}

export function useRblDelistUrl(
  target: string | undefined,
  rbl: string | undefined,
) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: ['reputation', 'rbl', 'delist', orgId, target, rbl] as const,
    queryFn: async () => {
      const result = await get<{ data: { url: string | null } }>(
        ENDPOINTS.REPUTATION.INFRA.DELIST(orgId!, target!, rbl!),
      )
      return result.data
    },
    enabled: !!orgId && !!target && !!rbl,
  })
}

// ==========================================
// Client Domain Audit
// ==========================================

/**
 * One-off audit of pasted domains. A mutation rather than a query: it is run on
 * demand, can take a minute, and nothing about it is cached server-side.
 */
export function useDomainAudit() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (input: {
      domains: string[]
      preparedFor?: string | null
      preparedBy?: string | null
    }) => {
      // The active organization loads after the page renders; without this the
      // request goes to /reputation/undefined/... and fails server-side.
      if (!orgId) throw new Error('Your organization is still loading. Try again in a moment.')
      const result = await post<{ data: DomainAuditReport }>(
        ENDPOINTS.REPUTATION.DOMAIN_AUDIT(orgId),
        input,
      )
      return result.data
    },
  })
}

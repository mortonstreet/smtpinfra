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

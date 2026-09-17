'use client'

import { useQuery } from '@tanstack/react-query'
import { get } from '@/lib/api'
import { QUERY_KEYS, ENDPOINTS } from '@/lib/config'

export type AlertSeverity = 'critical' | 'warning' | 'info'

export interface InfrastructureAlert {
  id: string
  severity: AlertSeverity
  title: string
  detail: string
  metric: string
  href?: string
  signature: string
}

export interface InfrastructureAlertReport {
  checkedAt: string
  windowHours: number
  alerts: InfrastructureAlert[]
  worst: AlertSeverity | null
  reconciliation: {
    sends: number
    bounces: number
    bounceRatePct: number
    invisibleToSequencer: number
  }
}

/**
 * Powers the warning shown on login. Runs on every dashboard mount, so it is
 * cached for a few minutes rather than refetched on focus.
 */
export function useInfrastructureAlerts(organizationId: string) {
  return useQuery<{ data: InfrastructureAlertReport }>({
    queryKey: QUERY_KEYS.infrastructureAlerts(organizationId),
    queryFn: () =>
      get<{ data: InfrastructureAlertReport }>(
        ENDPOINTS.REPUTATION.INFRASTRUCTURE_ALERTS(organizationId),
      ),
    enabled: !!organizationId,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  })
}

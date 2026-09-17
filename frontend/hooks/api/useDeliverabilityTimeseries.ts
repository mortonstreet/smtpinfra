'use client'

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { get } from '@/lib/api'
import { QUERY_KEYS, ENDPOINTS } from '@/lib/config'

export interface DeliverabilityPoint {
  date: string
  sends: number
  google: number
  microsoft: number
  other: number
  googleRatePct: number
  microsoftRatePct: number
  otherRatePct: number
  totalRatePct: number
  /** False while rejections for this day are still arriving. */
  settled: boolean
}

export interface DeliverabilityTimeseries {
  denominator: 'all_sends'
  days: number
  points: DeliverabilityPoint[]
}

export function useDeliverabilityTimeseries(
  organizationId: string,
  days = 45,
) {
  return useQuery<{ data: DeliverabilityTimeseries }>({
    queryKey: QUERY_KEYS.deliverabilityTimeseries(organizationId, days),
    queryFn: () =>
      get<{ data: DeliverabilityTimeseries }>(
        ENDPOINTS.REPUTATION.DELIVERABILITY_TIMESERIES(organizationId, days),
      ),
    enabled: !!organizationId,
    // Changing the range must not blank the chart out.
    placeholderData: keepPreviousData,
    staleTime: 10 * 60 * 1000,
  })
}

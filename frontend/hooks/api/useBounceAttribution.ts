'use client'

import { useQuery } from '@tanstack/react-query'
import { get } from '@/lib/api'
import { QUERY_KEYS, ENDPOINTS } from '@/lib/config'

export type BounceLayer = 'ip' | 'domain' | 'mailbox' | 'list' | 'unclear'

export interface CulpritRow {
  id: string
  label: string
  parent: string | null
  sends: number
  bounces: number
  ratePct: number
  peerRatePct: number
  excessVsPeers: number
}

export interface SampleMessage {
  id: string
  receivedAt: string
  inboxEmail: string
  recipient: string | null
  receiver: string | null
  reason: string | null
  code: string | null
  diagnostic: string | null
}

export interface BounceAttribution {
  windowHours: number
  receiver: string | null
  totals: { sends: number; bounces: number; ratePct: number }
  verdict: {
    layer: BounceLayer
    confidence: 'high' | 'medium' | 'low'
    summary: string
  }
  ips: CulpritRow[]
  domains: CulpritRow[]
  mailboxes: CulpritRow[]
  samples: SampleMessage[]
}

/** Only fetched when a provider tile is opened, since it is a heavier query. */
export function useBounceAttribution(
  organizationId: string,
  receiver: string | null,
  enabled: boolean,
  hours = 168,
) {
  return useQuery<{ data: BounceAttribution }>({
    queryKey: QUERY_KEYS.bounceAttribution(organizationId, receiver, hours),
    queryFn: () =>
      get<{ data: BounceAttribution }>(
        ENDPOINTS.REPUTATION.BOUNCE_ATTRIBUTION(
          organizationId,
          receiver ?? undefined,
          hours,
        ),
      ),
    enabled: enabled && !!organizationId,
    staleTime: 5 * 60 * 1000,
  })
}

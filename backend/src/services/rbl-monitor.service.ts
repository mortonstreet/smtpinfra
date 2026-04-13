import { config } from '@/config'
import {
  RblCheckSummary,
  RblDiscoverResponse,
  RblEvent,
  RblMonitorStatus,
  RblTarget,
  RblTargetStatus,
} from '@shared/types/src'

type RequestOptions = {
  method?: 'GET' | 'POST' | 'DELETE'
  search?: Record<string, string | number | undefined>
  body?: unknown
  timeoutMs?: number
}

const buildUrl = (
  path: string,
  search?: Record<string, string | number | undefined>,
) => {
  const url = new URL(path, config.rblMonitor.url)

  for (const [key, value] of Object.entries(search ?? {})) {
    if (value !== undefined) {
      url.searchParams.set(key, String(value))
    }
  }

  return url
}

const monitorRequest = async <T>(
  path: string,
  { method = 'GET', search, body, timeoutMs = 5000 }: RequestOptions = {},
): Promise<T> => {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(buildUrl(path, search), {
      method,
      signal: controller.signal,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })

    const payload = await response.json().catch(() => null)

    if (!response.ok) {
      const message =
        payload?.detail ||
        payload?.error ||
        payload?.message ||
        `RBL monitor request failed with ${response.status}`
      throw new Error(message)
    }

    return payload as T
  } finally {
    clearTimeout(timeout)
  }
}

export const getStatus = async (
  organizationId: string,
): Promise<RblMonitorStatus> => {
  return monitorRequest<RblMonitorStatus>('/status', {
    search: { organization_id: organizationId },
  })
}

export const getTargetStatus = async (
  target: string,
): Promise<RblTargetStatus> => {
  return monitorRequest<RblTargetStatus>(
    `/status/${encodeURIComponent(target)}`,
  )
}

export const getEvents = async (
  organizationId: string,
  filters: { limit?: number; event_type?: 'listed' | 'delisted' },
): Promise<RblEvent[]> => {
  const result = await monitorRequest<{ data: RblEvent[] }>('/events', {
    search: {
      organization_id: organizationId,
      limit: filters.limit,
      event_type: filters.event_type,
    },
  })
  return result.data
}

export const getTargets = async (
  organizationId: string,
): Promise<RblTarget[]> => {
  const result = await monitorRequest<{ data: RblTarget[] }>('/targets', {
    search: { organization_id: organizationId },
  })
  return result.data
}

export const addTarget = async (
  organizationId: string,
  body: {
    value: string
    type: 'ip' | 'domain'
    label?: string | null
    client_id?: string | null
    metadata?: Record<string, unknown>
  },
): Promise<RblTarget> => {
  const result = await monitorRequest<{ data: RblTarget }>('/targets', {
    method: 'POST',
    body: {
      ...body,
      organization_id: organizationId,
      metadata: body.metadata ?? {},
    },
    timeoutMs: 10000,
  })
  return result.data
}

export const removeTarget = async (target: string): Promise<void> => {
  await monitorRequest(`/targets/${encodeURIComponent(target)}`, {
    method: 'DELETE',
    timeoutMs: 10000,
  })
}

export const discover = async (
  organizationId: string,
  body: { domains: string[]; client_id?: string | null },
): Promise<RblDiscoverResponse> => {
  return monitorRequest<RblDiscoverResponse>('/discover', {
    method: 'POST',
    body: {
      ...body,
      organization_id: organizationId,
    },
    timeoutMs: 60000,
  })
}

export const runCheck = async (
  organizationId: string,
  target?: string,
): Promise<RblCheckSummary> => {
  return monitorRequest<RblCheckSummary>('/check', {
    method: 'POST',
    search: { organization_id: organizationId, target },
    timeoutMs: 120000,
  })
}

export const checkInfrastructure = async (
  organizationId: string,
  targetType: 'ip' | 'domain' | 'all' = 'all',
): Promise<RblCheckSummary> => {
  return monitorRequest<RblCheckSummary>('/check/infrastructure', {
    method: 'POST',
    search: { organization_id: organizationId, target_type: targetType },
    timeoutMs: 120000,
  })
}

export const getDelistUrl = async (
  target: string,
  rbl: string,
): Promise<{ url: string | null }> => {
  return monitorRequest<{ url: string | null }>(
    `/delist/${encodeURIComponent(target)}/${encodeURIComponent(rbl)}`,
  )
}

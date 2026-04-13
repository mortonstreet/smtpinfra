import { config } from '@/config'
import { db } from '@/lib/db'
import logger from '@/lib/logger'
import { isIP } from 'net'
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

type OrganizationIpTarget = {
  value: string
  label: string
  serverId: string
  source: 'ip_address' | 'server'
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
  const startedAt = Date.now()
  const requestUrl = buildUrl(path, search)
  const logContext = {
    method,
    path,
    organizationId: search?.organization_id,
    targetType: search?.target_type,
  }

  try {
    logger.debug(logContext, 'Calling RBL monitor')

    const response = await fetch(requestUrl, {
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

    logger.info(
      {
        ...logContext,
        statusCode: response.status,
        durationMs: Date.now() - startedAt,
      },
      'RBL monitor call completed',
    )

    return payload as T
  } catch (error) {
    logger.error(
      {
        ...logContext,
        err: error,
        durationMs: Date.now() - startedAt,
      },
      'RBL monitor call failed',
    )
    throw error
  } finally {
    clearTimeout(timeout)
  }
}

const normalizeIp = (value: string | null | undefined) => value?.trim() ?? ''

const getOrganizationIpTargets = async (
  organizationId: string,
): Promise<OrganizationIpTarget[]> => {
  const [ipRows, serverRows] = await Promise.all([
    db
      .selectFrom('ip_address')
      .innerJoin('server', 'server.id', 'ip_address.serverId')
      .where('ip_address.organizationId', '=', organizationId)
      .select([
        'ip_address.address',
        'ip_address.serverId',
        'ip_address.type',
        'server.name as serverName',
        'server.hostname as serverHostname',
      ])
      .execute(),
    db
      .selectFrom('server')
      .where('organizationId', '=', organizationId)
      .select(['id', 'name', 'hostname', 'ipAddress'])
      .execute(),
  ])

  const targets = new Map<string, OrganizationIpTarget>()

  for (const row of ipRows) {
    const value = normalizeIp(row.address)
    if (isIP(value) !== 4) continue

    targets.set(value, {
      value,
      label: `${row.serverName || row.serverHostname || 'Server'} (${row.type || 'IP'})`,
      serverId: row.serverId,
      source: 'ip_address',
    })
  }

  for (const row of serverRows) {
    const value = normalizeIp(row.ipAddress)
    if (isIP(value) !== 4 || targets.has(value)) continue

    targets.set(value, {
      value,
      label: `${row.name || row.hostname || 'Server'} (primary IP)`,
      serverId: row.id,
      source: 'server',
    })
  }

  return [...targets.values()]
}

export const syncOrganizationIpTargets = async (
  organizationId: string,
): Promise<number> => {
  const serverIps = await getOrganizationIpTargets(organizationId)
  if (serverIps.length === 0) return 0

  const current = await monitorRequest<{ data: RblTarget[] }>('/targets', {
    search: { organization_id: organizationId },
    timeoutMs: 10000,
  })
  const existingTargets = new Set(current.data.map((target) => target.value))
  const missingTargets = serverIps.filter(
    (target) => !existingTargets.has(target.value),
  )

  await Promise.all(
    missingTargets.map((target) =>
      monitorRequest<{ data: RblTarget }>('/targets', {
        method: 'POST',
        body: {
          value: target.value,
          type: 'ip',
          label: target.label,
          organization_id: organizationId,
          metadata: {
            auto_discovered: true,
            source: target.source,
            server_id: target.serverId,
          },
        },
        timeoutMs: 10000,
      }),
    ),
  )

  if (missingTargets.length > 0) {
    logger.info(
      {
        organizationId,
        insertedTargets: missingTargets.length,
        discoveredTargets: serverIps.length,
      },
      'Synced server IPs into RBL monitor targets',
    )
  }

  return missingTargets.length
}

export const getStatus = async (
  organizationId: string,
): Promise<RblMonitorStatus> => {
  await syncOrganizationIpTargets(organizationId)
  return monitorRequest<RblMonitorStatus>('/status', {
    search: { organization_id: organizationId },
  })
}

export const getTargetStatus = async (
  organizationId: string,
  target: string,
): Promise<RblTargetStatus> => {
  return monitorRequest<RblTargetStatus>(
    `/status/${encodeURIComponent(target)}`,
    {
      search: { organization_id: organizationId },
    },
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
  await syncOrganizationIpTargets(organizationId)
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

export const removeTarget = async (
  organizationId: string,
  target: string,
): Promise<void> => {
  await monitorRequest(`/targets/${encodeURIComponent(target)}`, {
    method: 'DELETE',
    search: { organization_id: organizationId },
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
  await syncOrganizationIpTargets(organizationId)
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
  await syncOrganizationIpTargets(organizationId)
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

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
  RblTargetSummary,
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

const RBL_CHECK_CACHE_MS = 24 * 60 * 60 * 1000

const formatMonitorFetchError = (
  error: unknown,
  requestUrl: URL,
  timeoutMs: number,
) => {
  if (!(error instanceof Error)) {
    return new Error(`RBL monitor request failed: ${String(error)}`)
  }

  if (error.name === 'AbortError') {
    return new Error(
      `RBL monitor request timed out after ${timeoutMs}ms (${requestUrl.origin}${requestUrl.pathname})`,
    )
  }

  const cause = (error as Error & { cause?: unknown }).cause
  const causeDetails: string[] = []

  if (cause && typeof cause === 'object') {
    const record = cause as Record<string, unknown>

    for (const key of ['code', 'syscall', 'hostname', 'address', 'port']) {
      const value = record[key]

      if (
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean'
      ) {
        causeDetails.push(`${key}=${value}`)
      }
    }
  }

  if (error.message === 'fetch failed' || causeDetails.length > 0) {
    return new Error(
      `RBL monitor fetch failed for ${requestUrl.origin}${requestUrl.pathname}${
        causeDetails.length > 0 ? ` (${causeDetails.join(', ')})` : ''
      }`,
    )
  }

  return error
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
    monitorOrigin: requestUrl.origin,
    monitorHost: requestUrl.host,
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
    const monitorError = formatMonitorFetchError(error, requestUrl, timeoutMs)

    logger.error(
      {
        ...logContext,
        err: monitorError,
        originalErr: error,
        durationMs: Date.now() - startedAt,
      },
      'RBL monitor call failed',
    )
    throw monitorError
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
      .where('ip_address.status', 'in', ['active', 'blacklisted'])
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

  if (targets.size > 0) return [...targets.values()]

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
  targets?: OrganizationIpTarget[],
): Promise<OrganizationIpTarget[]> => {
  const serverIps = targets ?? (await getOrganizationIpTargets(organizationId))
  if (serverIps.length === 0) return []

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

  return serverIps
}

const isStaleTarget = (lastChecked: string | null | undefined) => {
  if (!lastChecked) return true

  const checkedAt = new Date(lastChecked).getTime()
  if (Number.isNaN(checkedAt)) return true

  return Date.now() - checkedAt >= RBL_CHECK_CACHE_MS
}

const isAllErrorTarget = (
  status: RblMonitorStatus,
  target: RblTargetSummary,
) => {
  const sourceCount =
    target.type === 'ip'
      ? (status.summary.ip_rbls_total ?? status.summary.rbls_total)
      : (status.summary.domain_rbls_total ?? status.summary.rbls_total)

  return sourceCount > 0 && target.error_count >= sourceCount
}

const getLatestCheckedAt = (
  targets: Array<{ last_checked?: string | null }>,
) => {
  let latest: string | null = null
  let latestTime = 0

  for (const target of targets) {
    if (!target.last_checked) continue

    const checkedAt = new Date(target.last_checked).getTime()
    if (!Number.isNaN(checkedAt) && checkedAt > latestTime) {
      latest = target.last_checked
      latestTime = checkedAt
    }
  }

  return latest
}

const buildPendingStatus = (
  targets: OrganizationIpTarget[],
  monitorError: string,
): RblMonitorStatus => ({
  summary: {
    ips_clean: 0,
    ips_total: targets.length,
    ips_listed: 0,
    domains_clean: 0,
    domains_total: 0,
    domains_listed: 0,
    active_listings: 0,
    last_checked: null,
    abusix_enabled: false,
    rbls_total: 0,
    ip_rbls_total: 0,
    domain_rbls_total: 0,
  },
  listings: [],
  targets: targets.map((target) => ({
    value: target.value,
    type: 'ip',
    label: target.label,
    listed_on: [],
    listed_count: 0,
    error_count: 0,
    clean: false,
    last_checked: null,
  })),
  monitor_error: monitorError,
})

const filterStatusToServerIps = (
  status: RblMonitorStatus,
  serverIps: OrganizationIpTarget[],
): RblMonitorStatus => {
  const serverIpValues = new Set(serverIps.map((target) => target.value))
  const targets = status.targets.filter(
    (target) => target.type === 'ip' && serverIpValues.has(target.value),
  )
  const listings = status.listings.filter(
    (listing) => listing.type === 'ip' && serverIpValues.has(listing.target),
  )

  return {
    ...status,
    listings,
    targets,
    summary: {
      ...status.summary,
      ips_clean: targets.filter(
        (target) => target.last_checked && target.listed_count === 0,
      ).length,
      ips_total: targets.length,
      ips_listed: targets.filter((target) => target.listed_count > 0).length,
      domains_clean: 0,
      domains_total: 0,
      domains_listed: 0,
      active_listings: listings.length,
      last_checked: getLatestCheckedAt(targets),
    },
  }
}

const runMonitorTargetCheck = async (
  organizationId: string,
  target?: string,
): Promise<RblCheckSummary> => {
  return monitorRequest<RblCheckSummary>('/check', {
    method: 'POST',
    search: { organization_id: organizationId, target },
    timeoutMs: 120000,
  })
}

const refreshStaleServerIpTargets = async (
  organizationId: string,
  status: RblMonitorStatus,
  serverIps: OrganizationIpTarget[],
) => {
  const serverIpValues = new Set(serverIps.map((target) => target.value))
  const staleTargets = status.targets.filter(
    (target) =>
      target.type === 'ip' &&
      serverIpValues.has(target.value) &&
      (isStaleTarget(target.last_checked) || isAllErrorTarget(status, target)),
  )

  if (staleTargets.length === 0) return

  logger.info(
    {
      organizationId,
      staleTargets: staleTargets.map((target) => target.value),
      cacheHours: RBL_CHECK_CACHE_MS / 60 / 60 / 1000,
    },
    'Refreshing stale RBL server IP checks',
  )

  const results = await Promise.allSettled(
    staleTargets.map((target) =>
      runMonitorTargetCheck(organizationId, target.value),
    ),
  )
  const failures = results.filter((result) => result.status === 'rejected')

  if (failures.length > 0) {
    logger.warn(
      {
        organizationId,
        failedTargets: failures.length,
        targetCount: staleTargets.length,
      },
      'Some stale RBL server IP checks failed',
    )
  }
}

export const getStatus = async (
  organizationId: string,
): Promise<RblMonitorStatus> => {
  const serverIps = await getOrganizationIpTargets(organizationId)

  try {
    await syncOrganizationIpTargets(organizationId, serverIps)
    let status = await monitorRequest<RblMonitorStatus>('/status', {
      search: { organization_id: organizationId },
    })

    await refreshStaleServerIpTargets(organizationId, status, serverIps)
    status = await monitorRequest<RblMonitorStatus>('/status', {
      search: { organization_id: organizationId },
    })

    return filterStatusToServerIps(status, serverIps)
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'RBL monitor is unavailable'
    logger.warn(
      { organizationId, err: error },
      'Returning pending server IP reputation status',
    )
    return buildPendingStatus(serverIps, message)
  }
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
  return runMonitorTargetCheck(organizationId, target)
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

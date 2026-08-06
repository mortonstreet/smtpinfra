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
  type: 'ip'
  source: 'ip_address' | 'server'
}

type OrganizationDomainTarget = {
  value: string
  label: string
  serverId: string
  domainId: string
  clientId?: string | null
  type: 'domain'
  source: 'domain'
}

type OrganizationRblTarget = OrganizationIpTarget | OrganizationDomainTarget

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

const normalizeDomain = (value: string | null | undefined) =>
  value?.trim().toLowerCase().replace(/\.$/, '') ?? ''

const targetKey = (target: { type: 'ip' | 'domain'; value: string }) =>
  `${target.type}:${target.value}`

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
      type: 'ip',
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
      type: 'ip',
      source: 'server',
    })
  }

  return [...targets.values()]
}

const getOrganizationDomainTargets = async (
  organizationId: string,
): Promise<OrganizationDomainTarget[]> => {
  const rows = await db
    .selectFrom('domain')
    .innerJoin('server', 'server.id', 'domain.serverId')
    .leftJoin('client', 'client.id', 'domain.clientId')
    .where('domain.organizationId', '=', organizationId)
    .select([
      'domain.id as domainId',
      'domain.name as domainName',
      'domain.serverId',
      'domain.clientId',
      'server.name as serverName',
      'server.hostname as serverHostname',
      'client.name as clientName',
    ])
    .execute()

  const targets = new Map<string, OrganizationDomainTarget>()

  for (const row of rows) {
    const value = normalizeDomain(row.domainName)
    if (!value || targets.has(value)) continue

    const owner = row.clientName
      ? `${row.clientName} / ${row.serverName || row.serverHostname || 'Server'}`
      : row.serverName || row.serverHostname || 'Server'

    targets.set(value, {
      value,
      label: `${value} (${owner})`,
      serverId: row.serverId,
      domainId: row.domainId,
      clientId: row.clientId,
      type: 'domain',
      source: 'domain',
    })
  }

  return [...targets.values()]
}

const getOrganizationRblTargets = async (
  organizationId: string,
): Promise<OrganizationRblTarget[]> => {
  const [serverIps, domains] = await Promise.all([
    getOrganizationIpTargets(organizationId),
    getOrganizationDomainTargets(organizationId),
  ])

  return [...serverIps, ...domains]
}

const isAutoDiscoveredSource = (
  target: RblTarget,
  sources: Set<OrganizationRblTarget['source']>,
) => {
  const metadata = target.metadata ?? {}
  return (
    metadata.auto_discovered === true &&
    typeof metadata.source === 'string' &&
    sources.has(metadata.source as OrganizationRblTarget['source'])
  )
}

const syncOrganizationMonitorTargets = async (
  organizationId: string,
  targets: OrganizationRblTarget[],
  autoSources: Set<OrganizationRblTarget['source']>,
) => {
  const current = await monitorRequest<{ data: RblTarget[] }>('/targets', {
    search: { organization_id: organizationId },
    timeoutMs: 10000,
  })

  const existingActiveTargets = new Set(
    current.data
      .filter((target) => target.active)
      .map((target) => targetKey({ type: target.type, value: target.value })),
  )
  const desiredTargets = new Set(targets.map(targetKey))
  const missingTargets = targets.filter(
    (target) => !existingActiveTargets.has(targetKey(target)),
  )
  const staleTargets = current.data.filter(
    (target) =>
      target.active &&
      target.organization_id === organizationId &&
      isAutoDiscoveredSource(target, autoSources) &&
      !desiredTargets.has(
        targetKey({ type: target.type, value: target.value }),
      ),
  )

  await Promise.all([
    ...missingTargets.map((target) =>
      monitorRequest<{ data: RblTarget }>('/targets', {
        method: 'POST',
        body: {
          value: target.value,
          type: target.type,
          label: target.label,
          organization_id: organizationId,
          client_id: target.type === 'domain' ? target.clientId : undefined,
          metadata: {
            auto_discovered: true,
            source: target.source,
            server_id: target.serverId,
            ...(target.type === 'domain' && {
              domain_id: target.domainId,
            }),
          },
        },
        timeoutMs: 10000,
      }),
    ),
    ...staleTargets.map((target) =>
      monitorRequest(`/targets/${encodeURIComponent(target.value)}`, {
        method: 'DELETE',
        search: { organization_id: organizationId },
        timeoutMs: 10000,
      }),
    ),
  ])

  if (missingTargets.length > 0 || staleTargets.length > 0) {
    logger.info(
      {
        organizationId,
        insertedTargets: missingTargets.length,
        deactivatedTargets: staleTargets.length,
        discoveredTargets: targets.length,
      },
      'Synced organization RBL monitor targets',
    )
  }
}

export const syncOrganizationIpTargets = async (
  organizationId: string,
  targets?: OrganizationIpTarget[],
): Promise<OrganizationIpTarget[]> => {
  const serverIps = targets ?? (await getOrganizationIpTargets(organizationId))
  if (serverIps.length === 0) return []

  await syncOrganizationMonitorTargets(
    organizationId,
    serverIps,
    new Set(['ip_address', 'server']),
  )

  return serverIps
}

export const syncOrganizationDomainTargets = async (
  organizationId: string,
  targets?: OrganizationDomainTarget[],
): Promise<OrganizationDomainTarget[]> => {
  const domains =
    targets ?? (await getOrganizationDomainTargets(organizationId))
  if (domains.length === 0) return []

  await syncOrganizationMonitorTargets(
    organizationId,
    domains,
    new Set(['domain']),
  )

  return domains
}

export const syncOrganizationRblTargets = async (
  organizationId: string,
  targets?: OrganizationRblTarget[],
): Promise<OrganizationRblTarget[]> => {
  const organizationTargets =
    targets ?? (await getOrganizationRblTargets(organizationId))

  if (organizationTargets.length === 0) return []

  await syncOrganizationMonitorTargets(
    organizationId,
    organizationTargets,
    new Set(['ip_address', 'server', 'domain']),
  )

  return organizationTargets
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
  targets: OrganizationRblTarget[],
  monitorError: string,
): RblMonitorStatus => ({
  summary: {
    ips_clean: 0,
    ips_total: targets.filter((target) => target.type === 'ip').length,
    ips_listed: 0,
    domains_clean: 0,
    domains_total: targets.filter((target) => target.type === 'domain').length,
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
    type: target.type,
    label: target.label,
    listed_on: [],
    listed_count: 0,
    error_count: 0,
    clean: false,
    last_checked: null,
  })),
  monitor_error: monitorError,
})

const filterStatusToOrganizationTargets = (
  status: RblMonitorStatus,
  organizationTargets: OrganizationRblTarget[],
): RblMonitorStatus => {
  const organizationTargetKeys = new Set(organizationTargets.map(targetKey))
  const targets = status.targets.filter((target) =>
    organizationTargetKeys.has(targetKey(target)),
  )
  const listings = status.listings.filter((listing) =>
    organizationTargetKeys.has(
      targetKey({ type: listing.type, value: listing.target }),
    ),
  )

  return {
    ...status,
    listings,
    targets,
    summary: {
      ...status.summary,
      ips_clean: targets.filter(
        (target) =>
          target.type === 'ip' &&
          target.last_checked &&
          target.listed_count === 0,
      ).length,
      ips_total: targets.filter((target) => target.type === 'ip').length,
      ips_listed: targets.filter(
        (target) => target.type === 'ip' && target.listed_count > 0,
      ).length,
      domains_clean: targets.filter(
        (target) =>
          target.type === 'domain' &&
          target.last_checked &&
          target.listed_count === 0,
      ).length,
      domains_total: targets.filter((target) => target.type === 'domain')
        .length,
      domains_listed: targets.filter(
        (target) => target.type === 'domain' && target.listed_count > 0,
      ).length,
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

const postSlackMessage = async (text: string) => {
  const webhookUrl = config.reputation.slackWebhookUrl

  if (!webhookUrl) {
    logger.warn(
      'Skipping reputation Slack digest; webhook URL is not configured',
    )
    return false
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 10000)

  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    })

    if (!response.ok) {
      throw new Error(`Slack webhook returned HTTP ${response.status}`)
    }

    return true
  } catch (error) {
    logger.warn({ err: error }, 'Failed to post reputation Slack digest')
    return false
  } finally {
    clearTimeout(timeout)
  }
}

const getOrganizationRowsForDigest = async (organizationId?: string) => {
  let query = db.selectFrom('organization').select(['id', 'name', 'slug'])

  if (organizationId) {
    query = query.where('id', '=', organizationId)
  }

  return query.execute()
}

const getOrganizationDigestInventory = async (organizationId: string) => {
  const [servers, domains, inboxes] = await Promise.all([
    db
      .selectFrom('server')
      .where('organizationId', '=', organizationId)
      .select(['id', 'name', 'hostname', 'ipAddress'])
      .orderBy('name')
      .execute(),
    db
      .selectFrom('domain')
      .where('organizationId', '=', organizationId)
      .select(['id', 'name', 'serverId'])
      .execute(),
    db
      .selectFrom('inbox')
      .where('organizationId', '=', organizationId)
      .where('status', '=', 'active')
      .select(['id', 'serverId', 'domainId'])
      .execute(),
  ])

  return { servers, domains, inboxes }
}

const groupIdsBy = <T extends { id: string }>(
  items: T[],
  keyFn: (item: T) => string,
) => {
  const grouped = new Map<string, Set<string>>()

  for (const item of items) {
    const key = keyFn(item)
    const set = grouped.get(key) ?? new Set<string>()
    set.add(item.id)
    grouped.set(key, set)
  }

  return grouped
}

const formatListedTarget = (target: RblTargetSummary) => {
  const sources = target.listed_on.slice(0, 2).join(', ')
  const remainder =
    target.listed_on.length > 2 ? ` +${target.listed_on.length - 2}` : ''
  return `${target.value} on ${sources}${remainder}`
}

const buildOrganizationDigestMessage = (
  organization: { id: string; name: string; slug: string },
  status: RblMonitorStatus,
  checkSummary: RblCheckSummary,
  inventory: Awaited<ReturnType<typeof getOrganizationDigestInventory>>,
  organizationTargets: OrganizationRblTarget[],
) => {
  const statusByTarget = new Map(
    status.targets.map((target) => [targetKey(target), target]),
  )
  const inboxIdsByServer = groupIdsBy(
    inventory.inboxes,
    (inbox) => inbox.serverId,
  )
  const inboxIdsByDomain = groupIdsBy(
    inventory.inboxes,
    (inbox) => inbox.domainId,
  )
  const domainsByServer = new Map<string, typeof inventory.domains>()

  for (const domain of inventory.domains) {
    const serverDomains = domainsByServer.get(domain.serverId) ?? []
    serverDomains.push(domain)
    domainsByServer.set(domain.serverId, serverDomains)
  }

  const lines = [
    `*Daily reputation scan* - ${organization.name || organization.slug || organization.id}`,
    `Checked ${checkSummary.checked_targets} targets / ${checkSummary.checked_rbls} DNS lookups. Listings: ${status.summary.active_listings}. Errors: ${checkSummary.errors}.`,
    `Coverage: ${status.summary.ips_total} IPs, ${status.summary.domains_total} domains. Scan time: ${new Date().toISOString()}.`,
  ]

  if (inventory.servers.length === 0) {
    lines.push('No servers found in inventory.')
    return lines.join('\n')
  }

  for (const server of inventory.servers) {
    const serverInboxIds = inboxIdsByServer.get(server.id) ?? new Set<string>()
    const harmedInboxIds = new Set<string>()

    const ipTargets = organizationTargets
      .filter((target) => target.type === 'ip' && target.serverId === server.id)
      .map((target) => statusByTarget.get(targetKey(target)))
      .filter((target): target is RblTargetSummary => Boolean(target))

    const domainTargets = (domainsByServer.get(server.id) ?? [])
      .map((domain) =>
        statusByTarget.get(
          targetKey({ type: 'domain', value: normalizeDomain(domain.name) }),
        ),
      )
      .filter((target): target is RblTargetSummary => Boolean(target))

    const listedTargets = [...ipTargets, ...domainTargets].filter(
      (target) => target.listed_count > 0,
    )
    const erroredTargets = [...ipTargets, ...domainTargets].filter(
      (target) => target.listed_count === 0 && target.error_count > 0,
    )

    if (ipTargets.some((target) => target.listed_count > 0)) {
      for (const inboxId of serverInboxIds) {
        harmedInboxIds.add(inboxId)
      }
    }

    for (const domain of domainsByServer.get(server.id) ?? []) {
      const domainStatus = statusByTarget.get(
        targetKey({ type: 'domain', value: normalizeDomain(domain.name) }),
      )
      if (!domainStatus || domainStatus.listed_count === 0) continue

      for (const inboxId of inboxIdsByDomain.get(domain.id) ?? []) {
        harmedInboxIds.add(inboxId)
      }
    }

    const safeInboxCount = Math.max(
      0,
      serverInboxIds.size - harmedInboxIds.size,
    )
    const reputationStatus =
      listedTargets.length > 0
        ? 'LISTED'
        : erroredTargets.length > 0
          ? 'DEGRADED'
          : 'CLEAN'
    const icon =
      reputationStatus === 'LISTED'
        ? ':rotating_light:'
        : reputationStatus === 'DEGRADED'
          ? ':warning:'
          : ':white_check_mark:'
    const targetSummary =
      listedTargets.length > 0
        ? ` | ${listedTargets.slice(0, 3).map(formatListedTarget).join('; ')}${listedTargets.length > 3 ? ` +${listedTargets.length - 3} targets` : ''}`
        : erroredTargets.length > 0
          ? ` | ${erroredTargets.length} target(s) returned lookup errors`
          : ''

    lines.push(
      `${icon} ${server.name || server.hostname}: ${reputationStatus} - ${safeInboxCount} inboxes safe / ${harmedInboxIds.size} harmed${targetSummary}`,
    )
  }

  return lines.join('\n')
}

export const runDailyReputationDigest = async (organizationId?: string) => {
  const organizations = await getOrganizationRowsForDigest(organizationId)
  let organizationsScanned = 0
  let slackMessagesSent = 0
  let targetsChecked = 0
  let activeListings = 0

  for (const organization of organizations) {
    const organizationTargets = await getOrganizationRblTargets(organization.id)

    if (organizationTargets.length === 0) {
      logger.info(
        { organizationId: organization.id },
        'Skipping daily reputation digest for organization without targets',
      )
      continue
    }

    await syncOrganizationRblTargets(organization.id, organizationTargets)

    const checkSummary = await monitorRequest<RblCheckSummary>(
      '/check/infrastructure',
      {
        method: 'POST',
        search: { organization_id: organization.id, target_type: 'all' },
        timeoutMs: 120000,
      },
    )
    const rawStatus = await monitorRequest<RblMonitorStatus>('/status', {
      search: { organization_id: organization.id },
      timeoutMs: 10000,
    })
    const status = filterStatusToOrganizationTargets(
      rawStatus,
      organizationTargets,
    )
    const inventory = await getOrganizationDigestInventory(organization.id)
    const message = buildOrganizationDigestMessage(
      organization,
      status,
      checkSummary,
      inventory,
      organizationTargets,
    )

    if (await postSlackMessage(message)) {
      slackMessagesSent += 1
    }

    organizationsScanned += 1
    targetsChecked += checkSummary.checked_targets
    activeListings += status.summary.active_listings
  }

  const result = {
    organizationsScanned,
    slackMessagesSent,
    targetsChecked,
    activeListings,
  }

  logger.info(result, 'Daily RBL reputation digest completed')
  return result
}

const refreshStaleOrganizationTargets = async (
  organizationId: string,
  status: RblMonitorStatus,
  organizationTargets: OrganizationRblTarget[],
) => {
  const organizationTargetKeys = new Set(organizationTargets.map(targetKey))
  const staleTargets = status.targets.filter(
    (target) =>
      organizationTargetKeys.has(targetKey(target)) &&
      (isStaleTarget(target.last_checked) || isAllErrorTarget(status, target)),
  )

  if (staleTargets.length === 0) return

  logger.info(
    {
      organizationId,
      staleTargets: staleTargets.map((target) => target.value),
      cacheHours: RBL_CHECK_CACHE_MS / 60 / 60 / 1000,
    },
    'Refreshing stale RBL organization target checks',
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
      'Some stale RBL organization target checks failed',
    )
  }
}

export const getStatus = async (
  organizationId: string,
): Promise<RblMonitorStatus> => {
  const organizationTargets = await getOrganizationRblTargets(organizationId)

  try {
    await syncOrganizationRblTargets(organizationId, organizationTargets)
    let status = await monitorRequest<RblMonitorStatus>('/status', {
      search: { organization_id: organizationId },
    })

    await refreshStaleOrganizationTargets(
      organizationId,
      status,
      organizationTargets,
    )
    status = await monitorRequest<RblMonitorStatus>('/status', {
      search: { organization_id: organizationId },
    })

    return filterStatusToOrganizationTargets(status, organizationTargets)
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'RBL monitor is unavailable'
    logger.warn(
      { organizationId, err: error },
      'Returning pending organization reputation status',
    )
    return buildPendingStatus(organizationTargets, message)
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
  await syncOrganizationRblTargets(organizationId)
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
  await syncOrganizationRblTargets(organizationId)
  return runMonitorTargetCheck(organizationId, target)
}

export const checkInfrastructure = async (
  organizationId: string,
  targetType: 'ip' | 'domain' | 'all' = 'all',
): Promise<RblCheckSummary> => {
  await syncOrganizationRblTargets(organizationId)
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

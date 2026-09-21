import { db } from '@/lib/db'
import { withId, withIdAndTimestamps } from './utils'
import { sql, type SqlBool } from 'kysely'

// ==========================================
// IP Reputation Repository
// ==========================================

export const findIpReputationsByOrganization = async (
  organizationId: string,
) => {
  return await db
    .selectFrom('ip_address')
    .innerJoin('server', 'server.id', 'ip_address.serverId')
    .leftJoin('ip_reputation', (join) =>
      join.onRef('ip_reputation.ipAddressId', '=', 'ip_address.id').on(
        'ip_reputation.id',
        '=',
        sql`(
          SELECT ir.id FROM ip_reputation ir
          WHERE ir."ipAddressId" = ip_address.id
          ORDER BY ir."checkedAt" DESC
          LIMIT 1
        )`,
      ),
    )
    .where('ip_address.organizationId', '=', organizationId)
    .select([
      'ip_address.id as ipAddressId',
      'ip_address.address',
      'ip_address.status',
      'ip_address.reputationScore',
      'ip_address.serverId',
      'server.name as serverName',
      'ip_reputation.id as reputationId',
      'ip_reputation.score',
      'ip_reputation.blacklistStatus',
      'ip_reputation.metrics',
      'ip_reputation.checkedAt',
      'ip_reputation.createdAt',
    ])
    .execute()
}

export const findIpReputationById = async (
  organizationId: string,
  ipId: string,
) => {
  return await db
    .selectFrom('ip_address')
    .innerJoin('server', 'server.id', 'ip_address.serverId')
    .leftJoin('ip_reputation', (join) =>
      join.onRef('ip_reputation.ipAddressId', '=', 'ip_address.id').on(
        'ip_reputation.id',
        '=',
        sql`(
          SELECT ir.id FROM ip_reputation ir
          WHERE ir."ipAddressId" = ip_address.id
          ORDER BY ir."checkedAt" DESC
          LIMIT 1
        )`,
      ),
    )
    .where('ip_address.organizationId', '=', organizationId)
    .where('ip_address.id', '=', ipId)
    .select([
      'ip_address.id as ipAddressId',
      'ip_address.address',
      'ip_address.status',
      'ip_address.reputationScore',
      'ip_address.serverId',
      'server.name as serverName',
      'ip_reputation.id as reputationId',
      'ip_reputation.score',
      'ip_reputation.blacklistStatus',
      'ip_reputation.metrics',
      'ip_reputation.checkedAt',
      'ip_reputation.createdAt',
    ])
    .executeTakeFirst()
}

export const findIpReputationHistory = async (ipId: string, days: number) => {
  const startDate = new Date()
  startDate.setDate(startDate.getDate() - days)

  return await db
    .selectFrom('ip_reputation')
    .where('ipAddressId', '=', ipId)
    .where('checkedAt', '>=', startDate)
    .select(['id', 'score', 'blacklistStatus', 'checkedAt', 'createdAt'])
    .orderBy('checkedAt', 'asc')
    .execute()
}

export const createIpReputation = async (data: {
  ipAddressId: string
  score: number
  blacklistStatus: unknown
  metrics: unknown
  checkedAt: Date
}) => {
  return await db
    .insertInto('ip_reputation')
    .values(
      withId({
        ...data,
        blacklistStatus: JSON.stringify(data.blacklistStatus),
        metrics: JSON.stringify(data.metrics),
      }),
    )
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const createIpAddress = async (data: {
  organizationId: string
  serverId: string
  address: string
  type?: string
  status?: string
}) => {
  return await db
    .insertInto('ip_address')
    .values(
      withIdAndTimestamps(
        {
          organizationId: data.organizationId,
          serverId: data.serverId,
          address: data.address,
          type: data.type ?? 'primary',
          status: data.status ?? 'active',
        },
        true,
      ),
    )
    .onConflict((oc) => oc.columns(['organizationId', 'address']).doNothing())
    .returningAll()
    .executeTakeFirst()
}

export const findIpAddressById = async (
  organizationId: string,
  ipId: string,
) => {
  return await db
    .selectFrom('ip_address')
    .where('organizationId', '=', organizationId)
    .where('id', '=', ipId)
    .selectAll()
    .executeTakeFirst()
}

export const updateIpAddressStatus = async (
  ipId: string,
  status: string,
  reputationScore: number,
) => {
  return await db
    .updateTable('ip_address')
    .set({ status, reputationScore, updatedAt: new Date() })
    .where('id', '=', ipId)
    .executeTakeFirst()
}

// ==========================================
// Domain Health Repository
// ==========================================

export const findDomainHealthsByOrganization = async (
  organizationId: string,
) => {
  return await db
    .selectFrom('domain')
    .innerJoin('server', 'server.id', 'domain.serverId')
    .leftJoin('domain_health', (join) =>
      join.onRef('domain_health.domainId', '=', 'domain.id').on(
        'domain_health.id',
        '=',
        sql`(
          SELECT dh.id FROM domain_health dh
          WHERE dh."domainId" = domain.id
          ORDER BY dh."checkedAt" DESC
          LIMIT 1
        )`,
      ),
    )
    .where('domain.organizationId', '=', organizationId)
    .select([
      'domain.id as domainId',
      'domain.name',
      'domain.serverId',
      'server.name as serverName',
      'domain_health.id as healthId',
      'domain_health.authStatus',
      'domain_health.metrics',
      'domain_health.checkedAt',
      'domain_health.createdAt',
    ])
    .execute()
}

export const findDomainHealthById = async (
  organizationId: string,
  domainId: string,
) => {
  return await db
    .selectFrom('domain')
    .innerJoin('server', 'server.id', 'domain.serverId')
    .leftJoin('domain_health', (join) =>
      join.onRef('domain_health.domainId', '=', 'domain.id').on(
        'domain_health.id',
        '=',
        sql`(
          SELECT dh.id FROM domain_health dh
          WHERE dh."domainId" = domain.id
          ORDER BY dh."checkedAt" DESC
          LIMIT 1
        )`,
      ),
    )
    .where('domain.organizationId', '=', organizationId)
    .where('domain.id', '=', domainId)
    .select([
      'domain.id as domainId',
      'domain.name',
      'domain.serverId',
      'server.name as serverName',
      'domain_health.id as healthId',
      'domain_health.authStatus',
      'domain_health.metrics',
      'domain_health.checkedAt',
      'domain_health.createdAt',
    ])
    .executeTakeFirst()
}

export const findDomainHealthHistory = async (
  domainId: string,
  days: number,
) => {
  const startDate = new Date()
  startDate.setDate(startDate.getDate() - days)

  return await db
    .selectFrom('domain_health')
    .where('domainId', '=', domainId)
    .where('checkedAt', '>=', startDate)
    .select(['id', 'authStatus', 'metrics', 'checkedAt', 'createdAt'])
    .orderBy('checkedAt', 'asc')
    .execute()
}

export const createDomainHealth = async (data: {
  domainId: string
  authStatus: unknown
  metrics: unknown
  checkedAt: Date
}) => {
  return await db
    .insertInto('domain_health')
    .values(
      withId({
        ...data,
        authStatus: JSON.stringify(data.authStatus),
        metrics: JSON.stringify(data.metrics),
      }),
    )
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const findDomainById = async (
  organizationId: string,
  domainId: string,
) => {
  return await db
    .selectFrom('domain')
    .where('organizationId', '=', organizationId)
    .where('id', '=', domainId)
    .selectAll()
    .executeTakeFirst()
}

// ==========================================
// Warmup Stats Repository
// ==========================================

export const findWarmupOverviewByOrganization = async (
  organizationId: string,
) => {
  return await db
    .selectFrom('inbox')
    .innerJoin('domain', 'domain.id', 'inbox.domainId')
    .leftJoin('warmup_stats', (join) =>
      join.onRef('warmup_stats.inboxId', '=', 'inbox.id').on(
        'warmup_stats.id',
        '=',
        sql`(
          SELECT ws.id FROM warmup_stats ws
          WHERE ws."inboxId" = inbox.id
          ORDER BY ws.date DESC
          LIMIT 1
        )`,
      ),
    )
    .where('inbox.organizationId', '=', organizationId)
    .where('inbox.status', 'in', ['active', 'warming'])
    .where(sql<SqlBool>`inbox."warmupConfig"->>'enabled' = 'true'`)
    .select([
      'inbox.id as inboxId',
      'inbox.email',
      'inbox.status',
      'inbox.warmupConfig',
      'inbox.createdAt as inboxCreatedAt',
      'domain.name as domainName',
      'warmup_stats.id as statsId',
      'warmup_stats.date',
      'warmup_stats.sent',
      'warmup_stats.inbox',
      'warmup_stats.spam',
      'warmup_stats.replies',
      'warmup_stats.inboxRate',
    ])
    .execute()
}

export const findWarmupStatsByInbox = async (
  organizationId: string,
  inboxId: string,
) => {
  return await db
    .selectFrom('inbox')
    .innerJoin('domain', 'domain.id', 'inbox.domainId')
    .leftJoin('warmup_stats', (join) =>
      join.onRef('warmup_stats.inboxId', '=', 'inbox.id').on(
        'warmup_stats.id',
        '=',
        sql`(
          SELECT ws.id FROM warmup_stats ws
          WHERE ws."inboxId" = inbox.id
          ORDER BY ws.date DESC
          LIMIT 1
        )`,
      ),
    )
    .where('inbox.organizationId', '=', organizationId)
    .where('inbox.id', '=', inboxId)
    .select([
      'inbox.id as inboxId',
      'inbox.email',
      'inbox.status',
      'inbox.warmupConfig',
      'inbox.createdAt as inboxCreatedAt',
      'domain.name as domainName',
      'warmup_stats.id as statsId',
      'warmup_stats.date',
      'warmup_stats.sent',
      'warmup_stats.inbox',
      'warmup_stats.spam',
      'warmup_stats.replies',
      'warmup_stats.inboxRate',
    ])
    .executeTakeFirst()
}

export const findWarmupHistory = async (inboxId: string, days: number) => {
  const startDate = new Date()
  startDate.setDate(startDate.getDate() - days)

  return await db
    .selectFrom('warmup_stats')
    .where('inboxId', '=', inboxId)
    .where('date', '>=', startDate)
    .select(['id', 'date', 'sent', 'inbox', 'spam', 'replies', 'inboxRate'])
    .orderBy('date', 'asc')
    .execute()
}

export const upsertWarmupStats = async (data: {
  inboxId: string
  date: Date
  sent: number
  inbox: number
  spam: number
  replies: number
  inboxRate: number
}) => {
  return await db
    .insertInto('warmup_stats')
    .values(withId(data))
    .onConflict((oc) =>
      oc.columns(['inboxId', 'date']).doUpdateSet({
        sent: data.sent,
        inbox: data.inbox,
        spam: data.spam,
        replies: data.replies,
        inboxRate: data.inboxRate,
      }),
    )
    .returningAll()
    .executeTakeFirstOrThrow()
}

// ==========================================
// Provider Deliverability Repository
// ==========================================

export const findDeliverabilityByOrganization = async (
  organizationId: string,
  days: number,
) => {
  const startDate = new Date()
  startDate.setDate(startDate.getDate() - days)

  return await db
    .selectFrom('provider_deliverability')
    .where('organizationId', '=', organizationId)
    .where('date', '>=', startDate)
    .select([
      'provider',
      sql<number>`SUM(sent)`.as('sent'),
      sql<number>`SUM(delivered)`.as('delivered'),
      sql<number>`SUM(bounced)`.as('bounced'),
      sql<number>`SUM(opened)`.as('opened'),
    ])
    .groupBy('provider')
    .execute()
}

export const findProviderDeliverabilityHistory = async (
  organizationId: string,
  provider: string,
  days: number,
) => {
  const startDate = new Date()
  startDate.setDate(startDate.getDate() - days)

  return await db
    .selectFrom('provider_deliverability')
    .where('organizationId', '=', organizationId)
    .where('provider', '=', provider)
    .where('date', '>=', startDate)
    .select(['date', 'sent', 'delivered', 'bounced', 'opened', 'deliveryRate'])
    .orderBy('date', 'asc')
    .execute()
}

export const upsertProviderDeliverability = async (data: {
  organizationId: string
  provider: string
  date: Date
  sent: number
  delivered: number
  bounced: number
  opened: number
  deliveryRate: number
}) => {
  return await db
    .insertInto('provider_deliverability')
    .values(withId(data))
    .onConflict((oc) =>
      oc.columns(['organizationId', 'provider', 'date']).doUpdateSet({
        sent: data.sent,
        delivered: data.delivered,
        bounced: data.bounced,
        opened: data.opened,
        deliveryRate: data.deliveryRate,
      }),
    )
    .returningAll()
    .executeTakeFirstOrThrow()
}

// ==========================================
// Reputation Alerts Repository
// ==========================================

export const findAlertsByOrganization = async (
  organizationId: string,
  filters: { severity?: string; acknowledged?: boolean },
) => {
  let query = db
    .selectFrom('reputation_alert')
    .where('organizationId', '=', organizationId)

  if (filters.severity) {
    query = query.where('severity', '=', filters.severity)
  }

  if (filters.acknowledged !== undefined) {
    if (filters.acknowledged) {
      query = query.where('acknowledgedAt', 'is not', null)
    } else {
      query = query.where('acknowledgedAt', 'is', null)
    }
  }

  return await query.selectAll().orderBy('createdAt', 'desc').execute()
}

export const findAlertById = async (
  organizationId: string,
  alertId: string,
) => {
  return await db
    .selectFrom('reputation_alert')
    .where('organizationId', '=', organizationId)
    .where('id', '=', alertId)
    .selectAll()
    .executeTakeFirst()
}

export const acknowledgeAlert = async (
  organizationId: string,
  alertId: string,
) => {
  return await db
    .updateTable('reputation_alert')
    .set({ acknowledgedAt: new Date() })
    .where('organizationId', '=', organizationId)
    .where('id', '=', alertId)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const deleteAlert = async (organizationId: string, alertId: string) => {
  return await db
    .deleteFrom('reputation_alert')
    .where('organizationId', '=', organizationId)
    .where('id', '=', alertId)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const findActiveAlertByResource = async (
  organizationId: string,
  type: string,
  resourceId: string,
) => {
  return await db
    .selectFrom('reputation_alert')
    .where('organizationId', '=', organizationId)
    .where('type', '=', type)
    .where('resourceId', '=', resourceId)
    .where('acknowledgedAt', 'is', null)
    .select('id')
    .executeTakeFirst()
}

export const createAlert = async (data: {
  organizationId: string
  type: string
  severity: string
  resourceType: string
  resourceId: string
  message: string
  details: unknown
}) => {
  return await db
    .insertInto('reputation_alert')
    .values(
      withId({
        ...data,
        details: JSON.stringify(data.details),
        // `reputation_alert` gained `updatedAt` along with `resolvedAt`, so
        // that an alert refreshed by a reconciler shows when it was last seen
        // rather than only when it was first raised.
        updatedAt: new Date(),
      }),
    )
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const countActiveAlerts = async (organizationId: string) => {
  const result = await db
    .selectFrom('reputation_alert')
    .where('organizationId', '=', organizationId)
    .where('acknowledgedAt', 'is', null)
    .select(sql<number>`COUNT(*)`.as('count'))
    .executeTakeFirst()

  return result?.count ?? 0
}

// ==========================================
// Overview Stats Repository
// ==========================================

export const getOverviewStats = async (organizationId: string) => {
  const [ipStats, domainStats, warmupStats, alertCount] = await Promise.all([
    db
      .selectFrom('ip_address')
      .leftJoin('ip_reputation', (join) =>
        join.onRef('ip_reputation.ipAddressId', '=', 'ip_address.id').on(
          'ip_reputation.id',
          '=',
          sql`(
            SELECT ir.id FROM ip_reputation ir
            WHERE ir."ipAddressId" = ip_address.id
            ORDER BY ir."checkedAt" DESC
            LIMIT 1
          )`,
        ),
      )
      .where('organizationId', '=', organizationId)
      .select([
        sql<number>`COUNT(*)`.as('total'),
        sql<number>`COUNT(*) FILTER (
          WHERE CASE
            WHEN ip_reputation.id IS NOT NULL THEN NOT EXISTS (
              SELECT 1
              FROM jsonb_array_elements(
                COALESCE(ip_reputation."blacklistStatus"::jsonb, '[]'::jsonb)
              ) AS blacklist_entry
              WHERE blacklist_entry->>'listed' = 'true'
            )
            ELSE ip_address.status NOT IN ('blacklisted')
          END
        )`.as('clean'),
      ])
      .executeTakeFirst(),
    db
      .selectFrom('domain')
      .leftJoin('domain_health', (join) =>
        join.onRef('domain_health.domainId', '=', 'domain.id').on(
          'domain_health.id',
          '=',
          sql`(
            SELECT dh.id FROM domain_health dh
            WHERE dh."domainId" = domain.id
            ORDER BY dh."checkedAt" DESC
            LIMIT 1
          )`,
        ),
      )
      .where('domain.organizationId', '=', organizationId)
      .select([
        sql<number>`COUNT(*)`.as('total'),
        sql<number>`COUNT(*) FILTER (WHERE domain_health."authStatus"->'spf'->>'valid' = 'true' AND domain_health."authStatus"->'dkim'->>'valid' = 'true' AND domain_health."authStatus"->'dmarc'->>'valid' = 'true')`.as(
          'valid',
        ),
      ])
      .executeTakeFirst(),
    db
      .selectFrom('warmup_stats')
      .innerJoin('inbox', 'inbox.id', 'warmup_stats.inboxId')
      .where('inbox.organizationId', '=', organizationId)
      .where((eb) =>
        eb(sql`warmup_stats.date`, '>=', sql`CURRENT_DATE - INTERVAL '7 days'`),
      )
      .select(sql<number>`AVG("inboxRate")`.as('avgInboxRate'))
      .executeTakeFirst(),
    countActiveAlerts(organizationId),
  ])

  return {
    ipsClean: Number(ipStats?.clean ?? 0),
    ipsTotal: Number(ipStats?.total ?? 0),
    domainsValid: Number(domainStats?.valid ?? 0),
    domainsTotal: Number(domainStats?.total ?? 0),
    avgInboxRate: Number(warmupStats?.avgInboxRate ?? 0),
    activeAlerts: Number(alertCount),
  }
}

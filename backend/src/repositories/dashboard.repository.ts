import { db } from '@/lib/db'
import { sql } from 'kysely'

interface DateRange {
  start: Date
  end: Date
}

interface EmailStats {
  sent: number
  delivered: number
  opened: number
  clicked: number
  replied: number
  bounced: number
}

interface TimeSeriesRow {
  date: Date
  sent: number
  delivered: number
  opened: number
  clicked: number
  replied: number
  bounced: number
}

interface CampaignStats {
  campaignId: string
  sent: number
  delivered: number
  opened: number
  clicked: number
  replied: number
  bounced: number
}

/**
 * Real sending volume and bounces.
 *
 * `email_send_log` and `email` are both empty on this deployment: sending runs
 * through Smartlead, not through this platform's own worker, so nothing ever
 * populates them. Reading them made every dashboard metric — including bounce
 * rate — display a hardcoded zero while a third of outbound was being rejected.
 *
 * Sends come from the mirrored copy of what actually left the server
 * (`inbound_email` where `direction = 'outbound'`), and bounces from
 * `bounce_log`, which
 * the IMAP bounce pipeline populates from the DSNs.
 */
export const getEmailStats = async (
  organizationId: string,
  dateRange: DateRange,
): Promise<EmailStats> => {
  const [sendResult, bounceResult] = await Promise.all([
    db
      .selectFrom('inbound_email')
      .where('organizationId', '=', organizationId)
      .where('direction', '=', 'outbound')
      .where('receivedAt', '>=', dateRange.start)
      .where('receivedAt', '<=', dateRange.end)
      .select(sql<number>`count(*)::int`.as('sent'))
      .executeTakeFirst(),
    db
      .selectFrom('bounce_log')
      .where('organizationId', '=', organizationId)
      .where('createdAt', '>=', dateRange.start)
      .where('createdAt', '<=', dateRange.end)
      .select(sql<number>`count(*)::int`.as('bounced'))
      .executeTakeFirst(),
  ])

  const sent = sendResult?.sent ?? 0
  const bounced = bounceResult?.bounced ?? 0

  return {
    sent,
    // Anything that did not bounce reached the receiving server. Opens,
    // clicks and replies are tracked by Smartlead, not here, so they stay at
    // zero rather than being invented from data we do not hold.
    delivered: Math.max(0, sent - bounced),
    opened: 0,
    clicked: 0,
    replied: 0,
    bounced,
  }
}

/**
 * Daily sending and rejection volume.
 *
 * Reads the same sources as getEmailStats and for the same reason:
 * `email_send_log` is empty on this deployment because sending runs through
 * Smartlead, so this chart rendered blank while ~2,000 messages a day were
 * going out. Sends come from the mirrored copy of what actually left the
 * server, bounces from `bounce_log`.
 */
export const getTimeSeriesData = async (
  organizationId: string,
  dateRange: DateRange,
  granularity: 'hour' | 'day' | 'week',
): Promise<TimeSeriesRow[]> => {
  const truncFn =
    granularity === 'hour' ? 'hour' : granularity === 'week' ? 'week' : 'day'

  const result = await sql<{
    date: Date
    sent: number
    bounced: number
  }>`
    with buckets as (
      select
        date_trunc(${sql.lit(truncFn)}, "receivedAt") as "date",
        count(*)::int as "sent"
      from "inbound_email"
      where "organizationId" = ${organizationId}
        and "direction" = 'outbound'
        and "receivedAt" >= ${dateRange.start}
        and "receivedAt" <= ${dateRange.end}
      group by 1
    ),
    rejections as (
      select
        date_trunc(${sql.lit(truncFn)}, "createdAt") as "date",
        count(*)::int as "bounced"
      from "bounce_log"
      where "organizationId" = ${organizationId}
        and "createdAt" >= ${dateRange.start}
        and "createdAt" <= ${dateRange.end}
      group by 1
    )
    select
      coalesce(b."date", r."date")   as "date",
      coalesce(b."sent", 0)          as "sent",
      coalesce(r."bounced", 0)       as "bounced"
    from buckets b
    full outer join rejections r on r."date" = b."date"
    order by 1 asc
  `.execute(db)

  return result.rows.map((row) => {
    const sent = Number(row.sent)
    const bounced = Number(row.bounced)

    return {
      date: row.date,
      sent,
      // Anything not rejected reached the receiving server.
      delivered: Math.max(0, sent - bounced),
      // Opens, clicks and replies are tracked by the sending platform, not
      // here. Reporting zero is honest; inventing them from data we do not
      // hold would not be.
      opened: 0,
      clicked: 0,
      replied: 0,
      bounced,
    }
  })
}

export const getCampaignStats = async (
  organizationId: string,
  dateRange: DateRange,
): Promise<CampaignStats[]> => {
  const result = await db
    .selectFrom('email_send_log')
    .where('organizationId', '=', organizationId)
    .where('sentAt', '>=', dateRange.start)
    .where('sentAt', '<=', dateRange.end)
    .where('campaignId', 'is not', null)
    .select([
      'campaignId',
      sql<number>`count(*)::int`.as('sent'),
      sql<number>`count(case when status = 'delivered' then 1 end)::int`.as(
        'delivered',
      ),
      sql<number>`count(case when (metadata->>'openedAt') is not null then 1 end)::int`.as(
        'opened',
      ),
      sql<number>`count(case when (metadata->>'clickedAt') is not null then 1 end)::int`.as(
        'clicked',
      ),
      sql<number>`count(case when (metadata->>'repliedAt') is not null then 1 end)::int`.as(
        'replied',
      ),
      sql<number>`count(case when status = 'bounced' then 1 end)::int`.as(
        'bounced',
      ),
    ])
    .groupBy('campaignId')
    .execute()

  return result.map((row) => ({
    campaignId: row.campaignId!,
    sent: row.sent ?? 0,
    delivered: row.delivered ?? 0,
    opened: row.opened ?? 0,
    clicked: row.clicked ?? 0,
    replied: row.replied ?? 0,
    bounced: row.bounced ?? 0,
  }))
}

export const getServerHealth = async (organizationId: string) => {
  const servers = await db
    .selectFrom('server')
    .where('server.organizationId', '=', organizationId)
    .leftJoin('domain', 'domain.serverId', 'server.id')
    .leftJoin('inbox', 'inbox.serverId', 'server.id')
    .select([
      'server.id',
      'server.name',
      'server.status',
      sql<number>`count(distinct domain.id)::int`.as('domainCount'),
      sql<number>`count(distinct inbox.id)::int`.as('inboxCount'),
    ])
    .groupBy(['server.id', 'server.name', 'server.status'])
    .execute()

  return servers.map((server) => ({
    id: server.id,
    name: server.name,
    status: mapServerStatus(server.status),
    domainCount: server.domainCount ?? 0,
    inboxCount: server.inboxCount ?? 0,
  }))
}

const mapServerStatus = (
  status: string,
): 'healthy' | 'degraded' | 'offline' => {
  if (status === 'connected') return 'healthy'
  if (status === 'error' || status === 'warning' || status === 'degraded') {
    return 'degraded'
  }
  return 'offline'
}

export const getIpHealth = async (organizationId: string) => {
  const ips = await db
    .selectFrom('ip_address')
    .where('organizationId', '=', organizationId)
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
    .select([
      'ip_address.id',
      'ip_address.address',
      'ip_address.status',
      'ip_address.reputationScore',
      'ip_reputation.score as latestScore',
      'ip_reputation.blacklistStatus',
    ])
    .execute()

  return ips.map((ip) => {
    const blacklistStatus = parseBlacklistStatus(ip.blacklistStatus)
    const blacklistCount = blacklistStatus
      .filter(
        (status): status is { listed?: boolean } =>
          typeof status === 'object' && status !== null,
      )
      .filter((status) => status.listed === true).length
    const reputationScore = ip.latestScore ?? ip.reputationScore ?? 100

    return {
      id: ip.id,
      address: ip.address,
      status: mapIpStatus(reputationScore, blacklistCount),
      reputationScore,
      blacklistCount,
    }
  })
}

const parseBlacklistStatus = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value

  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  return []
}

const mapIpStatus = (
  score: number | null,
  blacklistCount: number,
): 'clean' | 'warning' | 'blacklisted' => {
  if (blacklistCount > 0) return 'blacklisted'
  if (score !== null && score < 70) return 'warning'
  return 'clean'
}

export const getInboxHealth = async (organizationId: string) => {
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const inboxes = await db
    .selectFrom('inbox')
    .where('organizationId', '=', organizationId)
    .leftJoin('warmup_stats', (join) =>
      join
        .onRef('warmup_stats.inboxId', '=', 'inbox.id')
        .on('warmup_stats.date', '=', today),
    )
    .select([
      'inbox.id',
      'inbox.email',
      'inbox.status',
      'inbox.warmupConfig',
      'inbox.sendingLimits',
      'warmup_stats.sent as sentToday',
      'warmup_stats.inboxRate as warmupProgress',
    ])
    .execute()

  return inboxes.map((inbox) => {
    const sendingLimits = inbox.sendingLimits as { dailyLimit?: number } | null
    const warmupConfig = inbox.warmupConfig as { enabled?: boolean } | null

    return {
      id: inbox.id,
      email: inbox.email,
      status: mapInboxStatus(inbox.status, warmupConfig?.enabled),
      warmupProgress: inbox.warmupProgress ?? undefined,
      sentToday: inbox.sentToday ?? 0,
      dailyLimit: sendingLimits?.dailyLimit ?? 100,
    }
  })
}

const mapInboxStatus = (
  status: string,
  warmupEnabled?: boolean,
): 'active' | 'warming' | 'paused' => {
  if (status === 'paused') return 'paused'
  if (warmupEnabled) return 'warming'
  return 'active'
}

export const getTotalCampaignCount = async (
  organizationId: string,
  dateRange: DateRange,
): Promise<number> => {
  const result = await db
    .selectFrom('email_send_log')
    .where('organizationId', '=', organizationId)
    .where('sentAt', '>=', dateRange.start)
    .where('sentAt', '<=', dateRange.end)
    .where('campaignId', 'is not', null)
    .select(sql<number>`count(distinct "campaignId")::int`.as('count'))
    .executeTakeFirst()

  return result?.count ?? 0
}

export const getCampaignStatsPaginated = async (
  organizationId: string,
  dateRange: DateRange,
  page: number,
  limit: number,
): Promise<CampaignStats[]> => {
  const offset = (page - 1) * limit

  const result = await db
    .selectFrom('email_send_log')
    .where('organizationId', '=', organizationId)
    .where('sentAt', '>=', dateRange.start)
    .where('sentAt', '<=', dateRange.end)
    .where('campaignId', 'is not', null)
    .select([
      'campaignId',
      sql<number>`count(*)::int`.as('sent'),
      sql<number>`count(case when status = 'delivered' then 1 end)::int`.as(
        'delivered',
      ),
      sql<number>`count(case when (metadata->>'openedAt') is not null then 1 end)::int`.as(
        'opened',
      ),
      sql<number>`count(case when (metadata->>'clickedAt') is not null then 1 end)::int`.as(
        'clicked',
      ),
      sql<number>`count(case when (metadata->>'repliedAt') is not null then 1 end)::int`.as(
        'replied',
      ),
      sql<number>`count(case when status = 'bounced' then 1 end)::int`.as(
        'bounced',
      ),
    ])
    .groupBy('campaignId')
    .orderBy(sql`count(*)`, 'desc')
    .limit(limit)
    .offset(offset)
    .execute()

  return result.map((row) => ({
    campaignId: row.campaignId!,
    sent: row.sent ?? 0,
    delivered: row.delivered ?? 0,
    opened: row.opened ?? 0,
    clicked: row.clicked ?? 0,
    replied: row.replied ?? 0,
    bounced: row.bounced ?? 0,
  }))
}

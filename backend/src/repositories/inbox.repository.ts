import { db } from '@/lib/db'
import { sql } from 'kysely'
import { withIdAndTimestamps, withTimestamps } from './utils'
import { DBInbox, InsertDBInbox, UpdateDBInbox } from '@shared/db/src/types'
import {
  isLegacyClientSchemaError,
  omitClientId,
  omitNullClientId,
} from './clientSchemaCompat'
import { encryptInboxCredentials } from '@/lib/inbox-credentials'

/**
 * Encrypt credential passwords on the way into the database. Reads decrypt at
 * the point of use rather than here, because several hot paths select inbox
 * rows directly instead of going through this repository.
 */
const withEncryptedCredentials = <
  T extends { smtpCredentials?: unknown; imapCredentials?: unknown },
>(
  data: T,
): T => ({
  ...data,
  ...(data.smtpCredentials != null
    ? { smtpCredentials: encryptInboxCredentials(data.smtpCredentials) }
    : {}),
  ...(data.imapCredentials != null
    ? { imapCredentials: encryptInboxCredentials(data.imapCredentials) }
    : {}),
})

export const findAll = async (organizationId: string): Promise<DBInbox[]> => {
  return await db
    .selectFrom('inbox')
    .where('organizationId', '=', organizationId)
    .selectAll()
    .orderBy('createdAt', 'desc')
    .execute()
}

export const findByServerId = async (
  organizationId: string,
  serverId: string,
): Promise<DBInbox[]> => {
  return await db
    .selectFrom('inbox')
    .where('organizationId', '=', organizationId)
    .where('serverId', '=', serverId)
    .selectAll()
    .orderBy('createdAt', 'desc')
    .execute()
}

export const findByDomainId = async (
  organizationId: string,
  domainId: string,
): Promise<DBInbox[]> => {
  return await db
    .selectFrom('inbox')
    .where('organizationId', '=', organizationId)
    .where('domainId', '=', domainId)
    .selectAll()
    .orderBy('createdAt', 'desc')
    .execute()
}

export const findById = async (
  organizationId: string,
  id: string,
): Promise<DBInbox | undefined> => {
  return await db
    .selectFrom('inbox')
    .where('organizationId', '=', organizationId)
    .where('id', '=', id)
    .selectAll()
    .executeTakeFirst()
}

export const findByEmail = async (
  organizationId: string,
  email: string,
): Promise<DBInbox | undefined> => {
  return await db
    .selectFrom('inbox')
    .where('organizationId', '=', organizationId)
    .where('email', '=', email.toLowerCase())
    .selectAll()
    .executeTakeFirst()
}

export const create = async (
  data: Omit<InsertDBInbox, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<DBInbox> => {
  const insertData = withIdAndTimestamps(
    omitNullClientId(
      withEncryptedCredentials({ ...data, email: data.email.toLowerCase() }),
    ),
    true,
  )

  try {
    const inbox = await db
      .insertInto('inbox')
      .values(insertData)
      .returningAll()
      .executeTakeFirstOrThrow()
    return inbox
  } catch (error) {
    if (isLegacyClientSchemaError(error)) {
      const inbox = await db
        .insertInto('inbox')
        .values(
          withIdAndTimestamps(
            omitClientId(
              withEncryptedCredentials({
                ...data,
                email: data.email.toLowerCase(),
              }),
            ),
            true,
          ),
        )
        .returningAll()
        .executeTakeFirstOrThrow()
      return inbox
    }
    throw error
  }
}

export const update = async (
  organizationId: string,
  id: string,
  data: Omit<UpdateDBInbox, 'id' | 'organizationId' | 'createdAt'>,
): Promise<DBInbox | undefined> => {
  const updateData = withTimestamps(
    omitNullClientId(withEncryptedCredentials(data)),
  )

  try {
    return await db
      .updateTable('inbox')
      .set(updateData)
      .where('organizationId', '=', organizationId)
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirst()
  } catch (error) {
    if (isLegacyClientSchemaError(error)) {
      return await db
        .updateTable('inbox')
        .set(withTimestamps(omitClientId(withEncryptedCredentials(data))))
        .where('organizationId', '=', organizationId)
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirst()
    }
    throw error
  }
}

export const updateClientByDomainIds = async (
  organizationId: string,
  domainIds: string[],
  clientId: string | null,
): Promise<number> => {
  if (domainIds.length === 0) return 0

  try {
    const result = await db
      .updateTable('inbox')
      .set(withTimestamps({ clientId }))
      .where('organizationId', '=', organizationId)
      .where('domainId', 'in', domainIds)
      .executeTakeFirst()

    return Number(result.numUpdatedRows)
  } catch (error) {
    if (isLegacyClientSchemaError(error)) {
      return 0
    }
    throw error
  }
}

const getInboxesWithDomainInfoLegacy = async (
  organizationId: string,
  serverId?: string,
  domainId?: string,
  options?: {
    search?: string
    limit?: number
  },
) => {
  let query = db
    .selectFrom('inbox')
    .innerJoin('domain', 'inbox.domainId', 'domain.id')
    .innerJoin('server', 'inbox.serverId', 'server.id')
    .where('inbox.organizationId', '=', organizationId)

  if (serverId) {
    query = query.where('inbox.serverId', '=', serverId)
  }

  if (domainId) {
    query = query.where('inbox.domainId', '=', domainId)
  }

  const search = options?.search?.trim()
  if (search) {
    const term = `%${search}%`
    query = query.where((eb) =>
      eb.or([
        eb('inbox.email', 'ilike', term),
        eb('inbox.displayName', 'ilike', term),
        eb('domain.name', 'ilike', term),
        eb('server.name', 'ilike', term),
      ]),
    )
  }

  if (options?.limit) {
    query = query.limit(options.limit)
  }

  return await query
    .select([
      'inbox.id',
      'inbox.organizationId',
      'inbox.serverId',
      'inbox.domainId',
      sql<string | null>`null`.as('clientId'),
      'inbox.email',
      'inbox.displayName',
      'inbox.status',
      'inbox.warmupConfig',
      'inbox.sendingLimits',
      'inbox.stats',
      'inbox.createdAt',
      'inbox.updatedAt',
      'domain.name as domainName',
      'server.name as serverName',
      sql<string | null>`null`.as('clientName'),
    ])
    .orderBy('domain.name', 'asc')
    .orderBy('inbox.email', 'asc')
    .execute()
}

export const remove = async (
  organizationId: string,
  id: string,
): Promise<boolean> => {
  const result = await db
    .deleteFrom('inbox')
    .where('organizationId', '=', organizationId)
    .where('id', '=', id)
    .executeTakeFirst()
  return result.numDeletedRows > 0n
}

export const updateStatus = async (
  organizationId: string,
  id: string,
  status: string,
): Promise<DBInbox | undefined> => {
  return await db
    .updateTable('inbox')
    .set({
      status,
      updatedAt: new Date(),
    })
    .where('organizationId', '=', organizationId)
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()
}

export const updateStats = async (
  organizationId: string,
  id: string,
  stats: Record<string, unknown>,
): Promise<DBInbox | undefined> => {
  return await db
    .updateTable('inbox')
    .set({
      stats: JSON.stringify(stats),
      updatedAt: new Date(),
    })
    .where('organizationId', '=', organizationId)
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()
}

export const getInboxesWithDomainInfo = async (
  organizationId: string,
  serverId?: string,
  domainId?: string,
  clientId?: string,
  options?: {
    search?: string
    limit?: number
  },
) => {
  try {
    let query = db
      .selectFrom('inbox')
      .innerJoin('domain', 'inbox.domainId', 'domain.id')
      .innerJoin('server', 'inbox.serverId', 'server.id')
      .leftJoin('client', 'inbox.clientId', 'client.id')
      .where('inbox.organizationId', '=', organizationId)

    if (serverId) {
      query = query.where('inbox.serverId', '=', serverId)
    }

    if (domainId) {
      query = query.where('inbox.domainId', '=', domainId)
    }

    if (clientId) {
      query = query.where('inbox.clientId', '=', clientId)
    }

    const search = options?.search?.trim()
    if (search) {
      const term = `%${search}%`
      query = query.where((eb) =>
        eb.or([
          eb('inbox.email', 'ilike', term),
          eb('inbox.displayName', 'ilike', term),
          eb('domain.name', 'ilike', term),
          eb('server.name', 'ilike', term),
          eb('client.name', 'ilike', term),
        ]),
      )
    }

    if (options?.limit) {
      query = query.limit(options.limit)
    }

    return await query
      .select([
        'inbox.id',
        'inbox.organizationId',
        'inbox.serverId',
        'inbox.domainId',
        'inbox.clientId',
        'inbox.email',
        'inbox.displayName',
        'inbox.status',
        'inbox.warmupConfig',
        'inbox.sendingLimits',
        'inbox.stats',
        'inbox.createdAt',
        'inbox.updatedAt',
        'domain.name as domainName',
        'server.name as serverName',
        'client.name as clientName',
      ])
      .orderBy('domain.name', 'asc')
      .orderBy('inbox.email', 'asc')
      .execute()
  } catch (error) {
    if (isLegacyClientSchemaError(error)) {
      return await getInboxesWithDomainInfoLegacy(
        organizationId,
        serverId,
        domainId,
        options,
      )
    }
    throw error
  }
}

// Warmup stats - get last N days of daily stats
export const getWarmupStats = async (
  organizationId: string,
  inboxId: string,
  days: number = 7,
) => {
  const startDate = new Date()
  startDate.setDate(startDate.getDate() - days)

  const stats = await db
    .selectFrom('inbox_daily_stats')
    .where('inboxId', '=', inboxId)
    .where('date', '>=', startDate)
    .select(['date', 'sentCount', 'warmupSent', 'campaignSent', 'failedCount'])
    .orderBy('date', 'asc')
    .execute()

  return stats.map((s) => ({
    date: s.date.toISOString(),
    sentCount: s.sentCount,
    warmupSent: s.warmupSent,
    campaignSent: s.campaignSent,
    failedCount: s.failedCount,
    openRate: 0, // TODO: Calculate from email events
    replyRate: 0, // TODO: Calculate from email events
  }))
}

// Daily stats for today
export const getDailyStats = async (
  organizationId: string,
  inboxId: string,
) => {
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  // Get inbox with sending limits
  const inbox = await findById(organizationId, inboxId)
  if (!inbox) {
    return {
      sentToday: 0,
      dailyLimit: 100,
      warmupSentToday: 0,
      campaignSentToday: 0,
    }
  }

  const sendingLimits = inbox.sendingLimits as { dailyLimit?: number } | null
  const dailyLimit = sendingLimits?.dailyLimit ?? 100

  // Get today's stats
  const todayStats = await db
    .selectFrom('inbox_daily_stats')
    .where('inboxId', '=', inboxId)
    .where('date', '>=', today)
    .select(['sentCount', 'warmupSent', 'campaignSent'])
    .executeTakeFirst()

  return {
    sentToday: todayStats?.sentCount ?? 0,
    dailyLimit,
    warmupSentToday: todayStats?.warmupSent ?? 0,
    campaignSentToday: todayStats?.campaignSent ?? 0,
  }
}

export const incrementDailySendStats = async (
  inboxId: string,
  options: { campaign?: boolean; warmup?: boolean; failed?: boolean } = {},
) => {
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const now = new Date()
  const sentIncrement = options.failed ? 0 : 1
  const campaignIncrement =
    !options.failed && options.campaign && !options.warmup ? 1 : 0
  const warmupIncrement = !options.failed && options.warmup ? 1 : 0
  const failedIncrement = options.failed ? 1 : 0

  await db
    .insertInto('inbox_daily_stats')
    .values(
      withIdAndTimestamps(
        {
          inboxId,
          date: today,
          sentCount: sentIncrement,
          warmupSent: warmupIncrement,
          campaignSent: campaignIncrement,
          failedCount: failedIncrement,
          openedCount: 0,
          repliedCount: 0,
          bouncedCount: 0,
        },
        true,
      ),
    )
    .onConflict((oc) =>
      oc.columns(['inboxId', 'date']).doUpdateSet({
        sentCount: sql<number>`"inbox_daily_stats"."sentCount" + ${sentIncrement}`,
        warmupSent: sql<number>`"inbox_daily_stats"."warmupSent" + ${warmupIncrement}`,
        campaignSent: sql<number>`"inbox_daily_stats"."campaignSent" + ${campaignIncrement}`,
        failedCount: sql<number>`"inbox_daily_stats"."failedCount" + ${failedIncrement}`,
        updatedAt: now,
      }),
    )
    .execute()
}

export const upsertDailyStatsSnapshot = async (
  inboxId: string,
  date: Date,
  data: {
    sentCount?: number
    warmupSent?: number
    campaignSent?: number
    failedCount?: number
    openedCount?: number
    repliedCount?: number
    bouncedCount?: number
  },
) => {
  const now = new Date()

  await db
    .insertInto('inbox_daily_stats')
    .values(
      withIdAndTimestamps(
        {
          inboxId,
          date,
          sentCount: data.sentCount ?? 0,
          warmupSent: data.warmupSent ?? 0,
          campaignSent: data.campaignSent ?? 0,
          failedCount: data.failedCount ?? 0,
          openedCount: data.openedCount ?? 0,
          repliedCount: data.repliedCount ?? 0,
          bouncedCount: data.bouncedCount ?? 0,
        },
        true,
      ),
    )
    .onConflict((oc) =>
      oc.columns(['inboxId', 'date']).doUpdateSet({
        ...(data.sentCount !== undefined ? { sentCount: data.sentCount } : {}),
        ...(data.warmupSent !== undefined
          ? { warmupSent: data.warmupSent }
          : {}),
        ...(data.campaignSent !== undefined
          ? { campaignSent: data.campaignSent }
          : {}),
        ...(data.failedCount !== undefined
          ? { failedCount: data.failedCount }
          : {}),
        ...(data.openedCount !== undefined
          ? { openedCount: data.openedCount }
          : {}),
        ...(data.repliedCount !== undefined
          ? { repliedCount: data.repliedCount }
          : {}),
        ...(data.bouncedCount !== undefined
          ? { bouncedCount: data.bouncedCount }
          : {}),
        updatedAt: now,
      }),
    )
    .execute()
}

// Get active issues for an inbox
export const getIssues = async (organizationId: string, inboxId: string) => {
  return await db
    .selectFrom('inbox_issue')
    .where('organizationId', '=', organizationId)
    .where('inboxId', '=', inboxId)
    .where('resolvedAt', 'is', null)
    .selectAll()
    .orderBy('createdAt', 'desc')
    .execute()
}

export const upsertIssue = async (data: {
  organizationId: string
  inboxId: string
  type: string
  severity: string
  message: string
  details?: Record<string, unknown>
}) => {
  const existing = await db
    .selectFrom('inbox_issue')
    .where('organizationId', '=', data.organizationId)
    .where('inboxId', '=', data.inboxId)
    .where('type', '=', data.type)
    .where('resolvedAt', 'is', null)
    .select('id')
    .executeTakeFirst()

  if (existing) {
    return await db
      .updateTable('inbox_issue')
      .set({
        severity: data.severity,
        message: data.message,
        details: data.details ?? {},
        updatedAt: new Date(),
      })
      .where('id', '=', existing.id)
      .returningAll()
      .executeTakeFirst()
  }

  return await db
    .insertInto('inbox_issue')
    .values(
      withIdAndTimestamps(
        {
          organizationId: data.organizationId,
          inboxId: data.inboxId,
          type: data.type,
          severity: data.severity,
          message: data.message,
          details: data.details ?? {},
        },
        true,
      ),
    )
    .returningAll()
    .executeTakeFirst()
}

export const resolveIssuesByType = async (
  organizationId: string,
  inboxId: string,
  types: string[],
) => {
  if (types.length === 0) return

  await db
    .updateTable('inbox_issue')
    .set({
      resolvedAt: new Date(),
      updatedAt: new Date(),
    })
    .where('organizationId', '=', organizationId)
    .where('inboxId', '=', inboxId)
    .where('type', 'in', types)
    .where('resolvedAt', 'is', null)
    .execute()
}

function parseJsonObject(value: unknown): Record<string, unknown> {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return parsed && typeof parsed === 'object'
        ? (parsed as Record<string, unknown>)
        : {}
    } catch {
      return {}
    }
  }
  return typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function parseConnectionProbe(value: unknown) {
  const probe = parseJsonObject(value)
  if (typeof probe.success !== 'boolean') return null

  const state =
    probe.state === 'ok' ||
    probe.state === 'failed' ||
    probe.state === 'unknown'
      ? probe.state
      : probe.success
        ? 'ok'
        : 'failed'

  return {
    success: probe.success,
    error: typeof probe.error === 'string' ? probe.error : undefined,
    latencyMs: toFiniteNumber(probe.latencyMs) ?? undefined,
    via: probe.via === 'ssh' || probe.via === 'direct' ? probe.via : undefined,
    state,
    checkedAt:
      typeof probe.checkedAt === 'string' ? probe.checkedAt : undefined,
  }
}

const MAILBOX_IMPAIRMENT_LOOKBACK_DAYS = 7

type MaybeDate = Date | string | null | undefined

type MailboxDeliverabilitySignals = {
  recentBounceCount: number
  recentMailDaemonCount: number
  lastBounceAt?: MaybeDate
  lastBounceCode?: string | null
  lastBounceMessage?: string | null
  lastMailDaemonAt?: MaybeDate
  lastMailDaemonFromAddress?: string | null
  lastMailDaemonSubject?: string | null
  lastMailDaemonPreview?: string | null
}

type CountLike = number | string | bigint | null

type MailboxDaemonCountRow = {
  inboxId: string
  recentMailDaemonCount: CountLike
  lastMailDaemonAt: MaybeDate
}

type MailboxDaemonLatestRow = {
  inboxId: string
  lastMailDaemonAt: MaybeDate
  lastMailDaemonFromAddress: string | null
  lastMailDaemonSubject: string | null
  lastMailDaemonPreview: string | null
}

type MailboxBounceCountRow = {
  inboxId: string
  recentBounceCount: CountLike
  lastBounceAt: MaybeDate
}

type MailboxBounceLatestRow = {
  inboxId: string
  lastBounceAt: MaybeDate
  lastBounceCode: string | null
  lastBounceMessage: string | null
}

function toIsoDate(value: MaybeDate): string | undefined {
  if (!value) return undefined
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

function latestIsoDate(...values: MaybeDate[]): string | undefined {
  let latest: Date | null = null

  for (const value of values) {
    if (!value) continue
    const date = value instanceof Date ? value : new Date(value)
    if (Number.isNaN(date.getTime())) continue
    if (!latest || date > latest) latest = date
  }

  return latest?.toISOString()
}

function ensureDeliverabilitySignals(
  signalsByInboxId: Map<string, MailboxDeliverabilitySignals>,
  inboxId: string,
) {
  let signals = signalsByInboxId.get(inboxId)
  if (!signals) {
    signals = {
      recentBounceCount: 0,
      recentMailDaemonCount: 0,
    }
    signalsByInboxId.set(inboxId, signals)
  }
  return signals
}

function isProbeFailure(probe: ReturnType<typeof parseConnectionProbe>) {
  return Boolean(probe && !probe.success && probe.state !== 'unknown')
}

function buildDeliveryImpairment(input: {
  signals?: MailboxDeliverabilitySignals
  smtpHealth: ReturnType<typeof parseConnectionProbe>
  imapHealth: ReturnType<typeof parseConnectionProbe>
  hasImpairingIssue: boolean
  issueMessage?: string | null
}) {
  if ((input.signals?.recentMailDaemonCount ?? 0) > 0) {
    return {
      impaired: true,
      reason: 'MAILER-DAEMON delivery failure received',
    }
  }

  if ((input.signals?.recentBounceCount ?? 0) > 0) {
    return {
      impaired: true,
      reason: 'Recent bounce logged for this inbox',
    }
  }

  if (isProbeFailure(input.smtpHealth) || isProbeFailure(input.imapHealth)) {
    return {
      impaired: true,
      reason: 'SMTP/IMAP probe failed from a valid vantage point',
    }
  }

  if (input.hasImpairingIssue) {
    return {
      impaired: true,
      reason: input.issueMessage ?? 'Active critical inbox issue',
    }
  }

  return {
    impaired: false,
    reason: undefined,
  }
}

async function getMailboxDeliverabilitySignals(
  organizationId: string,
  inboxIds: string[],
) {
  const signalsByInboxId = new Map<string, MailboxDeliverabilitySignals>()
  if (inboxIds.length === 0) return signalsByInboxId

  const cutoff = new Date()
  cutoff.setDate(cutoff.getDate() - MAILBOX_IMPAIRMENT_LOOKBACK_DAYS)

  const mailDaemonEvidenceSql = sql`
    (
      lower(e."fromAddress") like '%mailer-daemon%'
      or lower(e."fromAddress") like '%postmaster%'
      or lower(e."fromAddress") like '%mail delivery subsystem%'
      or lower(coalesce(e."subject", '')) like any (
        array[
          '%undelivered mail returned%',
          '%delivery status notification%',
          '%failure notice%',
          '%mail delivery failed%',
          '%delivery failure%',
          '%returned mail%',
          '%message not delivered%',
          '%delivery incomplete%'
        ]
      )
      or lower(coalesce(e."bodyPreview", '')) like any (
        array[
          '%could not be delivered%',
          '%delivery has failed%',
          '%delivery to the following recipient failed%',
          '%message has been blocked%',
          '%unsolicited mail%'
        ]
      )
    )
  `

  const [daemonCounts, latestDaemons, bounceCounts, latestBounces] =
    await Promise.all([
      sql<MailboxDaemonCountRow>`
        select
          e."inboxId" as "inboxId",
          count(*)::int as "recentMailDaemonCount",
          max(e."receivedAt") as "lastMailDaemonAt"
        from "inbound_email" e
        where e."organizationId" = ${organizationId}
          and e."inboxId" = any(${inboxIds}::text[])
          and e."receivedAt" >= ${cutoff}
          and ${mailDaemonEvidenceSql}
        group by e."inboxId"
      `.execute(db),
      sql<MailboxDaemonLatestRow>`
        select distinct on (e."inboxId")
          e."inboxId" as "inboxId",
          e."receivedAt" as "lastMailDaemonAt",
          e."fromAddress" as "lastMailDaemonFromAddress",
          e."subject" as "lastMailDaemonSubject",
          e."bodyPreview" as "lastMailDaemonPreview"
        from "inbound_email" e
        where e."organizationId" = ${organizationId}
          and e."inboxId" = any(${inboxIds}::text[])
          and e."receivedAt" >= ${cutoff}
          and ${mailDaemonEvidenceSql}
        order by e."inboxId", e."receivedAt" desc, e."createdAt" desc
      `.execute(db),
      sql<MailboxBounceCountRow>`
        select
          b."inboxId" as "inboxId",
          count(*)::int as "recentBounceCount",
          max(b."createdAt") as "lastBounceAt"
        from "bounce_log" b
        where b."organizationId" = ${organizationId}
          and b."inboxId" = any(${inboxIds}::text[])
          and b."createdAt" >= ${cutoff}
        group by b."inboxId"
      `.execute(db),
      sql<MailboxBounceLatestRow>`
        select distinct on (b."inboxId")
          b."inboxId" as "inboxId",
          b."createdAt" as "lastBounceAt",
          b."bounceCode" as "lastBounceCode",
          b."bounceMessage" as "lastBounceMessage"
        from "bounce_log" b
        where b."organizationId" = ${organizationId}
          and b."inboxId" = any(${inboxIds}::text[])
          and b."createdAt" >= ${cutoff}
        order by b."inboxId", b."createdAt" desc
      `.execute(db),
    ])

  for (const row of daemonCounts.rows) {
    const signals = ensureDeliverabilitySignals(signalsByInboxId, row.inboxId)
    signals.recentMailDaemonCount = Number(row.recentMailDaemonCount) || 0
    signals.lastMailDaemonAt = row.lastMailDaemonAt
  }

  for (const row of latestDaemons.rows) {
    const signals = ensureDeliverabilitySignals(signalsByInboxId, row.inboxId)
    signals.lastMailDaemonAt = row.lastMailDaemonAt
    signals.lastMailDaemonFromAddress = row.lastMailDaemonFromAddress
    signals.lastMailDaemonSubject = row.lastMailDaemonSubject
    signals.lastMailDaemonPreview = row.lastMailDaemonPreview
  }

  for (const row of bounceCounts.rows) {
    const signals = ensureDeliverabilitySignals(signalsByInboxId, row.inboxId)
    signals.recentBounceCount = Number(row.recentBounceCount) || 0
    signals.lastBounceAt = row.lastBounceAt
  }

  for (const row of latestBounces.rows) {
    const signals = ensureDeliverabilitySignals(signalsByInboxId, row.inboxId)
    signals.lastBounceAt = row.lastBounceAt
    signals.lastBounceCode = row.lastBounceCode
    signals.lastBounceMessage = row.lastBounceMessage
  }

  return signalsByInboxId
}

// Get mailboxes with computed stats for the aggregated view
export const getMailboxesWithStats = async (
  organizationId: string,
  clientId?: string,
) => {
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  type MailboxStatsRow = {
    id: string
    organizationId: string
    serverId: string
    domainId: string
    clientId: string | null
    email: string
    displayName: string
    status: string
    warmupConfig: unknown | null
    sendingLimits: unknown
    stats: unknown
    createdAt: Date
    updatedAt: Date
    serverName: string
    domainName: string
    clientName: string | null
    dailySent: number | string | bigint | null
    highestIssueSeverity: string | null
    issueMessage: string | null
    hasImpairingIssue: boolean | null
    lastIssueAt: Date | null
  }

  let inboxes: MailboxStatsRow[]

  try {
    inboxes = (await db
      .selectFrom('inbox')
      .innerJoin('server', 'inbox.serverId', 'server.id')
      .innerJoin('domain', 'inbox.domainId', 'domain.id')
      .leftJoin('client', 'inbox.clientId', 'client.id')
      .leftJoin('inbox_daily_stats', (join) =>
        join
          .onRef('inbox_daily_stats.inboxId', '=', 'inbox.id')
          .on('inbox_daily_stats.date', '>=', today),
      )
      .leftJoin('inbox_issue', (join) =>
        join
          .onRef('inbox_issue.inboxId', '=', 'inbox.id')
          .on('inbox_issue.resolvedAt', 'is', null),
      )
      .where('inbox.organizationId', '=', organizationId)
      .$if(Boolean(clientId), (qb) =>
        qb.where('inbox.clientId', '=', clientId!),
      )
      .select([
        'inbox.id',
        'inbox.organizationId',
        'inbox.serverId',
        'inbox.domainId',
        'inbox.clientId',
        'inbox.email',
        'inbox.displayName',
        'inbox.status',
        'inbox.warmupConfig',
        'inbox.sendingLimits',
        'inbox.stats',
        'inbox.createdAt',
        'inbox.updatedAt',
        'server.name as serverName',
        'domain.name as domainName',
        'client.name as clientName',
      ])
      .select((eb) => [
        eb.fn
          .coalesce(eb.ref('inbox_daily_stats.sentCount'), eb.lit(0))
          .as('dailySent'),
        eb.fn.max(eb.ref('inbox_issue.severity')).as('highestIssueSeverity'),
        eb.fn.max(eb.ref('inbox_issue.message')).as('issueMessage'),
        sql<boolean>`coalesce(bool_or("inbox_issue"."severity" in ('error', 'critical')), false)`.as(
          'hasImpairingIssue',
        ),
        sql<Date | null>`max("inbox_issue"."createdAt")`.as('lastIssueAt'),
      ])
      .groupBy([
        'inbox.id',
        'inbox.organizationId',
        'inbox.serverId',
        'inbox.domainId',
        'inbox.clientId',
        'inbox.email',
        'inbox.displayName',
        'inbox.status',
        'inbox.warmupConfig',
        'inbox.sendingLimits',
        'inbox.stats',
        'inbox.createdAt',
        'inbox.updatedAt',
        'server.name',
        'domain.name',
        'client.name',
        'inbox_daily_stats.sentCount',
      ])
      .orderBy('inbox.createdAt', 'desc')
      .execute()) as MailboxStatsRow[]
  } catch (error) {
    if (!isLegacyClientSchemaError(error)) {
      throw error
    }

    inboxes = (await db
      .selectFrom('inbox')
      .innerJoin('server', 'inbox.serverId', 'server.id')
      .innerJoin('domain', 'inbox.domainId', 'domain.id')
      .leftJoin('inbox_daily_stats', (join) =>
        join
          .onRef('inbox_daily_stats.inboxId', '=', 'inbox.id')
          .on('inbox_daily_stats.date', '>=', today),
      )
      .leftJoin('inbox_issue', (join) =>
        join
          .onRef('inbox_issue.inboxId', '=', 'inbox.id')
          .on('inbox_issue.resolvedAt', 'is', null),
      )
      .where('inbox.organizationId', '=', organizationId)
      .select([
        'inbox.id',
        'inbox.organizationId',
        'inbox.serverId',
        'inbox.domainId',
        sql<string | null>`null`.as('clientId'),
        'inbox.email',
        'inbox.displayName',
        'inbox.status',
        'inbox.warmupConfig',
        'inbox.sendingLimits',
        'inbox.stats',
        'inbox.createdAt',
        'inbox.updatedAt',
        'server.name as serverName',
        'domain.name as domainName',
        sql<string | null>`null`.as('clientName'),
      ])
      .select((eb) => [
        eb.fn
          .coalesce(eb.ref('inbox_daily_stats.sentCount'), eb.lit(0))
          .as('dailySent'),
        eb.fn.max(eb.ref('inbox_issue.severity')).as('highestIssueSeverity'),
        eb.fn.max(eb.ref('inbox_issue.message')).as('issueMessage'),
        sql<boolean>`coalesce(bool_or("inbox_issue"."severity" in ('error', 'critical')), false)`.as(
          'hasImpairingIssue',
        ),
        sql<Date | null>`max("inbox_issue"."createdAt")`.as('lastIssueAt'),
      ])
      .groupBy([
        'inbox.id',
        'inbox.organizationId',
        'inbox.serverId',
        'inbox.domainId',
        'inbox.email',
        'inbox.displayName',
        'inbox.status',
        'inbox.warmupConfig',
        'inbox.sendingLimits',
        'inbox.stats',
        'inbox.createdAt',
        'inbox.updatedAt',
        'server.name',
        'domain.name',
        'inbox_daily_stats.sentCount',
      ])
      .orderBy('inbox.createdAt', 'desc')
      .execute()) as MailboxStatsRow[]
  }

  // Fetch latest warmup_stats inboxRate per inbox in one query
  const inboxIds = inboxes.map((i) => i.id)
  const [latestWarmupStats, deliverabilitySignalsByInboxId] = await Promise.all(
    [
      inboxIds.length > 0
        ? db
            .selectFrom('warmup_stats as ws')
            .innerJoin(
              db
                .selectFrom('warmup_stats')
                .select((eb) => ['inboxId', eb.fn.max('date').as('maxDate')])
                .where('inboxId', 'in', inboxIds)
                .groupBy('inboxId')
                .as('latest'),
              (join) =>
                join
                  .onRef('ws.inboxId', '=', 'latest.inboxId')
                  .onRef('ws.date', '=', 'latest.maxDate'),
            )
            .select(['ws.inboxId', 'ws.inboxRate'])
            .execute()
        : Promise.resolve([]),
      getMailboxDeliverabilitySignals(organizationId, inboxIds),
    ],
  )

  const warmupRateByInboxId = new Map(
    latestWarmupStats.map((s) => [s.inboxId, s.inboxRate]),
  )

  return inboxes.map((inbox) => {
    const warmupConfig = inbox.warmupConfig as {
      enabled?: boolean
      dailyTarget?: number
      currentDay?: number
      startDate?: string
      provider?: string
      smartleadAccountId?: number
    } | null
    const sendingLimits = inbox.sendingLimits as { dailyLimit?: number } | null
    const stats = parseJsonObject(inbox.stats)
    const smartlead = parseJsonObject(stats.smartlead)
    const smartleadSync = parseJsonObject(smartlead.sync)
    const smartleadMissing =
      smartlead.liveAccountMissing === true ||
      smartleadSync.status === 'not_found'
    const connectionHealth = parseJsonObject(stats.connectionHealth)
    const connectionCheckedAt =
      typeof connectionHealth.checkedAt === 'string'
        ? connectionHealth.checkedAt
        : undefined
    const smtpHealth = parseConnectionProbe(connectionHealth.smtp)
    const imapHealth = parseConnectionProbe(connectionHealth.imap)
    const deliverabilitySignals = deliverabilitySignalsByInboxId.get(inbox.id)
    const deliveryImpairment = buildDeliveryImpairment({
      signals: deliverabilitySignals,
      smtpHealth,
      imapHealth,
      hasImpairingIssue: Boolean(inbox.hasImpairingIssue),
      issueMessage: inbox.issueMessage,
    })
    const failedProbeCheckedAt =
      isProbeFailure(smtpHealth) || isProbeFailure(imapHealth)
        ? connectionCheckedAt
        : undefined
    const smartleadDailySent = toFiniteNumber(smartlead.dailySentCount)
    const smartleadDailyLimit = toFiniteNumber(smartlead.messagePerDay)
    const smartleadWarmupReputation = toFiniteNumber(smartlead.warmupReputation)
    const smartleadWarmupStatus =
      typeof smartlead.warmupStatus === 'string'
        ? smartlead.warmupStatus
        : undefined
    const hasSmartleadSnapshot =
      Boolean(smartlead.accountId) && !smartleadMissing

    // Use real warmup stats inboxRate when available; null means no data yet
    const rawRate = warmupRateByInboxId.get(inbox.id)
    const warmupReputation =
      hasSmartleadSnapshot && smartleadWarmupReputation != null
        ? smartleadWarmupReputation
        : warmupConfig?.enabled && rawRate != null
          ? Number(rawRate)
          : null

    return {
      id: inbox.id,
      organizationId: inbox.organizationId,
      serverId: inbox.serverId,
      domainId: inbox.domainId,
      clientId: inbox.clientId,
      email: inbox.email,
      displayName: inbox.displayName,
      status: inbox.status,
      warmupConfig: warmupConfig,
      createdAt: inbox.createdAt,
      updatedAt: inbox.updatedAt,
      serverName: inbox.serverName,
      domainName: inbox.domainName,
      clientName: inbox.clientName as string | undefined,
      dailySent: smartleadDailySent ?? (Number(inbox.dailySent) || 0),
      dailyLimit: smartleadDailyLimit ?? sendingLimits?.dailyLimit ?? 100,
      warmupEnabled: smartleadMissing
        ? false
        : hasSmartleadSnapshot && smartleadWarmupStatus
          ? smartleadWarmupStatus === 'ACTIVE'
          : (warmupConfig?.enabled ?? false),
      warmupReputation,
      hasIssue: !!inbox.highestIssueSeverity,
      issueSeverity: inbox.highestIssueSeverity as
        | 'info'
        | 'warning'
        | 'error'
        | 'critical'
        | undefined,
      issueMessage: inbox.issueMessage as string | undefined,
      smartleadAccountId: smartleadMissing
        ? null
        : (toFiniteNumber(smartlead.accountId) ??
          warmupConfig?.smartleadAccountId),
      smartleadLastSyncedAt:
        typeof smartlead.lastSyncedAt === 'string'
          ? smartlead.lastSyncedAt
          : undefined,
      smartleadSyncStatus:
        typeof smartleadSync.status === 'string'
          ? smartleadSync.status
          : undefined,
      smartleadSyncSource:
        typeof smartleadSync.source === 'string'
          ? smartleadSync.source
          : undefined,
      smartleadSyncStartedAt:
        typeof smartleadSync.startedAt === 'string'
          ? smartleadSync.startedAt
          : undefined,
      smartleadSyncCompletedAt:
        typeof smartleadSync.completedAt === 'string'
          ? smartleadSync.completedAt
          : undefined,
      smartleadSyncError:
        typeof smartleadSync.error === 'string'
          ? smartleadSync.error
          : undefined,
      smartleadCampaignCount: toFiniteNumber(smartlead.campaignCount),
      smartleadSmtpSuccess:
        typeof smartlead.smtpSuccess === 'boolean'
          ? smartlead.smtpSuccess
          : null,
      smartleadImapSuccess:
        typeof smartlead.imapSuccess === 'boolean'
          ? smartlead.imapSuccess
          : null,
      smartleadWarmupStatus,
      smtpHealth,
      imapHealth,
      connectionLastCheckedAt: connectionCheckedAt,
      recentBounceCount: deliverabilitySignals?.recentBounceCount ?? 0,
      recentMailDaemonCount: deliverabilitySignals?.recentMailDaemonCount ?? 0,
      lastBounceAt: toIsoDate(deliverabilitySignals?.lastBounceAt),
      lastBounceCode: deliverabilitySignals?.lastBounceCode ?? undefined,
      lastBounceMessage: deliverabilitySignals?.lastBounceMessage ?? undefined,
      lastMailDaemonAt: toIsoDate(deliverabilitySignals?.lastMailDaemonAt),
      lastMailDaemonFromAddress:
        deliverabilitySignals?.lastMailDaemonFromAddress ?? undefined,
      lastMailDaemonSubject:
        deliverabilitySignals?.lastMailDaemonSubject ?? undefined,
      lastMailDaemonPreview:
        deliverabilitySignals?.lastMailDaemonPreview ?? undefined,
      deliveryImpaired: deliveryImpairment.impaired,
      deliveryImpairmentReason: deliveryImpairment.reason,
      deliveryLastSignalAt: latestIsoDate(
        deliverabilitySignals?.lastMailDaemonAt,
        deliverabilitySignals?.lastBounceAt,
        inbox.hasImpairingIssue ? inbox.lastIssueAt : undefined,
        failedProbeCheckedAt,
      ),
    }
  })
}

// Get overview stats for mailboxes page header
export const getMailboxesOverviewStats = async (
  organizationId: string,
  clientId?: string,
) => {
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  let inboxes: DBInbox[]

  try {
    inboxes = clientId
      ? await db
          .selectFrom('inbox')
          .where('organizationId', '=', organizationId)
          .where('clientId', '=', clientId)
          .selectAll()
          .execute()
      : await findAll(organizationId)
  } catch (error) {
    if (!isLegacyClientSchemaError(error)) {
      throw error
    }
    inboxes = await findAll(organizationId)
  }

  let warmupEnabled = 0
  const warmupInboxIds: string[] = []
  let smartleadSynced = 0
  let smartleadFailed = 0
  let smartleadQueued = 0
  let smartleadSyncing = 0
  let smartleadUnscanned = 0
  // Per-inbox presence against live Smartlead. These are counted row by row so
  // they stay correct under any client filter and while a sync is mid-run.
  let smartleadMatched = 0
  let smartleadMissing = 0
  let smartleadPresenceChecked = 0
  let smartleadLastCheckedAt: string | null = null
  // Scope-level numbers (live total, Smartlead-only) come from the newest
  // reconciliation snapshot per Smartlead sync scope. Inboxes in one scope can
  // briefly carry snapshots from two runs (presence check, then the queued
  // per-account sync), so keep only the newest per scope rather than summing
  // every distinct snapshot.
  const smartleadReconciliationByScope = new Map<
    string,
    {
      checkedAt: string
      smartleadLiveTotal: number
      externalOnly: number
    }
  >()

  const laterIso = (a: string | null, b: string) =>
    !a || new Date(b).getTime() > new Date(a).getTime() ? b : a

  inboxes.forEach((inbox) => {
    const config = inbox.warmupConfig as {
      enabled?: boolean
    } | null
    if (config?.enabled) {
      warmupEnabled++
      warmupInboxIds.push(inbox.id)
    }

    const stats = parseJsonObject(inbox.stats)
    const smartlead = parseJsonObject(stats.smartlead)
    const smartleadSync = parseJsonObject(smartlead.sync)
    const syncStatus =
      typeof smartleadSync.status === 'string' ? smartleadSync.status : null

    if (syncStatus === 'synced') {
      smartleadSynced++
    } else if (syncStatus === 'failed') {
      smartleadFailed++
    } else if (syncStatus === 'queued') {
      smartleadQueued++
    } else if (syncStatus === 'syncing') {
      smartleadSyncing++
    } else if (syncStatus !== 'not_found') {
      smartleadUnscanned++
    }

    const liveAccountMissing = smartlead.liveAccountMissing
    const presenceCheckedAt =
      typeof smartlead.lastPresenceCheckedAt === 'string'
        ? smartlead.lastPresenceCheckedAt
        : null
    if (liveAccountMissing === true || syncStatus === 'not_found') {
      smartleadMissing++
      smartleadPresenceChecked++
    } else if (
      liveAccountMissing === false ||
      (liveAccountMissing === undefined &&
        Boolean(smartlead.accountId) &&
        ['synced', 'queued', 'syncing', 'failed'].includes(syncStatus ?? ''))
    ) {
      smartleadMatched++
      smartleadPresenceChecked++
    }
    if (presenceCheckedAt) {
      smartleadLastCheckedAt = laterIso(
        smartleadLastCheckedAt,
        presenceCheckedAt,
      )
    }

    const reconciliation = parseJsonObject(smartlead.reconciliation)
    const checkedAt =
      typeof reconciliation.checkedAt === 'string'
        ? reconciliation.checkedAt
        : null
    const reconciliationLiveTotal = toFiniteNumber(
      reconciliation.smartleadLiveTotal,
    )
    const reconciliationExternalOnly = toFiniteNumber(
      reconciliation.externalOnly,
    )

    if (
      checkedAt &&
      reconciliationLiveTotal != null &&
      reconciliationExternalOnly != null
    ) {
      const scopeKey =
        typeof reconciliation.scopeClientId === 'string'
          ? reconciliation.scopeClientId
          : reconciliation.scopeClientId === null
            ? 'workspace'
            : inbox.clientId
              ? `legacy:${inbox.clientId}`
              : 'workspace'
      const existing = smartleadReconciliationByScope.get(scopeKey)
      if (
        !existing ||
        new Date(checkedAt).getTime() > new Date(existing.checkedAt).getTime()
      ) {
        smartleadReconciliationByScope.set(scopeKey, {
          checkedAt,
          smartleadLiveTotal: reconciliationLiveTotal,
          externalOnly: reconciliationExternalOnly,
        })
      }
      smartleadLastCheckedAt = laterIso(smartleadLastCheckedAt, checkedAt)
    }
  })

  const smartleadReconciliations = Array.from(
    smartleadReconciliationByScope.values(),
  )
  const smartleadLiveTotal =
    smartleadReconciliations.length > 0
      ? smartleadReconciliations.reduce(
          (sum, reconciliation) => sum + reconciliation.smartleadLiveTotal,
          0,
        )
      : null
  const smartleadExternalOnly =
    smartleadReconciliations.length > 0
      ? smartleadReconciliations.reduce(
          (sum, reconciliation) => sum + reconciliation.externalOnly,
          0,
        )
      : null

  // Count inboxes with active issues
  let issueCount

  try {
    issueCount = await db
      .selectFrom('inbox_issue')
      .innerJoin('inbox', 'inbox.id', 'inbox_issue.inboxId')
      .where('inbox_issue.organizationId', '=', organizationId)
      .where('inbox_issue.resolvedAt', 'is', null)
      .$if(Boolean(clientId), (qb) =>
        qb.where('inbox.clientId', '=', clientId!),
      )
      .select(
        sql<number>`count(distinct inbox_issue."inboxId")::int`.as('count'),
      )
      .executeTakeFirst()
  } catch (error) {
    if (!isLegacyClientSchemaError(error)) {
      throw error
    }
    issueCount = await db
      .selectFrom('inbox_issue')
      .innerJoin('inbox', 'inbox.id', 'inbox_issue.inboxId')
      .where('inbox_issue.organizationId', '=', organizationId)
      .where('inbox_issue.resolvedAt', 'is', null)
      .select(
        sql<number>`count(distinct inbox_issue."inboxId")::int`.as('count'),
      )
      .executeTakeFirst()
  }

  // Get total sent today
  let todayStats

  try {
    todayStats = await db
      .selectFrom('inbox_daily_stats')
      .innerJoin('inbox', 'inbox_daily_stats.inboxId', 'inbox.id')
      .where('inbox.organizationId', '=', organizationId)
      .$if(Boolean(clientId), (qb) =>
        qb.where('inbox.clientId', '=', clientId!),
      )
      .where('inbox_daily_stats.date', '>=', today)
      .select((eb) => eb.fn.sum('inbox_daily_stats.sentCount').as('totalSent'))
      .executeTakeFirst()
  } catch (error) {
    if (!isLegacyClientSchemaError(error)) {
      throw error
    }
    todayStats = await db
      .selectFrom('inbox_daily_stats')
      .innerJoin('inbox', 'inbox_daily_stats.inboxId', 'inbox.id')
      .where('inbox.organizationId', '=', organizationId)
      .where('inbox_daily_stats.date', '>=', today)
      .select((eb) => eb.fn.sum('inbox_daily_stats.sentCount').as('totalSent'))
      .executeTakeFirst()
  }

  // Average warmup reputation from real warmup_stats inboxRate (only warm-up enabled inboxes with data)
  let avgWarmupReputation: number | null = null
  if (warmupInboxIds.length > 0) {
    const latestRates = await db
      .selectFrom('warmup_stats as ws')
      .innerJoin(
        db
          .selectFrom('warmup_stats')
          .select((eb) => ['inboxId', eb.fn.max('date').as('maxDate')])
          .where('inboxId', 'in', warmupInboxIds)
          .groupBy('inboxId')
          .as('latest'),
        (join) =>
          join
            .onRef('ws.inboxId', '=', 'latest.inboxId')
            .onRef('ws.date', '=', 'latest.maxDate'),
      )
      .select(['ws.inboxRate'])
      .execute()

    if (latestRates.length > 0) {
      const sum = latestRates.reduce((acc, r) => acc + Number(r.inboxRate), 0)
      avgWarmupReputation = Math.round(sum / latestRates.length)
    }
  }

  return {
    totalMailboxes: inboxes.length,
    activeMailboxes: inboxes.filter((i) => i.status === 'active').length,
    warmupEnabled,
    withIssues: Number(issueCount?.count ?? 0),
    totalSentToday: Number(todayStats?.totalSent ?? 0),
    avgWarmupReputation,
    smartleadLiveTotal,
    smartleadMatched: smartleadPresenceChecked > 0 ? smartleadMatched : null,
    smartleadMissing,
    smartleadExternalOnly,
    smartleadSynced,
    smartleadFailed,
    smartleadQueued,
    smartleadSyncing,
    smartleadUnscanned,
    smartleadLastCheckedAt,
  }
}

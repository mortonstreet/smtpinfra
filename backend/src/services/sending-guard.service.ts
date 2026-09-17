import { db } from '@/lib/db'
import { sql } from 'kysely'
import logger from '@/lib/logger'

/**
 * Bounce-rate circuit breaker.
 *
 * Audited 2026-09-16: Gmail was rejecting 34% of outbound as unsolicited mail
 * for five weeks and nothing stopped sending, because every bounce counter in
 * the product read zero. This evaluates the real rate from `bounce_log` and
 * blocks a mailbox, domain or IP that has gone bad.
 *
 * Deliberately evaluated at three levels: a burned IP takes every mailbox and
 * domain on it down with it, and pausing individual mailboxes would keep the
 * IP sending from the remaining ones.
 */
export type GuardScope = 'inbox' | 'domain' | 'ip' | 'auth'

export interface GuardVerdict {
  allowed: boolean
  scope: GuardScope | null
  /** Bounce rate that triggered the block, as a percentage. */
  bounceRate: number
  sends: number
  bounces: number
  reason: string | null
}

/** Sends required in the window before a rate is trustworthy. */
const MIN_SENDS = 50

/** Block above this bounce rate. Healthy cold outbound sits under 2%. */
const BLOCK_RATE = 10

const WINDOW_HOURS = 24

/**
 * Refuse to send from a domain whose published authentication is broken.
 *
 * A domain with an unusable DKIM key still signs every message and fails
 * verification at every receiver, which reads as spoofing and costs more
 * reputation per message than not sending at all. Checked from the most
 * recent `domain_health` row, which the 6-hourly DNS sweep refreshes.
 */
const checkAuthHealth = async (
  organizationId: string,
  inboxId: string,
): Promise<GuardVerdict | null> => {
  const row = await sql<{ domainName: string; authStatus: unknown }>`
    select d."name" as "domainName", dh."authStatus" as "authStatus"
    from "inbox" i
    join "domain" d on d."id" = i."domainId"
    join lateral (
      select "authStatus" from "domain_health"
      where "domainId" = d."id"
      order by "checkedAt" desc
      limit 1
    ) dh on true
    where i."id" = ${inboxId} and i."organizationId" = ${organizationId}
  `.execute(db)

  const auth = row.rows[0]?.authStatus as
    | Record<string, { valid?: boolean; issues?: string[] } | undefined>
    | undefined
  if (!auth) return null

  const broken = (['spf', 'dkim', 'dmarc'] as const).filter(
    (k) => auth[k]?.valid === false,
  )
  if (broken.length === 0) return null

  const detail = broken
    .map(
      (k) => `${k.toUpperCase()} (${auth[k]?.issues?.[0] ?? 'not verified'})`,
    )
    .join(', ')

  const verdict: GuardVerdict = {
    allowed: false,
    scope: 'auth',
    bounceRate: 0,
    sends: 0,
    bounces: 0,
    reason: `${row.rows[0].domainName} is publishing broken authentication records: ${detail}. Sending would fail verification at the receiver and damage reputation further.`,
  }

  logger.warn(
    { organizationId, inboxId, domain: row.rows[0].domainName, broken },
    'Sending blocked by authentication guard',
  )

  return verdict
}

const ALLOWED: GuardVerdict = {
  allowed: true,
  scope: null,
  bounceRate: 0,
  sends: 0,
  bounces: 0,
  reason: null,
}

interface RateRow {
  sends: number
  bounces: number
}

/**
 * Sends come from `inbound_email` (the mirrored copy of what actually left the
 * server) rather than the `email` table, because sending runs through Smartlead
 * and `email` is not populated on this deployment.
 */
const getRate = async (
  organizationId: string,
  scope: GuardScope,
  inboxId: string,
): Promise<RateRow> => {
  const since = new Date(Date.now() - WINDOW_HOURS * 60 * 60 * 1000)

  const scopeFilter =
    scope === 'inbox'
      ? sql`i."id" = ${inboxId}`
      : scope === 'domain'
        ? sql`i."domainId" = (select "domainId" from "inbox" where "id" = ${inboxId})`
        : sql`i."serverId" = (select "serverId" from "inbox" where "id" = ${inboxId})`

  const result = await sql<RateRow>`
    select
      (select count(*)::int from "inbound_email" e
        join "inbox" i on i."id" = e."inboxId"
        where e."organizationId" = ${organizationId}
          and e."direction" = 'outbound'
          and e."receivedAt" >= ${since}
          and ${scopeFilter}) as "sends",
      (select count(*)::int from "bounce_log" b
        join "inbox" i on i."id" = b."inboxId"
        where b."organizationId" = ${organizationId}
          and b."createdAt" >= ${since}
          and ${scopeFilter}) as "bounces"
  `.execute(db)

  return result.rows[0] ?? { sends: 0, bounces: 0 }
}

/**
 * Whether this mailbox may send right now.
 *
 * Checked widest-first so the verdict names the real culprit: being told "the
 * IP is burned" is actionable, "this mailbox is bouncing" is not when all 360
 * of them are.
 */
export const canSendFromInbox = async (
  organizationId: string,
  inboxId: string,
): Promise<GuardVerdict> => {
  const authVerdict = await checkAuthHealth(organizationId, inboxId)
  if (authVerdict) return authVerdict

  for (const scope of ['ip', 'domain', 'inbox'] as const) {
    const { sends, bounces } = await getRate(organizationId, scope, inboxId)

    if (sends < MIN_SENDS) continue

    const bounceRate = Math.round((bounces / sends) * 1000) / 10
    if (bounceRate < BLOCK_RATE) continue

    const verdict: GuardVerdict = {
      allowed: false,
      scope,
      bounceRate,
      sends,
      bounces,
      reason: `${bounceRate}% of the last ${sends} sends from this ${scope} bounced in ${WINDOW_HOURS}h (limit ${BLOCK_RATE}%). Sending is paused to stop further reputation damage.`,
    }

    logger.warn(
      { organizationId, inboxId, ...verdict },
      'Sending blocked by bounce-rate circuit breaker',
    )

    return verdict
  }

  return ALLOWED
}

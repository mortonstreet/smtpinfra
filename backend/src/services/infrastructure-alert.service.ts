import { db } from '@/lib/db'
import { sql } from 'kysely'

/**
 * Infrastructure alerts surfaced on login.
 *
 * The reason this exists: on 2026-09-16 Gmail was rejecting 34% of outbound
 * while Smartlead's dashboard reported ~0% bounce, because Smartlead only sees
 * its SMTP handoff to our own relay and the rejection arrives ~4.8h later as a
 * DSN it never reads. Nothing in this product showed the gap either, so the
 * estate degraded for five weeks unnoticed.
 *
 * Every alert here is computed from DSNs we actually received, so it is
 * deliberately the counter-signal to whatever the sequencer claims.
 */

export type AlertSeverity = 'critical' | 'warning' | 'info'

export interface InfrastructureAlert {
  id: string
  severity: AlertSeverity
  title: string
  /** One line, written to be read on a modal at 6am. */
  detail: string
  /** The number that triggered it, for the badge. */
  metric: string
  /** Where to go to act on it. */
  href?: string
  /** Bumped when the underlying advice changes, so a dismissal expires. */
  signature: string
}

export interface InfrastructureAlertReport {
  checkedAt: string
  windowHours: number
  alerts: InfrastructureAlert[]
  /** Highest severity present, for the modal's tone. */
  worst: AlertSeverity | null
  /** What the sequencer would tell you, next to what actually happened. */
  reconciliation: {
    sends: number
    bounces: number
    bounceRatePct: number
    /** Bounces the sending platform cannot see, because they arrive as DSNs. */
    invisibleToSequencer: number
  }
}

const WINDOW_HOURS = 24

/** A single provider rejecting this many in a day is an infrastructure event. */
const PROVIDER_BOUNCE_THRESHOLD = 25

/** Healthy cold outbound sits under 2%. */
const BOUNCE_RATE_WARNING = 5
const BOUNCE_RATE_CRITICAL = 10

interface ScopeRow {
  receiver: string | null
  scope: string | null
  n: number
}

export const getInfrastructureAlerts = async (
  organizationId: string,
  windowHours: number = WINDOW_HOURS,
): Promise<InfrastructureAlertReport> => {
  const since = new Date(Date.now() - windowHours * 60 * 60 * 1000)

  const [volume, byScope, authBroken, blockedIps] = await Promise.all([
    sql<{ sends: number; bounces: number }>`
      select
        (select count(*)::int from "inbound_email"
          where "organizationId" = ${organizationId}
            and "direction" = 'outbound' and "receivedAt" >= ${since}) as "sends",
        (select count(*)::int from "bounce_log"
          where "organizationId" = ${organizationId}
            and "createdAt" >= ${since}) as "bounces"
    `.execute(db),

    // metadata.receiver / metadata.reason are written by the bounce pipeline.
    sql<ScopeRow>`
      select
        "metadata"->>'receiver' as "receiver",
        "metadata"->>'reason'   as "scope",
        count(*)::int           as "n"
      from "bounce_log"
      where "organizationId" = ${organizationId} and "createdAt" >= ${since}
      group by 1, 2
      order by "n" desc
    `.execute(db),

    sql<{ name: string }>`
      select d."name"
      from "domain" d
      join lateral (
        select "authStatus" from "domain_health"
        where "domainId" = d."id" order by "checkedAt" desc limit 1
      ) dh on true
      where d."organizationId" = ${organizationId}
        and (
          (dh."authStatus"->'dkim'->>'valid')  = 'false' or
          (dh."authStatus"->'spf'->>'valid')   = 'false' or
          (dh."authStatus"->'dmarc'->>'valid') = 'false'
        )
    `.execute(db),

    sql<{ address: string; status: string }>`
      select "address", "status" from "ip_address"
      where "organizationId" = ${organizationId} and "status" = 'blacklisted'
    `.execute(db),
  ])

  const sends = Number(volume.rows[0]?.sends ?? 0)
  const bounces = Number(volume.rows[0]?.bounces ?? 0)
  const bounceRatePct =
    sends > 0 ? Math.round((bounces / sends) * 1000) / 10 : 0

  const alerts: InfrastructureAlert[] = []

  // 1. Per-provider rejection spikes. This is the alert the user asked for:
  //    "we just had 30 Google server bounces".
  const byReceiver = new Map<string, number>()
  for (const row of byScope.rows) {
    const receiver = row.receiver ?? 'Other providers'
    byReceiver.set(receiver, (byReceiver.get(receiver) ?? 0) + Number(row.n))
  }

  for (const [receiver, count] of [...byReceiver].sort((a, b) => b[1] - a[1])) {
    if (count < PROVIDER_BOUNCE_THRESHOLD) continue

    const scopes = byScope.rows.filter(
      (r) => (r.receiver ?? 'Other providers') === receiver,
    )
    const dominant = scopes[0]?.scope ?? 'unknown'
    const reasonText =
      dominant === 'spam_block'
        ? 'rejecting mail as unsolicited — this is a reputation verdict, not a bad address'
        : dominant === 'blocklisted'
          ? 'rejecting mail because the sending IP is on a blocklist'
          : dominant === 'rate_limited'
            ? 'throttling us'
            : dominant === 'bad_address'
              ? 'reporting unknown recipients — a list quality problem'
              : 'rejecting mail'

    alerts.push({
      id: `provider-bounces-${receiver.toLowerCase().replace(/\W+/g, '-')}`,
      severity: count >= PROVIDER_BOUNCE_THRESHOLD * 4 ? 'critical' : 'warning',
      title: `${receiver} rejected ${count} messages in the last ${windowHours}h`,
      detail: `${receiver} is ${reasonText}. Your sending platform will not show these — it only sees the handoff to your own relay, and these rejections arrive hours later as delivery notices.`,
      metric: `${count} rejected`,
      href: '/dashboard/reputation',
      signature: `${receiver}:${Math.floor(count / 25)}`,
    })
  }

  // 2. Overall bounce rate.
  if (sends > 50 && bounceRatePct >= BOUNCE_RATE_WARNING) {
    alerts.push({
      id: 'bounce-rate',
      severity: bounceRatePct >= BOUNCE_RATE_CRITICAL ? 'critical' : 'warning',
      title: `Bounce rate is ${bounceRatePct}% over the last ${windowHours}h`,
      detail: `${bounces} of ${sends} messages were rejected. Healthy cold outbound sits under 2%. Sustained rates above 10% cost sending reputation faster than the volume is worth.`,
      metric: `${bounceRatePct}%`,
      href: '/dashboard/reputation',
      signature: `rate:${Math.floor(bounceRatePct / 5)}`,
    })
  }

  // 3. Domains publishing broken authentication.
  if (authBroken.rows.length > 0) {
    const names = authBroken.rows.map((r) => r.name)
    alerts.push({
      id: 'auth-broken',
      severity: 'critical',
      title: `${names.length} domain${names.length === 1 ? '' : 's'} publishing broken authentication`,
      detail: `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''} fail SPF, DKIM or DMARC. Mail from these still gets signed, fails verification at the receiver, and reads as spoofed.`,
      metric: `${names.length} domain${names.length === 1 ? '' : 's'}`,
      href: '/dashboard/domains',
      signature: `auth:${names.length}`,
    })
  }

  // 4. Blacklisted IPs.
  if (blockedIps.rows.length > 0) {
    alerts.push({
      id: 'ip-blacklisted',
      severity: 'critical',
      title: `${blockedIps.rows.length} sending IP${blockedIps.rows.length === 1 ? ' is' : 's are'} blacklisted`,
      detail: `${blockedIps.rows.map((r) => r.address).join(', ')} appear on one or more blocklists. Delivery will keep degrading until delisted.`,
      metric: blockedIps.rows.map((r) => r.address).join(', '),
      href: '/dashboard/reputation',
      signature: `rbl:${blockedIps.rows.length}`,
    })
  }

  const order: Record<AlertSeverity, number> = {
    critical: 0,
    warning: 1,
    info: 2,
  }
  alerts.sort((a, b) => order[a.severity] - order[b.severity])

  return {
    checkedAt: new Date().toISOString(),
    windowHours,
    alerts,
    worst: alerts[0]?.severity ?? null,
    reconciliation: {
      sends,
      bounces,
      bounceRatePct,
      // Every DSN-based bounce is invisible to the sequencer by construction.
      invisibleToSequencer: bounces,
    },
  }
}

/**
 * Persist a daily snapshot into `deliverability_signal`.
 *
 * The live alert query only looks back 24h, which answers "is it bad now" but
 * not "is it getting better". Writing the rollup gives the trend line that
 * tells you whether a remediation actually worked — the thing that was missing
 * while the estate degraded from 1.8% to 25% bounce over five weeks.
 */
export const recordDeliverabilitySnapshot = async (
  organizationId: string,
): Promise<{ metrics: number }> => {
  const report = await getInfrastructureAlerts(organizationId, 24)
  const occurredAt = new Date()

  const rows: {
    id: string
    organizationId: string
    source: string
    metric: string
    value: number
    dimensions: Record<string, unknown>
    occurredAt: Date
  }[] = [
    {
      id: crypto.randomUUID(),
      organizationId,
      source: 'imap',
      metric: 'bounce_rate',
      value: report.reconciliation.bounceRatePct,
      dimensions: {
        sends: report.reconciliation.sends,
        bounces: report.reconciliation.bounces,
        windowHours: report.windowHours,
      },
      occurredAt,
    },
  ]

  // Per-provider rejection counts, so a Google-specific regression is visible
  // separately from overall volume.
  const byReceiver = await sql<{
    receiver: string | null
    reason: string | null
    n: number
  }>`
    select "metadata"->>'receiver' as "receiver",
           "metadata"->>'reason'   as "reason",
           count(*)::int           as "n"
    from "bounce_log"
    where "organizationId" = ${organizationId}
      and "createdAt" >= ${new Date(Date.now() - 24 * 60 * 60 * 1000)}
    group by 1, 2
  `.execute(db)

  for (const row of byReceiver.rows) {
    rows.push({
      id: crypto.randomUUID(),
      organizationId,
      source: 'imap',
      metric: 'provider_rejections',
      value: Number(row.n),
      dimensions: {
        receiver: row.receiver ?? 'unknown',
        reason: row.reason ?? 'unknown',
      },
      occurredAt,
    })
  }

  await db.insertInto('deliverability_signal').values(rows).execute()

  return { metrics: rows.length }
}

// ============================================
// Time series
// ============================================

export interface DeliverabilityPoint {
  /** YYYY-MM-DD, UTC. */
  date: string
  sends: number
  google: number
  microsoft: number
  other: number
  /** Each provider's rejections as a share of all mail sent that day. */
  googleRatePct: number
  microsoftRatePct: number
  otherRatePct: number
  totalRatePct: number
  /**
   * False while rejections for this day are still arriving.
   *
   * A DSN lands on average 4.8 hours after the send and can take up to five
   * days, so the newest day always undercounts - it would read as a dramatic
   * overnight improvement every morning. Unsettled points must be drawn
   * de-emphasised and excluded from any trend the user is asked to act on.
   */
  settled: boolean
}

export interface DeliverabilityTimeseries {
  /**
   * The denominator is *all* mail sent that day, not mail sent to that
   * provider. We know the recipient ESP only for messages that bounced - a
   * delivered message to a custom domain behind Google Workspace is
   * indistinguishable from one behind a self-hosted server without an MX
   * lookup per recipient. So each series reads "share of everything we sent
   * that this provider rejected", which is the number that matters for
   * reputation anyway.
   */
  denominator: 'all_sends'
  days: number
  points: DeliverabilityPoint[]
}

const PROVIDER_BUCKETS = ['Google', 'Microsoft'] as const

export const getDeliverabilityTimeseries = async (
  organizationId: string,
  days: number = 45,
): Promise<DeliverabilityTimeseries> => {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)

  const rows = await sql<{
    date: string
    sends: number
    google: number
    microsoft: number
    other: number
  }>`
    with days as (
      select generate_series(
        date_trunc('day', ${since}::timestamptz),
        date_trunc('day', now()),
        interval '1 day'
      )::date as "date"
    ),
    sends as (
      select date_trunc('day', "receivedAt")::date as "date", count(*)::int as "n"
      from "inbound_email"
      where "organizationId" = ${organizationId}
        and "direction" = 'outbound'
        and "receivedAt" >= ${since}
      group by 1
    ),
    bounces as (
      select
        date_trunc('day', "createdAt")::date as "date",
        count(*) filter (where "metadata"->>'receiver' = 'Google')::int    as "google",
        count(*) filter (where "metadata"->>'receiver' = 'Microsoft')::int as "microsoft",
        count(*) filter (where coalesce("metadata"->>'receiver', 'Other')
                               not in (${sql.join(PROVIDER_BUCKETS.map((p) => sql.lit(p)))}))::int as "other"
      from "bounce_log"
      where "organizationId" = ${organizationId} and "createdAt" >= ${since}
      group by 1
    )
    select
      to_char(d."date", 'YYYY-MM-DD') as "date",
      coalesce(s."n", 0)          as "sends",
      coalesce(b."google", 0)     as "google",
      coalesce(b."microsoft", 0)  as "microsoft",
      coalesce(b."other", 0)      as "other"
    from days d
    left join sends s   on s."date" = d."date"
    left join bounces b on b."date" = d."date"
    order by d."date"
  `.execute(db)

  const pct = (n: number, d: number) =>
    d > 0 ? Math.round((n / d) * 1000) / 10 : 0

  // Allow a full day past the send window for late DSNs before calling a day
  // settled. Anything newer is still filling in.
  const settledBefore = new Date(Date.now() - 36 * 60 * 60 * 1000)

  const points: DeliverabilityPoint[] = rows.rows.map((r) => {
    const sends = Number(r.sends)
    const google = Number(r.google)
    const microsoft = Number(r.microsoft)
    const other = Number(r.other)

    return {
      date: r.date,
      sends,
      google,
      microsoft,
      other,
      googleRatePct: pct(google, sends),
      microsoftRatePct: pct(microsoft, sends),
      otherRatePct: pct(other, sends),
      totalRatePct: pct(google + microsoft + other, sends),
      settled: new Date(`${r.date}T23:59:59Z`) < settledBefore,
    }
  })

  return { denominator: 'all_sends', days, points }
}

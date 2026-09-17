import { db } from '@/lib/db'
import { sql } from 'kysely'

/**
 * Traces rejections back to the mailboxes, domains and IPs producing them, and
 * says which layer is actually at fault.
 *
 * The question this answers: every mailbox sends from one server, so when many
 * of them bounce at once, is that the IP's reputation or a per-domain
 * configuration problem? The two look identical in an aggregate number and have
 * completely different remedies — rotating domains on a burned IP changes
 * nothing, and rebuilding an IP because one domain is misconfigured is
 * expensive and pointless.
 *
 * The discriminator is spread. If every domain on an IP fails at a similar
 * rate, the IP is the unit of failure. A genuine per-domain fault shows up as
 * an outlier well above its peers on the same IP.
 */

export type BounceLayer = 'ip' | 'domain' | 'mailbox' | 'list' | 'unclear'

export interface CulpritRow {
  id: string
  label: string
  /** Parent context: the domain for a mailbox, the IP for a domain. */
  parent: string | null
  sends: number
  bounces: number
  ratePct: number
  /** Mean rate across this row's peers on the same IP. */
  peerRatePct: number
  /** How far above its peers this row sits, in multiples. */
  excessVsPeers: number
}

export interface SampleMessage {
  id: string
  receivedAt: Date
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
  /** Where the fault sits, and why we think so. */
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

/** Below this many sends a rate is too noisy to rank on. */
const MIN_SENDS = 25

const pct = (n: number, d: number) =>
  d > 0 ? Math.round((n / d) * 1000) / 10 : 0

const mean = (v: number[]) =>
  v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : 0

const stddev = (v: number[]) => {
  if (v.length < 2) return 0
  const m = v.reduce((a, b) => a + b, 0) / v.length
  return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length)
}

interface RawRow {
  inboxId: string
  inboxEmail: string
  domainName: string
  serverIp: string
  sends: number
  bounces: number
}

/**
 * Sends and rejections per mailbox, with its domain and IP attached, so the
 * same base can be rolled up at any level.
 */
const getBase = async (
  organizationId: string,
  since: Date,
  receiver: string | null,
): Promise<RawRow[]> => {
  const receiverFilter = receiver
    ? sql`and b."metadata"->>'receiver' = ${receiver}`
    : sql``

  const result = await sql<RawRow>`
    select
      i."id"        as "inboxId",
      i."email"     as "inboxEmail",
      d."name"      as "domainName",
      s."ipAddress" as "serverIp",
      coalesce(sent."n", 0)::int    as "sends",
      coalesce(bounced."n", 0)::int as "bounces"
    from "inbox" i
    join "domain" d on d."id" = i."domainId"
    join "server" s on s."id" = i."serverId"
    left join lateral (
      select count(*)::int as "n" from "inbound_email" e
      where e."inboxId" = i."id" and e."direction" = 'outbound'
        and e."receivedAt" >= ${since}
    ) sent on true
    left join lateral (
      select count(*)::int as "n" from "bounce_log" b
      where b."inboxId" = i."id" and b."createdAt" >= ${since}
      ${receiverFilter}
    ) bounced on true
    where i."organizationId" = ${organizationId}
  `.execute(db)

  return result.rows
}

/** Roll the mailbox-level base up to any grouping, with peer comparison. */
const rollup = (
  rows: RawRow[],
  keyOf: (r: RawRow) => string,
  labelOf: (r: RawRow) => string,
  parentOf: (r: RawRow) => string | null,
): CulpritRow[] => {
  const groups = new Map<
    string,
    { label: string; parent: string | null; sends: number; bounces: number }
  >()

  for (const row of rows) {
    const key = keyOf(row)
    const g = groups.get(key) ?? {
      label: labelOf(row),
      parent: parentOf(row),
      sends: 0,
      bounces: 0,
    }
    g.sends += Number(row.sends)
    g.bounces += Number(row.bounces)
    groups.set(key, g)
  }

  const all = [...groups.entries()].map(([id, g]) => ({
    id,
    ...g,
    ratePct: pct(g.bounces, g.sends),
  }))

  return all
    .map((row) => {
      // Peers are rows sharing the same parent (same IP), excluding self.
      const peers = all.filter(
        (p) =>
          p.id !== row.id && p.parent === row.parent && p.sends >= MIN_SENDS,
      )
      const peerRatePct = mean(peers.map((p) => p.ratePct))

      return {
        id: row.id,
        label: row.label,
        parent: row.parent,
        sends: row.sends,
        bounces: row.bounces,
        ratePct: row.ratePct,
        peerRatePct,
        excessVsPeers:
          peerRatePct > 0
            ? Math.round((row.ratePct / peerRatePct) * 10) / 10
            : 0,
      }
    })
    .filter((row) => row.sends >= MIN_SENDS)
    .sort((a, b) => b.bounces - a.bounces)
}

const decideVerdict = (
  ips: CulpritRow[],
  domains: CulpritRow[],
  mailboxes: CulpritRow[],
  totals: { ratePct: number },
): BounceAttribution['verdict'] => {
  if (totals.ratePct < 2) {
    return {
      layer: 'unclear',
      confidence: 'low',
      summary: 'Rejection rate is within normal range; nothing to attribute.',
    }
  }

  const domainRates = domains.map((d) => d.ratePct)
  const spread = stddev(domainRates)
  const domainMean = mean(domainRates)
  const outliers = domains.filter((d) => d.excessVsPeers >= 2)

  // Tight clustering across many domains on one IP is the IP's signature.
  if (
    domains.length >= 5 &&
    spread < domainMean * 0.35 &&
    outliers.length === 0
  ) {
    const ip = ips[0]
    return {
      layer: 'ip',
      confidence: 'high',
      summary: `All ${domains.length} domains on ${ip?.label ?? 'this IP'} are failing at a similar rate (mean ${domainMean}%, spread ${Math.round(spread * 10) / 10}). That uniformity is an IP reputation verdict, not a per-domain fault — rotating domains onto the same IP will reproduce it exactly.`,
    }
  }

  if (outliers.length > 0) {
    const worst = outliers[0]
    return {
      layer: 'domain',
      confidence: outliers.length <= 3 ? 'high' : 'medium',
      summary: `${outliers.length} domain${outliers.length === 1 ? '' : 's'} sit well above their peers on the same IP — ${worst.label} at ${worst.ratePct}% against a ${worst.peerRatePct}% peer average (${worst.excessVsPeers}x). Check that domain's own configuration before touching the IP.`,
    }
  }

  const mailboxOutliers = mailboxes.filter((m) => m.excessVsPeers >= 3)
  if (mailboxOutliers.length > 0) {
    return {
      layer: 'mailbox',
      confidence: 'medium',
      summary: `${mailboxOutliers.length} individual mailbox${mailboxOutliers.length === 1 ? '' : 'es'} are failing far above their domain peers, which usually means a per-mailbox sending pattern or list rather than infrastructure.`,
    }
  }

  return {
    layer: 'unclear',
    confidence: 'low',
    summary: `Rejections are elevated at ${totals.ratePct}% but do not concentrate cleanly on an IP, a domain or a mailbox. Widen the window or check the message content and recipient list.`,
  }
}

export const getBounceAttribution = async (
  organizationId: string,
  options: { windowHours?: number; receiver?: string | null } = {},
): Promise<BounceAttribution> => {
  const windowHours = options.windowHours ?? 24 * 7
  const receiver = options.receiver ?? null
  const since = new Date(Date.now() - windowHours * 60 * 60 * 1000)

  const receiverFilter = receiver
    ? sql`and b."metadata"->>'receiver' = ${receiver}`
    : sql``

  const [rows, sampleResult] = await Promise.all([
    getBase(organizationId, since, receiver),
    // The actual messages, so a verdict can be checked against real evidence
    // rather than taken on trust.
    sql<SampleMessage>`
      select
        b."id"              as "id",
        b."createdAt"       as "receivedAt",
        i."email"           as "inboxEmail",
        b."recipientEmail"  as "recipient",
        b."metadata"->>'receiver' as "receiver",
        b."metadata"->>'reason'   as "reason",
        b."bounceCode"      as "code",
        b."bounceMessage"   as "diagnostic"
      from "bounce_log" b
      join "inbox" i on i."id" = b."inboxId"
      where b."organizationId" = ${organizationId}
        and b."createdAt" >= ${since}
        ${receiverFilter}
      order by b."createdAt" desc
      limit 25
    `.execute(db),
  ])

  const sends = rows.reduce((s, r) => s + Number(r.sends), 0)
  const bounces = rows.reduce((s, r) => s + Number(r.bounces), 0)

  const ips = rollup(
    rows,
    (r) => r.serverIp,
    (r) => r.serverIp,
    () => null,
  )
  const domains = rollup(
    rows,
    (r) => r.domainName,
    (r) => r.domainName,
    (r) => r.serverIp,
  )
  const mailboxes = rollup(
    rows,
    (r) => r.inboxId,
    (r) => r.inboxEmail,
    (r) => r.serverIp,
  )

  const totals = { sends, bounces, ratePct: pct(bounces, sends) }

  return {
    windowHours,
    receiver,
    totals,
    verdict: decideVerdict(ips, domains, mailboxes, totals),
    ips,
    domains: domains.slice(0, 25),
    mailboxes: mailboxes.slice(0, 25),
    samples: sampleResult.rows,
  }
}

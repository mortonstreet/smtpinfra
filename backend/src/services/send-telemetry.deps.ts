/**
 * Production wiring for `send-telemetry.service.ts`.
 */

import { randomUUID } from 'node:crypto'
import dns from 'node:dns/promises'
import { sql } from 'kysely'
import { db } from '@/lib/db'
import logger from '@/lib/logger'
import {
  classifyByDomain,
  classifyByMx,
  DEFAULT_MX_CONCURRENCY,
} from './send-telemetry.service'
import type {
  Attribution,
  ReceiverCache,
  BounceRef,
  DailyCount,
  MxResolver,
  OutboundMirror,
  ProviderDay,
  Receiver,
  SendLogRow,
  SendRef,
  SendTelemetryDeps,
} from './send-telemetry.service'

// ============================================
// MX
// ============================================

/**
 * Bounded resolver.
 *
 * The default has a 5s timeout and 4 retries, so one domain whose nameservers
 * have gone away costs twenty seconds. A backfill that classifies thousands of
 * recipient domains — many of them long dead, which is *why* they bounced —
 * spends nearly all of its wall clock waiting on exactly those. Measured: with
 * the defaults the first batch of 3,000 had written nothing after four
 * minutes.
 *
 * One try at three seconds. A domain we cannot resolve in three seconds is
 * recorded as `unknown`, which is the honest answer and the same one twenty
 * seconds of patience would have produced.
 */
const boundedResolver = new dns.Resolver({ timeout: 3000, tries: 1 })

export const nodeMxResolver: MxResolver = {
  resolve: async (domain) => {
    try {
      const records = await boundedResolver.resolveMx(domain)
      return records
        .sort((a, b) => a.priority - b.priority)
        .map((record) => record.exchange.toLowerCase())
    } catch {
      // NXDOMAIN and a timeout are both "we do not know", and the service
      // turns an empty result into `unknown` rather than `other`.
      return []
    }
  },
}

/**
 * Durable classification cache, backed by `recipient_domain`.
 *
 * Per-process caching is not enough here: recipient domains are almost
 * one-per-recipient, so a fresh process would repeat the whole backfill's DNS
 * work. Only non-`unknown` verdicts are written, so a domain whose nameservers
 * were down during one run is retried on the next rather than being stuck.
 */
export const dbReceiverCache: ReceiverCache = {
  load: async (domains) => {
    if (domains.length === 0) return new Map()
    const out = new Map<string, Receiver>()
    const chunkSize = 5000
    for (let i = 0; i < domains.length; i += chunkSize) {
      const rows = await db
        .selectFrom('recipient_domain')
        .select(['domain', 'receiver'])
        .where('domain', 'in', domains.slice(i, i + chunkSize))
        .execute()
      for (const row of rows) out.set(row.domain, row.receiver as Receiver)
    }
    return out
  },
  save: async (entries) => {
    const durable = entries.filter((entry) => entry.receiver !== 'unknown')
    if (durable.length === 0) return
    await db
      .insertInto('recipient_domain')
      .values(
        durable.map((entry) => ({
          domain: entry.domain,
          receiver: entry.receiver,
          mxHosts: [],
          resolvedAt: new Date(),
        })),
      )
      .onConflict((oc) =>
        oc.column('domain').doUpdateSet({
          receiver: (eb) => eb.ref('excluded.receiver'),
          resolvedAt: new Date(),
        }),
      )
      .execute()
  },
}

/** Caches per process, since a backfill resolves the same domains repeatedly. */
export function createCachingMxResolver(
  inner: MxResolver = nodeMxResolver,
): MxResolver {
  const cache = new Map<string, string[]>()
  return {
    resolve: async (domain) => {
      const hit = cache.get(domain)
      if (hit) return hit
      const hosts = await inner.resolve(domain)
      cache.set(domain, hosts)
      return hosts
    },
  }
}

// ============================================
// Projection source
// ============================================

/**
 * Outbound mirrors with no send-log row yet.
 *
 * `NOT EXISTS` against `email_send_log.messageId` rather than a high-water
 * mark on `receivedAt`: the IMAP worker backfills older messages when a
 * mailbox is re-synced, so a timestamp bookmark would step over them
 * permanently. This costs an index probe per row and is correct under
 * re-sync, which a bookmark is not.
 */
export async function fetchUnprojectedMirrors(
  organizationId: string,
  batchSize: number,
): Promise<OutboundMirror[]> {
  const rows = await sql<{
    id: string
    organizationId: string
    inboxId: string
    toAddress: string
    subject: string | null
    messageId: string | null
    campaignId: string | null
    receivedAt: Date
  }>`
    SELECT ie."id",
           ie."organizationId",
           ie."inboxId",
           ie."toAddress",
           ie."subject",
           ie."messageId",
           ie."campaignId",
           ie."receivedAt"
    FROM "inbound_email" ie
    WHERE ie."organizationId" = ${organizationId}
      AND ie."direction" = 'outbound'
      AND ie."messageId" IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM "email_send_log" esl
        WHERE esl."organizationId" = ie."organizationId"
          AND esl."messageId" = ie."messageId"
      )
    ORDER BY ie."receivedAt"
    LIMIT ${batchSize}
  `.execute(db)

  return rows.rows
}

export async function insertSendLogs(rows: SendLogRow[]): Promise<number> {
  if (rows.length === 0) return 0

  // `ON CONFLICT DO NOTHING` on the message id, so two overlapping runs — or a
  // retry after a partial write — cannot double-count a send. Every rate in
  // the platform divides by this table.
  const result = await db
    .insertInto('email_send_log')
    .values(
      rows.map((row) => ({
        id: randomUUID(),
        organizationId: row.organizationId,
        inboxId: row.inboxId,
        campaignId: row.campaignId,
        toEmail: row.toEmail,
        subject: row.subject,
        status: row.status,
        provider: row.provider,
        messageId: row.messageId,
        sentAt: row.sentAt,
        metadata: JSON.stringify(row.metadata),
      })),
    )
    // The `where` is not optional: the unique index is partial on
    // `messageId IS NOT NULL`, and Postgres will not infer a partial index for
    // conflict resolution unless the predicate is restated here.
    .onConflict((oc) =>
      oc
        .columns(['organizationId', 'messageId'])
        .where('messageId', 'is not', null)
        .doNothing(),
    )
    .executeTakeFirst()

  return Number(result?.numInsertedOrUpdatedRows ?? 0)
}

// ============================================
// Bounce attribution
// ============================================

export async function fetchUnattributedBounces(
  organizationId: string,
  since: Date,
): Promise<BounceRef[]> {
  const rows = await db
    .selectFrom('bounce_log')
    .select(['id', 'recipientEmail', 'createdAt', 'bounceType'])
    .where('organizationId', '=', organizationId)
    .where('emailSendLogId', 'is', null)
    .where('createdAt', '>=', since)
    .orderBy('createdAt')
    .execute()

  return rows as BounceRef[]
}

export async function fetchSendsForRecipients(
  organizationId: string,
  recipients: string[],
  since: Date,
): Promise<SendRef[]> {
  if (recipients.length === 0) return []

  const out: SendRef[] = []
  // Chunked because Postgres refuses a parameter list beyond 65,535 and a
  // ninety-day bounce set can name more recipients than that.
  const chunkSize = 5000
  for (let i = 0; i < recipients.length; i += chunkSize) {
    const chunk = recipients.slice(i, i + chunkSize)
    const rows = await db
      .selectFrom('email_send_log')
      .select(['id', 'toEmail', 'sentAt'])
      .where('organizationId', '=', organizationId)
      .where('toEmail', 'in', chunk)
      .where('sentAt', '>=', since)
      .execute()
    out.push(...(rows as SendRef[]))
  }
  return out
}

export async function linkBounces(
  attributions: Attribution[],
): Promise<number> {
  if (attributions.length === 0) return 0

  let linked = 0
  const chunkSize = 500

  for (let i = 0; i < attributions.length; i += chunkSize) {
    const chunk = attributions.slice(i, i + chunkSize)

    await db.transaction().execute(async (trx) => {
      for (const attribution of chunk) {
        await trx
          .updateTable('bounce_log')
          .set({ emailSendLogId: attribution.sendLogId })
          .where('id', '=', attribution.bounceId)
          .execute()
      }

      await trx
        .updateTable('email_send_log')
        .set({ status: 'bounced' })
        .where(
          'id',
          'in',
          chunk.map((a) => a.sendLogId),
        )
        .execute()
    })

    linked += chunk.length
  }

  return linked
}

// ============================================
// Rollup
// ============================================

export async function countDaily(
  organizationId: string,
  since: Date,
): Promise<DailyCount[]> {
  const rows = await sql<{
    date: string
    provider: string | null
    sent: string
    bounced: string
  }>`
    SELECT to_char(date_trunc('day', "sentAt"), 'YYYY-MM-DD') AS date,
           "provider",
           count(*)                                  AS sent,
           count(*) FILTER (WHERE "status" = 'bounced') AS bounced
    FROM "email_send_log"
    WHERE "organizationId" = ${organizationId}
      AND "sentAt" >= ${since}
    GROUP BY 1, 2
    ORDER BY 1, 2
  `.execute(db)

  return rows.rows.map((row) => ({
    date: row.date,
    provider: (row.provider ?? 'unknown') as Receiver,
    sent: Number(row.sent),
    bounced: Number(row.bounced),
  }))
}

export async function writeProviderDays(
  organizationId: string,
  days: ProviderDay[],
): Promise<number> {
  if (days.length === 0) return 0

  for (const day of days) {
    await db
      .insertInto('provider_deliverability')
      .values({
        id: randomUUID(),
        organizationId,
        provider: day.provider,
        date: new Date(`${day.date}T00:00:00Z`),
        sent: day.sent,
        delivered: day.delivered,
        bounced: day.bounced,
        // Opens are not measured anywhere in this platform. Left at zero
        // rather than derived from something else, because a fabricated open
        // rate is worse than an absent one.
        opened: 0,
        deliveryRate: day.deliveryRate,
      })
      .onConflict((oc) =>
        oc.columns(['organizationId', 'provider', 'date']).doUpdateSet({
          sent: day.sent,
          delivered: day.delivered,
          bounced: day.bounced,
          deliveryRate: day.deliveryRate,
        }),
      )
      .execute()
  }

  return days.length
}

/**
 * Distinct recipient domains that have never been classified.
 *
 * Pulled straight from the mirrors rather than from the send log, because the
 * whole point is to classify them *before* the projection runs.
 */
export async function fetchUnclassifiedRecipientDomains(
  organizationId: string,
  limit: number,
): Promise<string[]> {
  const rows = await sql<{ domain: string }>`
    SELECT DISTINCT lower(split_part(ie."toAddress", '@', 2)) AS domain
    FROM "inbound_email" ie
    WHERE ie."organizationId" = ${organizationId}
      AND ie."direction" = 'outbound'
      AND ie."toAddress" LIKE '%@%'
      AND NOT EXISTS (
        SELECT 1 FROM "recipient_domain" rd
        WHERE rd."domain" = lower(split_part(ie."toAddress", '@', 2))
      )
    LIMIT ${limit}
  `.execute(db)

  return rows.rows.map((row) => row.domain).filter(Boolean)
}

/**
 * Resolve and cache recipient domains, as a pass of its own.
 *
 * Classification and projection have opposite resource profiles — one is
 * thousands of DNS lookups with almost no database work, the other is bulk
 * inserts with none at all — and interleaving them is what broke the first
 * backfill: the pool could not hand out a connection for a cache write while
 * 128 lookups were in flight, and the run died on an acquire timeout 312
 * domains in. Run separately, each pass holds one resource at a time, and
 * either can be re-run after a failure without redoing the other.
 */
export async function classifyRecipientDomainsPass(
  organizationId: string,
  options: { limit?: number; concurrency?: number } = {},
): Promise<{ resolved: number; unknown: number }> {
  const limit = options.limit ?? 100_000
  // See `DEFAULT_MX_CONCURRENCY`: above 8 the resolver sheds load and live
  // domains come back `unknown`, which is worse than being slow.
  const concurrency = options.concurrency ?? DEFAULT_MX_CONCURRENCY
  const domains = await fetchUnclassifiedRecipientDomains(organizationId, limit)
  if (domains.length === 0) return { resolved: 0, unknown: 0 }

  let unknown = 0
  const pending: Array<{ domain: string; receiver: Receiver }> = []

  for (let i = 0; i < domains.length; i += concurrency) {
    const wave = domains.slice(i, i + concurrency)
    const results = await Promise.all(
      wave.map(async (domain) => {
        const consumer = classifyByDomain(`x@${domain}`)
        if (consumer) return { domain, receiver: consumer }
        try {
          const hosts = await nodeMxResolver.resolve(domain)
          return {
            domain,
            receiver: classifyByMx(hosts) ?? ('unknown' as Receiver),
          }
        } catch {
          return { domain, receiver: 'unknown' as Receiver }
        }
      }),
    )
    for (const result of results) {
      if (result.receiver === 'unknown') unknown += 1
      else pending.push(result)
    }

    // Flushed in blocks rather than per wave: one write per 20 waves keeps the
    // pool almost entirely idle while the lookups run, which is the point of
    // separating the passes.
    if (pending.length >= 1000) {
      await dbReceiverCache.save(pending.splice(0, pending.length))
    }
  }

  if (pending.length > 0) await dbReceiverCache.save(pending)

  return { resolved: domains.length - unknown, unknown }
}

/**
 * Re-label send rows whose domain has been classified since they were written.
 *
 * Projection and classification advance independently: a send can be projected
 * before its recipient domain has been resolved, and it is then stored as
 * `unknown`. Because the projection skips mirrors that already have a row, it
 * would never revisit them — the row would stay `unknown` permanently even
 * though the answer arrived minutes later.
 *
 * That is not hypothetical. A run that died partway left 1,910 rows written
 * against a cache holding only 357 domains, and 80% of them were `unknown`
 * while the correct classification for those very domains landed shortly
 * after.
 *
 * Only `unknown` rows are touched, so a real classification is never
 * overwritten by a later, worse one.
 */
export async function reclassifyUnknownSends(
  organizationId: string,
): Promise<number> {
  const result = await sql<{ count: string }>`
    WITH updated AS (
      UPDATE "email_send_log" esl
      SET "provider" = rd."receiver"
      FROM "recipient_domain" rd
      WHERE esl."organizationId" = ${organizationId}
        AND (esl."provider" IS NULL OR esl."provider" = 'unknown')
        AND rd."domain" = lower(split_part(esl."toEmail", '@', 2))
        AND rd."receiver" <> 'unknown'
      RETURNING 1
    )
    SELECT count(*)::text AS count FROM updated
  `.execute(db)

  return Number(result.rows[0]?.count ?? 0)
}

// ============================================
// Assembly
// ============================================

export function createSendTelemetryDeps(): SendTelemetryDeps {
  return {
    fetchUnprojectedMirrors,
    insertSendLogs,
    fetchUnattributedBounces,
    fetchSendsForRecipients,
    linkBounces,
    reclassifyUnknownSends,
    countDaily,
    writeProviderDays,
    mx: createCachingMxResolver(),
    receiverCache: dbReceiverCache,
    now: () => new Date(),
    log: (level, message, meta) => logger[level](meta ?? {}, message),
  }
}

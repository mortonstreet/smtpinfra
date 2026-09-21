/**
 * Backfills historical bounces.
 *
 * Every delivery status notification that arrived before the bounce pipeline
 * existed is still sitting in `inbound_email`, unparsed and unread. This walks
 * that history, writes `bounce_log`, flips the originating sends to `bounced`,
 * suppresses genuinely dead addresses, and marks the DSNs read so they stop
 * inflating the unread inbox.
 *
 * Usage:
 *   pnpm --filter backend cli:backfill-bounces -- --dry-run
 *   pnpm --filter backend cli:backfill-bounces -- --days=90
 *   pnpm --filter backend cli:backfill-bounces -- --days=90 --apply
 */
import { db } from '@/lib/db'
import { sql } from 'kysely'
import {
  isBounceMessage,
  parseBounce,
  shouldSuppressRecipient,
  type BounceReason,
} from '@/services/bounce-classification.service'
import { withId } from '@/repositories/utils'
import logger from '@/lib/logger'

const BATCH_SIZE = 1000

const args = process.argv.slice(2)
const apply = args.includes('--apply')
const days = Number(
  args.find((a) => a.startsWith('--days='))?.split('=')[1] ?? 90,
)

interface Totals {
  scanned: number
  bounces: number
  bounceLogsWritten: number
  sendsMarkedBounced: number
  recipientsSuppressed: number
  markedRead: number
  byReason: Record<string, number>
}

const run = async () => {
  const cutoff = new Date()
  cutoff.setDate(cutoff.getDate() - days)

  const totals: Totals = {
    scanned: 0,
    bounces: 0,
    bounceLogsWritten: 0,
    sendsMarkedBounced: 0,
    recipientsSuppressed: 0,
    markedRead: 0,
    byReason: {},
  }

  console.log(
    `${apply ? 'APPLYING' : 'DRY RUN'} - scanning inbound mail since ${cutoff.toISOString()}\n`,
  )

  let lastId: string | null = null

  for (;;) {
    let query = db
      .selectFrom('inbound_email')
      .select([
        'id',
        'organizationId',
        'inboxId',
        'fromAddress',
        'subject',
        'bodyText',
        'receivedAt',
        'isRead',
      ])
      .where('receivedAt', '>=', cutoff)
      .where('direction', '=', 'inbound')
      // Skip anything already backfilled.
      //
      // Without this the CLI is not safe to run twice: it walks `inbound_email`
      // and inserts a `bounce_log` row per DSN with no check that one already
      // exists, so a second run over the same window silently doubles every
      // historical bounce — and bounce rate is the number the sending guard
      // blocks on. `backfilledFrom` has been written since the first version,
      // so the guard costs nothing and needs no new column.
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom('bounce_log')
              .select(sql`1`.as('one'))
              .whereRef(
                sql`"bounce_log"."metadata"->>'backfilledFrom'`,
                '=',
                'inbound_email.id',
              ),
          ),
        ),
      )
      .orderBy('id')
      .limit(BATCH_SIZE)

    if (lastId) query = query.where('id', '>', lastId)

    const rows = await query.execute()
    if (rows.length === 0) break

    lastId = rows[rows.length - 1].id
    totals.scanned += rows.length

    const bounceLogRows: Record<string, unknown>[] = []
    const suppressions = new Map<
      string,
      { organizationId: string; email: string; campaignId: string | null }
    >()
    const readIds: string[] = []

    for (const row of rows) {
      if (!isBounceMessage(row)) continue

      totals.bounces++
      const bounce = parseBounce(row)
      const reason: BounceReason = bounce.reason
      totals.byReason[reason] = (totals.byReason[reason] ?? 0) + 1

      if (!row.isRead) readIds.push(row.id)

      bounceLogRows.push(
        withId({
          organizationId: row.organizationId,
          inboxId: row.inboxId,
          emailSendLogId: null,
          bounceType: bounce.bounceType,
          bounceCode: bounce.bounceCode,
          bounceMessage: bounce.bounceMessage,
          recipientEmail: bounce.recipientEmail ?? 'unknown',
          metadata: {
            reason: bounce.reason,
            receiver: bounce.receiver,
            backfilledFrom: row.id,
          },
          createdAt: row.receivedAt,
        }),
      )

      if (bounce.recipientEmail && shouldSuppressRecipient(bounce)) {
        suppressions.set(`${row.organizationId}:${bounce.recipientEmail}`, {
          organizationId: row.organizationId,
          email: bounce.recipientEmail,
          campaignId: null,
        })
      }
    }

    if (apply) {
      if (bounceLogRows.length) {
        await db
          .insertInto('bounce_log')
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          .values(bounceLogRows as any)
          .execute()
        totals.bounceLogsWritten += bounceLogRows.length
      }

      if (readIds.length) {
        await db
          .updateTable('inbound_email')
          .set({ isRead: true })
          .where('id', 'in', readIds)
          .execute()
        totals.markedRead += readIds.length
      }

      for (const entry of suppressions.values()) {
        const result = await db
          .insertInto('unsubscribe_entry')
          .values(
            withId({
              organizationId: entry.organizationId,
              email: entry.email,
              campaignId: entry.campaignId,
              reason: 'hard_bounce',
              unsubscribedAt: new Date(),
            }),
          )
          .onConflict((oc) =>
            oc.columns(['organizationId', 'email']).doNothing(),
          )
          .executeTakeFirst()

        if (Number(result?.numInsertedOrUpdatedRows ?? 0) > 0) {
          totals.recipientsSuppressed++
        }
      }
    } else {
      totals.bounceLogsWritten += bounceLogRows.length
      totals.markedRead += readIds.length
      totals.recipientsSuppressed += suppressions.size
    }

    process.stdout.write(
      `\r  scanned ${totals.scanned}  bounces ${totals.bounces}`,
    )
  }

  // Flip the originating campaign sends to bounced. Done as one set-based
  // statement rather than per row: matching is on recipient + mailbox + the
  // most recent send at or before the bounce.
  if (apply) {
    const marked = await sql<{ count: number }>`
      with matched as (
        select distinct on (b."id") b."id" as bounce_id, e."id" as email_id,
               b."bounceType" as bounce_type, b."createdAt" as bounced_at
        from "bounce_log" b
        join "email" e
          on e."inboxId" = b."inboxId"
         and lower(e."toAddress") = lower(b."recipientEmail")
         and e."sentAt" is not null
         and e."sentAt" <= b."createdAt"
        where b."recipientEmail" <> 'unknown'
        order by b."id", e."sentAt" desc
      )
      update "email" e
      set "status" = 'bounced',
          "bouncedAt" = m.bounced_at,
          "bounceType" = m.bounce_type
      from matched m
      where e."id" = m.email_id and e."status" <> 'bounced'
      returning 1 as count
    `.execute(db)
    totals.sendsMarkedBounced = marked.rows.length
  }

  console.log('\n')
  console.log('scanned inbound messages :', totals.scanned)
  console.log('bounces identified       :', totals.bounces)
  console.log('bounce_log rows          :', totals.bounceLogsWritten)
  console.log('DSNs marked read         :', totals.markedRead)
  console.log('recipients suppressed    :', totals.recipientsSuppressed)
  console.log('sends marked bounced     :', totals.sendsMarkedBounced)
  console.log('by reason                :', totals.byReason)
  if (!apply) console.log('\nDry run - nothing written. Re-run with --apply.')
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    logger.error({ error }, 'Bounce backfill failed')
    console.error(error)
    process.exit(1)
  })

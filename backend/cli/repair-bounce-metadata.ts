import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Recompute `bounce_log.metadata` in place for rows that are missing it.
 *
 * Two populations need this:
 *
 *  - Everything written by the live path before `logBounce` accepted a
 *    `metadata` parameter. Those rows have `{}`, which is why every
 *    per-provider bounce figure read zero.
 *  - Everything written by `cli:backfill-bounces`, which records only `reason`
 *    and `receiver` and discards `reputationScope` and `receiverCode` — the two
 *    fields that distinguish "the receiver blamed our IP" from "the receiver
 *    blamed this domain".
 *
 * This UPDATEs; it never INSERTs. `bounce_log.bounceMessage` already holds the
 * diagnostic text, so the classifier can be re-run against the stored row with
 * no join back to `inbound_email` and no risk of duplicating a bounce. Safe to
 * run repeatedly.
 *
 *   pnpm --filter backend cli:repair-bounce-metadata            # dry run
 *   pnpm --filter backend cli:repair-bounce-metadata -- --apply
 *   pnpm --filter backend cli:repair-bounce-metadata -- --apply --all
 *
 * `--all` recomputes every row rather than only incomplete ones, for when the
 * classifier itself has been improved.
 */

const isValidUrl = (value: string | undefined) => {
  if (!value?.trim()) return false
  try {
    new URL(value)
    return true
  } catch {
    return false
  }
}

if (!isValidUrl(process.env.REDIS_URL)) {
  process.env.REDIS_URL = 'redis://localhost:6380'
}
process.env.SMTPINFRA_CLI = '1'
if (!process.env.DB_CONNECTION_TIMEOUT_MS) {
  process.env.DB_CONNECTION_TIMEOUT_MS = '20000'
}
if (!process.env.DB_PORT) {
  process.env.DB_PORT = '6543'
}

const hasFlag = (name: string) => process.argv.includes(`--${name}`)

const BATCH = 500

const main = async () => {
  const { db } = await import('@/lib/db')
  const { sql } = await import('kysely')
  const { parseBounce } = await import(
    '@/services/bounce-classification.service'
  )

  const apply = hasFlag('apply')
  const all = hasFlag('all')

  let lastId: string | null = null
  let scanned = 0
  let changed = 0
  const pending: Array<{ id: string; metadata: string }> = []
  const byReceiver = new Map<string, number>()
  const byScope = new Map<string, number>()

  for (;;) {
    let query = db
      .selectFrom('bounce_log')
      .select(['id', 'bounceMessage', 'bounceCode', 'metadata'])
      .orderBy('id')
      .limit(BATCH)

    if (!all) {
      // Rows missing either of the two newer fields.
      //
      // The outer parentheses are load-bearing. Without them this fragment is
      // `A OR B`, and the keyset predicate appended below turns the whole
      // clause into `A OR (B AND id > $1)` — AND binds tighter than OR — so
      // every page re-returns the first rows and the loop never terminates.
      query = query.where(
        sql<boolean>`(("metadata"->>'reputationScope') IS NULL OR ("metadata"->>'receiver') IS NULL)`,
      )
    }
    if (lastId) query = query.where('id', '>', lastId)

    const rows = await query.execute()
    if (!rows.length) break
    lastId = rows[rows.length - 1].id
    scanned += rows.length

    for (const row of rows) {
      const text = row.bounceMessage ?? ''
      if (!text.trim()) continue

      // The classifier reads subject+body. The stored diagnostic is the body;
      // it carries the receiver signature, the enhanced status code and the
      // Gmail bracketed code, which is everything these four fields need.
      const parsed = parseBounce({
        fromAddress: '',
        subject: null,
        bodyText: text,
      })

      const existing = (row.metadata ?? {}) as Record<string, unknown>
      const next = {
        ...existing,
        receiver: parsed.receiver,
        reason: parsed.reason,
        reputationScope: parsed.reputationScope,
        receiverCode: parsed.receiverCode,
      }

      byReceiver.set(
        parsed.receiver ?? 'unidentified',
        (byReceiver.get(parsed.receiver ?? 'unidentified') ?? 0) + 1,
      )
      byScope.set(
        parsed.reputationScope ?? 'none',
        (byScope.get(parsed.reputationScope ?? 'none') ?? 0) + 1,
      )

      pending.push({ id: row.id, metadata: JSON.stringify(next) })
      changed += 1
    }

    // One statement per batch, not one per row.
    //
    // There are ~29k rows to repair and this runs against the Supabase pooler
    // across the internet, where a round trip is 50-100ms. Issuing an UPDATE
    // per row would take the better part of an hour and hold a connection the
    // whole time; a single UPDATE ... FROM (VALUES ...) per batch turns that
    // into about a minute.
    if (apply && pending.length) {
      await sql`
        UPDATE "bounce_log" AS b
           SET "metadata" = v.metadata::jsonb
          FROM (
            SELECT * FROM unnest(
              ${sql.val(pending.map((p) => p.id))}::text[],
              ${sql.val(pending.map((p) => p.metadata))}::text[]
            ) AS t(id, metadata)
          ) AS v
         WHERE b.id = v.id
      `.execute(db)
      pending.length = 0
    }

    process.stdout.write(`\r  scanned ${scanned}, updated ${changed}`)
  }

  console.log('')
  console.log(
    `\n${apply ? 'Updated' : 'Would update'} ${changed} of ${scanned} rows`,
  )
  console.log('\nby receiver:')
  for (const [k, v] of [...byReceiver].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${k.padEnd(16)} ${v}`)
  }
  console.log('\nby reputation scope:')
  for (const [k, v] of [...byScope].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${k.padEnd(16)} ${v}`)
  }
  if (!apply) console.log('\nDry run. Re-run with --apply to write.\n')
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(
      `\nRepair failed: ${error instanceof Error ? error.message : error}`,
    )
    process.exit(1)
  })

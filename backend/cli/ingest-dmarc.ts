import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Poll the `dmarc_rua` role mailboxes and ingest the aggregate and TLS reports
 * waiting in them.
 *
 * All 74 authenticated domains have published `rua=mailto:dmarc@<domain>` for
 * months and nothing has ever opened those mailboxes. Receivers have been
 * sending daily reports into a void — the only external evidence available of
 * who sends as our domains and whether the alignment holds.
 *
 *   pnpm --filter backend cli:ingest-dmarc                 # dry run
 *   pnpm --filter backend cli:ingest-dmarc -- --apply
 *   pnpm --filter backend cli:ingest-dmarc -- --apply --limit=5
 *
 * Idempotent: reports are keyed on (org, reporter, report id) and a repeat
 * insert is a no-op, so a mailbox re-polled from a reset bookmark re-reads
 * without duplicating rows or re-firing alerts.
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

const argOf = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1]
const hasFlag = (name: string) => process.argv.includes(`--${name}`)

const main = async () => {
  const { db } = await import('@/lib/db')
  const { ingestReports } = await import('@/services/dmarc.service')
  const { createDmarcDeps } = await import('@/services/dmarc.deps')

  const apply = hasFlag('apply')
  const limit = argOf('limit') ? Number(argOf('limit')) : undefined

  const org =
    argOf('org') ??
    (
      await db
        .selectFrom('organization')
        .select('id')
        .orderBy('createdAt')
        .executeTakeFirstOrThrow()
    ).id

  const deps = createDmarcDeps({
    // A mailbox that has never been polled holds every report a receiver has
    // ever sent it. Capped so the first run finishes rather than pulling
    // months of backlog from 74 mailboxes in one pass; the bookmark advances,
    // so the next run picks up where this one stopped.
    maxMessagesPerMailbox: argOf('max') ? Number(argOf('max')) : 100,
  })

  console.log(
    `\nIngesting DMARC/TLS reports — ${apply ? 'APPLY' : 'dry run'}` +
      `${limit ? `, first ${limit} mailboxes` : ''}\n`,
  )

  const summary = await ingestReports(deps, org, { dryRun: !apply, limit })

  console.log(`  mailboxes polled   ${summary.mailboxesPolled}`)
  console.log(`  mailboxes failed   ${summary.mailboxesFailed}`)
  console.log(`  messages seen      ${summary.messagesSeen}`)
  console.log(
    `  DMARC              ${summary.dmarcInserted} new, ${summary.dmarcDuplicate} already held`,
  )
  console.log(
    `  TLS-RPT            ${summary.tlsInserted} new, ${summary.tlsDuplicate} already held`,
  )
  console.log(`  unparseable        ${summary.unparseable}`)
  console.log(`  alerts raised      ${summary.alerts}`)

  if (summary.errors.length) {
    console.log('\n  Failures:')
    for (const failure of summary.errors.slice(0, 20)) {
      console.log(
        `    ${failure.mailbox.padEnd(38)} ${failure.error.slice(0, 80)}`,
      )
    }
    if (summary.errors.length > 20) {
      console.log(`    … and ${summary.errors.length - 20} more`)
    }
  }

  console.log()
  await db.destroy()

  // A run where every mailbox failed is a failure, not a quiet success. The
  // bootstrap CLI reported twelve successes while doing nothing, and the fix
  // was to stop letting an all-failed run exit zero.
  return summary.mailboxesPolled === 0 && summary.mailboxesFailed > 0 ? 1 : 0
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(
      `\nIngest failed: ${error instanceof Error ? error.message : error}`,
    )
    process.exit(2)
  })

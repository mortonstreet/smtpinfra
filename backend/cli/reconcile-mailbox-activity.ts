import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Reconcile `inbox.status` against what each mailbox has actually sent.
 *
 * 360 mailboxes have read `active` since provisioning; 115 stopped sending
 * weeks ago. `active` is the filter that picks a sender and the denominator
 * behind every per-mailbox bounce rate, so the stale ones both inflate capacity
 * and flatter the numbers.
 *
 *   pnpm --filter backend cli:reconcile-mailbox-activity                # report
 *   pnpm --filter backend cli:reconcile-mailbox-activity -- --apply     # pause drifted
 *   pnpm --filter backend cli:reconcile-mailbox-activity -- --org=<id>
 *
 * Pausing is reversible: it flips `status` and touches nothing on the mail
 * server. The mailbox still exists, still receives, and can be returned to
 * `active` at any time.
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
  const service = await import('@/services/mailbox-activity.service')
  const wiring = await import('@/services/mailbox-activity.deps')
  const { db } = await import('@/lib/db')

  const organizationId =
    argOf('org') ??
    (
      await db
        .selectFrom('inbox')
        .select('organizationId')
        .groupBy('organizationId')
        .orderBy(({ fn }) => fn.count('id'), 'desc')
        .executeTakeFirst()
    )?.organizationId

  if (!organizationId) throw new Error('No organization with inboxes')

  const deps = wiring.createMailboxActivityDeps()
  const apply = hasFlag('apply')

  const { report, paused, dryRun } = await service.reconcileMailboxActivity(
    deps,
    organizationId,
    { dryRun: !apply },
  )

  console.log(`\nMailbox activity — ${report.total} mailboxes\n`)
  for (const [state, count] of Object.entries(report.byState)) {
    if (count) console.log(`  ${state.padEnd(12)} ${count}`)
  }

  if (!report.drifted.length) {
    console.log('\nNothing drifted: every stored status matches behaviour.\n')
    return 0
  }

  const stopped = report.drifted.filter((d) => d.reason === 'stopped_sending')
  const undeliverable = report.drifted.filter(
    (d) => d.reason === 'undeliverable_domain',
  )

  console.log(
    `\n${report.drifted.length} mailboxes read "active" but should not be counted as senders:`,
  )
  console.log(`  ${stopped.length} stopped sending`)
  console.log(`  ${undeliverable.length} on an expired domain`)

  if (undeliverable.length) {
    const stillSending = undeliverable.filter((d) => (d.idleDays ?? 99) <= 2)
    console.log(
      `\n  ${stillSending.length} of those are STILL SENDING from a domain with no\n` +
        '  DNS at all — no MX, no SPF, no DKIM, no DMARC. Every message fails\n' +
        '  authentication and is scored against the shared sending IP.',
    )
    for (const d of stillSending.slice(0, 6)) {
      console.log(`    ${d.email}`)
    }
  }

  if (report.stoppedOn.length) {
    console.log('\nWhen they stopped:')
    for (const { date, count } of report.stoppedOn) {
      console.log(`  ${date}   ${count}`)
    }
    console.log(
      '\n  Clusters rather than a trickle means they were shed together —\n' +
        '  look for what changed on those dates, not at the mailboxes.',
    )
  }

  console.log('\nFirst 10 that stopped sending:')
  for (const d of stopped.slice(0, 10)) {
    console.log(
      `  ${d.email.padEnd(38)} ${d.state.padEnd(11)} idle ${d.idleDays ?? '-'}d`,
    )
  }

  if (dryRun) {
    console.log(
      `\nReport only. Re-run with --apply to set these ${report.drifted.length} to "paused".\n`,
    )
  } else {
    console.log(`\nPaused ${paused} mailboxes.\n`)
  }

  return 0
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(
      `\nReconcile failed: ${error instanceof Error ? error.message : error}`,
    )
    process.exit(1)
  })

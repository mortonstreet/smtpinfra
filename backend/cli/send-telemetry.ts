import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Project outbound mail into `email_send_log`, attribute bounces to sends, and
 * roll the result up into `provider_deliverability`.
 *
 * Both tables have been modelled since the beginning and hold zero rows, so
 * `GET /deliverability` has always returned empty and every per-provider rate
 * in the platform has divided by nothing. Sends do not originate here —
 * Smartlead dispatches through our relay — but the IMAP worker has mirrored
 * 96,848 outbound messages into `inbound_email`, every one with a Message-ID.
 *
 *   pnpm --filter backend cli:send-telemetry                  # dry run
 *   pnpm --filter backend cli:send-telemetry -- --apply
 *   pnpm --filter backend cli:send-telemetry -- --apply --batch=5000
 *
 * Resumable: each batch reads only mirrors with no send-log row yet, so a run
 * that dies partway leaves the rest for the next one and a re-run is free.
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
  const { runSendTelemetry } = await import('@/services/send-telemetry.service')
  const { createSendTelemetryDeps } = await import(
    '@/services/send-telemetry.deps'
  )

  const apply = hasFlag('apply')

  const org =
    argOf('org') ??
    (
      await db
        .selectFrom('organization')
        .select('id')
        .orderBy('createdAt')
        .executeTakeFirstOrThrow()
    ).id

  // Classification first, as its own pass.
  //
  // It is thousands of DNS lookups with almost no database work; the
  // projection below is the reverse. Interleaving them is what killed the
  // first backfill — the pool could not hand out a connection for a cache
  // write with 128 lookups in flight.
  if (apply && !hasFlag('no-classify')) {
    const { classifyRecipientDomainsPass } = await import(
      '@/services/send-telemetry.deps'
    )
    console.log('\nClassifying recipient domains…')
    const pass = await classifyRecipientDomainsPass(org, {
      limit: argOf('classify-limit')
        ? Number(argOf('classify-limit'))
        : 100_000,
      concurrency: argOf('concurrency')
        ? Number(argOf('concurrency'))
        : undefined,
    })
    console.log(`  resolved ${pass.resolved}, unresolvable ${pass.unknown}\n`)
  }

  console.log(`\nSend telemetry — ${apply ? 'APPLY' : 'dry run'}\n`)

  const summary = await runSendTelemetry(createSendTelemetryDeps(), org, {
    dryRun: !apply,
    batchSize: argOf('batch') ? Number(argOf('batch')) : 2000,
    maxBatches: argOf('batches') ? Number(argOf('batches')) : 100,
    lookbackDays: argOf('days') ? Number(argOf('days')) : 90,
  })

  console.log(`  mirrors read           ${summary.mirrorsRead}`)
  console.log(`  send rows written      ${summary.sendsWritten}`)
  console.log(`  skipped (no msg id)    ${summary.skippedNoMessageId}`)
  console.log(`  domains classified     ${summary.domainsClassified}`)
  console.log(`  …of which unknown      ${summary.unknownDomains}`)
  console.log(`  bounces linked         ${summary.bouncesLinked}`)
  console.log(`  bounces unmatched      ${summary.bouncesUnmatched}`)
  console.log(`  sends re-classified    ${summary.sendsReclassified}`)
  console.log(`  provider-days written  ${summary.providerDaysWritten}`)
  console.log()

  await db.destroy()
  return 0
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(
      `\nSend telemetry failed: ${error instanceof Error ? error.message : error}`,
    )
    process.exit(2)
  })

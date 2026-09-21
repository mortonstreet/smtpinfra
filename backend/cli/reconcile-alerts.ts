import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Close alerts whose condition has cleared.
 *
 * `reputation_alert` had `acknowledgedAt` and nothing else, so a human could
 * say "I saw this" but neither a person nor a job could say "this is no longer
 * true". Nothing ever did, and the panel accumulated 292 open rows — 202
 * `auth_failure` and 20 `blacklist_added` from April to August — for conditions
 * long since fixed. An alert list that only grows is one nobody reads, which
 * is indistinguishable from having no alerting.
 *
 *   pnpm --filter backend cli:reconcile-alerts            # plan
 *   pnpm --filter backend cli:reconcile-alerts -- --apply
 *
 * Idempotent: an already-closed alert is not re-closed, and a condition that
 * recurs opens a new alert rather than reviving the old one.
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
  const wiring = await import('@/services/alert-reconciliation.deps')
  const service = await import('@/services/alert-reconciliation.service')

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

  const [open, facts, known] = await Promise.all([
    wiring.loadOpenAlerts(org),
    wiring.buildConditionFacts(org),
    wiring.loadKnownResources(org),
  ])

  const result = service.reconcileAlerts(open, facts, {
    now: new Date(),
    knownResources: known,
    knownResourceTypes: wiring.ENUMERATED_RESOURCE_TYPES,
  })

  console.log(
    `\nAlert reconciliation — ${apply ? 'APPLY' : 'plan'}\n\n` +
      `  open alerts     ${open.length}\n` +
      `  to close        ${result.close.length}\n` +
      `  still true      ${result.keep.length}\n` +
      `  unverifiable    ${result.unverifiable.length}\n`,
  )

  if (result.close.length) {
    console.log('  Closing:')
    for (const group of service.summarizeClosures(result.close)) {
      console.log(
        `    ${String(group.count).padStart(4)}  ${group.type.padEnd(28)} ${group.reason}`,
      )
    }
    console.log()
  }

  if (result.keep.length) {
    const byType = new Map<string, number>()
    for (const alert of result.keep) {
      byType.set(alert.type, (byType.get(alert.type) ?? 0) + 1)
    }
    console.log('  Staying open (condition still holds):')
    for (const [type, count] of byType) {
      console.log(`    ${String(count).padStart(4)}  ${type}`)
    }
    console.log()
  }

  if (result.unverifiable.length) {
    const byType = new Map<string, number>()
    for (const alert of result.unverifiable) {
      byType.set(alert.type, (byType.get(alert.type) ?? 0) + 1)
    }
    console.log(
      '  Left open, not re-checked (absence of evidence closes nothing):',
    )
    for (const [type, count] of byType) {
      console.log(`    ${String(count).padStart(4)}  ${type}`)
    }
    console.log()
  }

  if (!apply) {
    console.log('Re-run with --apply to close them.\n')
    await db.destroy()
    return 0
  }

  const closed = await wiring.applyClosures(result.close)
  console.log(`  closed ${closed}\n`)

  await db.destroy()
  return 0
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(
      `\nReconciliation failed: ${error instanceof Error ? error.message : error}`,
    )
    process.exit(2)
  })

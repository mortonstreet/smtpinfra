import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Pull the Python monitor's 47-zone results into listings, alerts and IP status.
 *
 * Until this existed the monitor's results drove nothing at all — only a
 * five-zone Node checker wrote `ip_address.status`, and that checker recorded a
 * DNS error as "not listed".
 *
 *   pnpm --filter backend cli:ingest-rbl            # report, writes nothing
 *   pnpm --filter backend cli:ingest-rbl -- --apply
 *
 * Exits 1 when any tier-1 listing is open, so it can gate a deploy.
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
  const service = await import('@/services/rbl-ingest.service')
  const wiring = await import('@/services/rbl-ingest.deps')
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

  const apply = hasFlag('apply')
  const now = new Date()

  // Retire targets we no longer own before reading results, so a decommissioned
  // server cannot raise an alert about an IP that belongs to someone else now.
  if (apply) {
    const retired = await wiring.deactivateStaleTargets()
    if (retired.length) {
      console.log(`\nRetired ${retired.length} stale monitored targets:`)
      for (const t of retired)
        console.log(`  ${t.value.padEnd(24)} ${t.label ?? ''}`)
    }
  }

  const current = await wiring.defaultStore.currentStatus(organizationId)
  const open = await wiring.defaultStore.openListings(organizationId)
  const r = service.reconcileListings(current, open, now)

  console.log(`\nRBL ingest — ${current.length} zone results\n`)
  console.log(`  listings to open   : ${r.toOpen.length}`)
  console.log(`  listings to close  : ${r.toClose.length}`)
  console.log(`  already open       : ${r.toRefresh.length}`)
  console.log(`  lookups that failed: ${r.errors.length}`)
  if (r.unknownZones.length) {
    console.log(`  zones not in catalog: ${r.unknownZones.join(', ')}`)
  }

  const byTier = new Map<number, typeof r.toOpen>()
  for (const l of r.toOpen) {
    byTier.set(l.severityTier, [...(byTier.get(l.severityTier) ?? []), l])
  }
  for (const tier of [1, 2, 3]) {
    const items = byTier.get(tier) ?? []
    if (!items.length) continue
    console.log(`\n  tier ${tier} (${items.length}):`)
    for (const l of items.slice(0, 12)) {
      console.log(`    ${l.target.padEnd(32)} ${l.zone}`)
    }
    if (items.length > 12) console.log(`    … ${items.length - 12} more`)
  }

  if (r.errors.length) {
    const byStatus = new Map<string, number>()
    for (const e of r.errors) {
      byStatus.set(e.status, (byStatus.get(e.status) ?? 0) + 1)
    }
    console.log('\n  failed lookups by kind:')
    for (const [k, v] of [...byStatus].sort((a, b) => b[1] - a[1])) {
      console.log(`    ${k.padEnd(18)} ${v}`)
    }
    console.log(
      '\n    None of these opened or closed a listing. A lookup that did not\n' +
        '    answer says nothing about the target.',
    )
  }

  if (!apply) {
    console.log('\nReport only. Re-run with --apply to write.\n')
    return r.alerts.some((a) => a.severity === 'critical') ? 1 : 0
  }

  const deps: import('@/services/rbl-ingest.service').RblIngestDeps = {
    store: wiring.defaultStore,
    alerts: { reconcile: wiring.reconcileListingAlerts },
    clock: { now: () => now },
    log: wiring.log,
  }

  const summary = await service.ingestRblResults(deps, organizationId)

  console.log(`\nApplied:`)
  console.log(
    `  opened ${summary.opened}, closed ${summary.closed}, refreshed ${summary.refreshed}`,
  )
  console.log(
    `  alerts ${summary.alertsFiled} filed, ${summary.alertsResolved} resolved`,
  )
  console.log(
    `  IPs marked blacklisted ${summary.ipsMarked}, cleared ${summary.ipsCleared}`,
  )
  if (summary.criticalTargets.length) {
    console.log(`\n  TIER 1 — receivers consult these directly:`)
    for (const t of summary.criticalTargets) console.log(`    ${t}`)
  }
  console.log('')

  return summary.criticalTargets.length ? 1 : 0
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(
      `\nIngest failed: ${error instanceof Error ? error.message : error}`,
    )
    process.exit(2)
  })

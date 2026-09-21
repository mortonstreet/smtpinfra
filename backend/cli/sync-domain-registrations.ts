import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Pull registrar state for every domain in the account and store it.
 *
 * Safe to run any time: it reads from the registrar and writes only to
 * `domain_registration`. Nothing is renewed, bought or cancelled.
 *
 *   pnpm --filter backend cli:sync-domains                    # sync + alert
 *   pnpm --filter backend cli:sync-domains -- --dry           # report, write nothing
 *   pnpm --filter backend cli:sync-domains -- --no-alerts     # sync, stay quiet
 *   pnpm --filter backend cli:sync-domains -- --nameservers   # also fetch NS (1 call/domain)
 *   pnpm --filter backend cli:sync-domains -- --all           # include parked/out-of-scope names
 *   pnpm --filter backend cli:sync-domains -- --org=<id>
 *
 * Exits 1 when anything is expired or expiring inside the critical window, so
 * it can be wired to a cron that pages rather than one that just logs.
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

const pad = (s: string, n: number) => s.padEnd(n)

const main = async () => {
  const service = await import('@/services/domain-registration.service')
  const wiring = await import('@/services/domain-registration.deps')
  const { db } = await import('@/lib/db')

  const organizationId =
    argOf('org') ??
    (
      await db
        .selectFrom('infrastructure_provider')
        .select('organizationId')
        .where('provider', '=', 'porkbun')
        .where('isActive', '=', true)
        .executeTakeFirst()
    )?.organizationId

  if (!organizationId) {
    throw new Error(
      'No organization with an active Porkbun provider. Pass --org=<id>.',
    )
  }

  const deps = await wiring.createDomainRegistrationDeps(organizationId)

  if (hasFlag('dry')) {
    // Classify what the registrar reports without touching a row.
    const now = deps.clock.now()
    const domains = await deps.registrar.listDomains()
    const platformIds = await deps.store.platformDomainIds(organizationId)
    const rows = domains
      .map((item) => {
        const domain = service.normalizeDomain(item.domain)
        return {
          ...item,
          ...service.classify(item, now),
          ...service.classifyScope(domain, {
            linkedToPlatform: platformIds.has(domain),
            platformZone: deps.platformZone,
          }),
        }
      })
      .filter((r) => hasFlag('all') || r.inScope)
      .sort(
        (a, b) =>
          (a.expiresAt?.getTime() ?? Infinity) -
          (b.expiresAt?.getTime() ?? Infinity),
      )

    console.log(
      `\nDRY RUN — ${rows.length} domains at the registrar, nothing written\n`,
    )
    console.log(
      `${pad('DOMAIN', 34)}${pad('EXPIRES', 12)}${pad('DAYS', 6)}${pad('RISK', 10)}AUTORENEW`,
    )
    for (const r of rows.filter((x) => x.riskLevel !== 'ok')) {
      console.log(
        pad(r.domain, 34) +
          pad(r.expiresAt?.toISOString().slice(0, 10) ?? '-', 12) +
          pad(r.daysToExpiry === null ? '-' : String(r.daysToExpiry), 6) +
          pad(r.riskLevel, 10) +
          (r.autoRenew ? 'on' : 'OFF'),
      )
    }
    const ok = rows.filter((x) => x.riskLevel === 'ok').length
    console.log(`\n(${ok} more are more than 30 days out and healthy)\n`)
    return 0
  }

  const result = await service.syncRegistrations(deps, organizationId, {
    raiseAlerts: !hasFlag('no-alerts'),
  })

  console.log(
    `\nSynced ${result.fetched} domains from ${result.registrar} — ` +
      `${result.inScope} in scope, ${result.fetched - result.inScope} parked`,
  )
  console.log(
    `  new ${result.inserted}   updated ${result.updated}   removed ${result.removed}`,
  )
  console.log(`  linked to a platform domain: ${result.linkedToPlatform}`)
  console.log(
    `  expired ${result.byRisk.expired}   critical ${result.byRisk.critical}   ` +
      `warning ${result.byRisk.warning}   ok ${result.byRisk.ok}   unknown ${result.byRisk.unknown}`,
  )
  console.log(
    `  alerts: ${result.alertsRaised} filed, ${result.alertsResolved} resolved, ` +
      `${result.alertsOutstanding} outstanding`,
  )

  if (hasFlag('nameservers')) {
    console.log('\nFetching nameservers (one registrar call per domain)…')
    const ns = await service.syncNameservers(deps, organizationId, {
      onlyPlatformDomains: !hasFlag('all-nameservers'),
    })
    console.log(`  checked ${ns.checked}, failed ${ns.failed.length}`)
    if (ns.failed.length) console.log(`  failed: ${ns.failed.join(', ')}`)
  }

  const summary = await service.getRegistrationSummary(deps, organizationId)

  if (summary.renewalFailures) {
    console.log(
      `\n  ${summary.renewalFailures} domain(s) expired WITH auto-renew on — ` +
        'the charge failed. Check the payment method; the setting is not the problem.',
    )
  }
  if (summary.nextExpiry) {
    console.log(
      `\n  next expiry: ${summary.nextExpiry.domain} in ${summary.nextExpiry.daysToExpiry} days ` +
        `(${summary.nextExpiry.expiresAt.toISOString().slice(0, 10)})`,
    )
  }
  if (summary.mailboxesAtRisk) {
    console.log(
      `  mailboxes on expired or critical domains: ${summary.mailboxesAtRisk}`,
    )
  }
  console.log('')

  return result.byRisk.expired + result.byRisk.critical > 0 ? 1 : 0
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(
      `\nSync failed: ${error instanceof Error ? error.message : error}`,
    )
    process.exit(2)
  })

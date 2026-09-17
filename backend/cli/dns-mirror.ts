import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Load the estate's zones onto the new nameserver pair and prove they match.
 *
 * Step 2 of the DNS migration. Nothing here delegates anything: the new pair
 * is filled and verified while the old nameservers are still authoritative,
 * so a wrong answer costs nothing and is visible before any domain points at
 * it.
 *
 *   pnpm cli:dns-mirror register          # record ns1/ns2 as DNS targets
 *   pnpm cli:dns-mirror mirror --limit=5  # copy + verify a sample first
 *   pnpm cli:dns-mirror mirror            # copy + verify everything
 *   pnpm cli:dns-mirror verify            # re-check without republishing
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
  process.env.REDIS_URL = 'redis://localhost:6379'
}

const argOf = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1]

const main = async () => {
  const { db } = await import('@/lib/db')
  const powerdns = await import('@/integrations/powerdns.integration')
  const infra = await import('@/services/infrastructure.service')
  const mirror = await import('@/services/dns-mirror.service')

  const command = process.argv[2] ?? 'verify'

  const dnsHosts = await db
    .selectFrom('server')
    .select(['id', 'name', 'hostname', 'ipAddress'])
    .where('role', '=', 'dns')
    .orderBy('hostname')
    .execute()

  if (dnsHosts.length === 0) {
    throw new Error(
      'No servers with role=dns. Provision the pair first: pnpm cli:provision-dns-pair --apply',
    )
  }

  const org = (
    await db
      .selectFrom('server')
      .select('organizationId')
      .where('id', '=', dnsHosts[0].id)
      .executeTakeFirstOrThrow()
  ).organizationId

  const sshUser = process.env.SSH_PROVISION_USER ?? 'root'

  // The PowerDNS API key is generated on each host at first boot and never
  // leaves it, so it is read over SSH rather than configured here.
  const targets = []
  for (const host of dnsHosts) {
    const target = { host: host.ipAddress, port: 22, username: sshUser }
    const apiKey = await powerdns.getApiKey(target)
    targets.push({
      label: host.hostname,
      target,
      apiKey,
      ip: host.ipAddress,
      serverId: host.id,
    })
  }

  const advertised = dnsHosts.map((h) => h.hostname)

  if (command === 'register') {
    for (const t of targets) {
      await infra.upsertDnsTarget({
        organizationId: org,
        name: t.label,
        host: t.ip,
        port: 22,
        publicIp: t.ip,
        apiKey: t.apiKey,
        nameserverHost: t.label,
        isActive: true,
        isDefault: false,
      })
      console.log(`registered ${t.label} (${t.ip}) as a DNS target`)
    }
    console.log(
      '\nDomain provisioning will now publish to these hosts. Nothing is delegated yet.',
    )
    process.exit(0)
  }

  const limit = argOf('limit') ? Number(argOf('limit')) : undefined
  const verifyOnly = command === 'verify'

  console.log(
    `mirrors   : ${targets.map((t) => `${t.label} (${t.ip})`).join(', ')}`,
  )
  console.log(`mode      : ${verifyOnly ? 'verify only' : 'copy then verify'}`)
  if (limit) console.log(`limit     : ${limit} domains`)
  console.log('')

  const report = await mirror.mirrorAllZones(org, targets, advertised, {
    verifyOnly,
    ...(limit ? { limit } : {}),
  })

  console.log(`\ntotal     : ${report.total}`)
  console.log(`mirrored  : ${report.mirrored}`)
  console.log(`matched   : ${report.matched}`)
  console.log(`mismatched: ${report.mismatches.length}`)
  console.log(`failed    : ${report.failures.length}`)

  for (const failure of report.failures.slice(0, 10)) {
    console.log(`  FAIL ${failure.domain}: ${failure.error}`)
  }

  for (const mismatch of report.mismatches.slice(0, 10)) {
    console.log(`\n  MISMATCH ${mismatch.domain}`)
    if (mismatch.error) console.log(`    ${mismatch.error}`)
    for (const [key, diff] of Object.entries(mismatch.differences)) {
      console.log(`    ${key}`)
      console.log(`      live    : ${diff.live.join(' | ') || '(none)'}`)
      console.log(`      mirrored: ${diff.mirrored.join(' | ') || '(none)'}`)
    }
  }

  if (report.matched === report.total && report.total > 0) {
    console.log(
      '\nEvery domain answers identically from the new pair. Delegation is safe to start.',
    )
  } else {
    console.log(
      '\nDo not delegate yet — resolve the differences above and re-run.',
    )
  }

  process.exit(0)
}

main().catch((error) => {
  console.error('FAILED:', error instanceof Error ? error.message : error)
  process.exit(1)
})

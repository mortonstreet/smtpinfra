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

// config parses REDIS_URL with a zod url format and throws at import time if
// it is malformed, and backend/.env's value is. None of these CLIs use Redis,
// but they import services that construct BullMQ queues at module scope, which
// connect eagerly. Pointing at the docker-compose port means that succeeds
// quietly when `docker compose up -d` has been run; without it, expect ioredis
// connection noise on stderr, which is harmless here.
if (!isValidUrl(process.env.REDIS_URL)) {
  process.env.REDIS_URL = 'redis://localhost:6380'
}

// Tells the queue modules to use a bounded Redis retry. They construct BullMQ
// queues at module scope, and without this an unreachable Redis retries
// forever, allocating an error object per attempt — which is what the OS
// eventually kills a long-running CLI for.
process.env.SMTPINFRA_CLI = '1'

// The server talks to Postgres from inside the same network; these CLIs talk
// to the Supabase pooler across the internet, where the handshake alone
// regularly takes 2-3s and occasionally longer. The 5s default then fails
// intermittently with "Connection terminated due to connection timeout",
// which reads like an outage rather than a too-tight timeout, and kills
// multi-hour runs partway through.
if (!process.env.DB_CONNECTION_TIMEOUT_MS) {
  process.env.DB_CONNECTION_TIMEOUT_MS = '20000'
}

// Transaction mode, not session mode.
//
// Supabase's pooler on 5432 is session mode, which pins a server connection
// for the whole client session. A CLI that runs for hours holds its
// connections that entire time, and once the pooler's session slots are gone
// every later checkout fails with
// "(ECHECKOUTTIMEOUT) unable to check out connection from the pool ... in
// Session mode" — which reads like our bug and is really us squatting.
//
// Port 6543 returns the connection after each transaction, which suits a batch
// job doing brief queries with long gaps between them. Session mode is still
// the right choice for DDL, so this is a default a caller can override rather
// than a hardcoded port.
if (!process.env.DB_PORT) {
  process.env.DB_PORT = '6543'
}

const argOf = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1]

const main = async () => {
  const { db } = await import('@/lib/db')
  const infra = await import('@/services/infrastructure.service')
  const mirror = await import('@/services/dns-mirror.service')

  const command = process.argv[2] ?? 'verify'

  const { targets, advertisedNameservers: advertised } =
    await mirror.resolveMirrorTargets()

  const org = (
    await db
      .selectFrom('server')
      .select('organizationId')
      .where('role', '=', 'dns')
      .executeTakeFirstOrThrow()
  ).organizationId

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
      // Reaching this point means the host answered SSH and handed over a
      // working PowerDNS API key, which is the whole definition of a working
      // nameserver here. Nothing else advances the row off 'provisioning', so
      // it would otherwise sit there permanently while serving fine.
      await db
        .updateTable('server')
        .set({ status: 'active', updatedAt: new Date() })
        .where('hostname', '=', t.label)
        .execute()

      console.log(
        `registered ${t.label} (${t.ip}) as a DNS target, marked active`,
      )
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

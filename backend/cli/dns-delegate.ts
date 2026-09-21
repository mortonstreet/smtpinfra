import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Move domains onto the new nameservers, in small batches, reversibly.
 *
 * Step 3 of the DNS migration and the first one the internet sees. Each domain
 * is refused unless its zone already answers correctly from the new pair, its
 * previous nameserver list is stored before the change, and the old
 * nameservers keep serving throughout — so a rollback is one API call.
 *
 *   pnpm cli:dns-delegate plan                  # what would move, and what is blocked
 *   pnpm cli:dns-delegate run --batch=10        # move ten
 *   pnpm cli:dns-delegate run --batch=10 --apply
 *   pnpm cli:dns-delegate rollback --domain=x.com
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
  const mirror = await import('@/services/dns-mirror.service')
  const delegation = await import('@/services/dns-delegation.service')

  const command = process.argv[2] ?? 'plan'
  const apply = process.argv.includes('--apply')
  const batchSize = Number(argOf('batch') ?? 10)

  const { targets, advertisedNameservers } = await mirror.resolveMirrorTargets()

  const org = (
    await db
      .selectFrom('server')
      .select('organizationId')
      .where('role', '=', 'dns')
      .executeTakeFirstOrThrow()
  ).organizationId

  if (command === 'rollback') {
    const domain = argOf('domain')
    if (!domain) throw new Error('--domain=<name> is required')
    const result = await delegation.rollbackDelegation(org, domain)
    console.log(`rolled ${domain} back to ${result.previous.join(', ')}`)
    process.exit(0)
  }

  // Domains not yet on the new pair, oldest first for a stable order.
  const all = await db
    .selectFrom('domain')
    .select(['name', 'dnsStatus'])
    .where('organizationId', '=', org)
    .orderBy('name')
    .execute()

  const pending = all.filter((d) => {
    const status = d.dnsStatus as {
      delegation?: { delegatedAt?: string }
    } | null
    return !status?.delegation?.delegatedAt
  })

  console.log(`nameservers : ${advertisedNameservers.join(', ')}`)
  console.log(
    `domains     : ${all.length} total, ${pending.length} not yet delegated`,
  )
  console.log(`batch       : ${batchSize}`)
  console.log(`mode        : ${apply ? 'APPLY' : 'dry run'}\n`)

  if (pending.length === 0) {
    console.log('Every domain is already delegated to the new pair.')
    process.exit(0)
  }

  const batch = pending.slice(0, batchSize).map((d) => d.name)

  const report = await delegation.delegateBatch(
    org,
    batch,
    targets,
    advertisedNameservers,
    { dryRun: !apply },
  )

  console.log(`attempted : ${report.attempted}`)
  console.log(`delegated : ${report.delegated}`)
  console.log(`skipped   : ${report.skipped}`)
  console.log(`failed    : ${report.failed.length}\n`)

  for (const record of report.records) {
    const mark =
      record.status === 'delegated'
        ? 'ok  '
        : record.status === 'skipped'
          ? 'skip'
          : 'FAIL'
    console.log(
      `  ${mark} ${record.domain}${record.error ? ` — ${record.error}` : ''}`,
    )
  }

  if (report.delegated > 0 && apply) {
    console.log(
      '\nDelegation is not instant: resolvers hold the old NS until their TTL expires.',
    )
    console.log(
      'Verify this batch resolves from the new pair before starting the next one.',
    )
  }

  process.exit(0)
}

main().catch((error) => {
  console.error('FAILED:', error instanceof Error ? error.message : error)
  process.exit(1)
})

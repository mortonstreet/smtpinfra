import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Check every domain's live mail authentication.
 *
 * Step 4 of the DNS migration, and useful indefinitely afterwards. The mirror
 * diff asked whether the new nameservers agree with the old ones; this asks
 * whether what they agree on is actually correct. A zone can be copied
 * perfectly and still be broken, which is exactly what happened here — every
 * DKIM key on the estate resolved fine for months while being truncated past
 * the point of parsing.
 *
 *   pnpm cli:dns-verify
 *   pnpm cli:dns-verify --limit=10
 *   pnpm cli:dns-verify --all      # list healthy domains too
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
  const verify = await import('@/services/dns-verify.service')

  const limit = argOf('limit') ? Number(argOf('limit')) : undefined

  const dnsHosts = await db
    .selectFrom('server')
    .select(['hostname', 'organizationId'])
    .where('role', '=', 'dns')
    .orderBy('hostname')
    .execute()

  if (dnsHosts.length === 0) {
    throw new Error('No servers with role=dns to verify delegation against')
  }

  const org = dnsHosts[0].organizationId
  const expectedNameservers = dnsHosts.map((h) => h.hostname)

  console.log(`expected NS : ${expectedNameservers.join(', ')}`)
  if (limit) console.log(`limit       : ${limit}`)
  console.log('')

  const report = await verify.verifyAllDomains(org, expectedNameservers, {
    ...(limit ? { limit } : {}),
  })

  console.log(`total     : ${report.total}`)
  console.log(`delegated : ${report.delegated} on the new pair`)
  console.log(`healthy   : ${report.healthy}`)
  console.log(`problems  : ${report.problems.length}\n`)

  const counts: Record<string, number> = {}
  for (const problem of report.problems) {
    for (const [name, check] of Object.entries(problem.checks)) {
      if (check.result !== 'pass') {
        counts[`${name}:${check.result}`] =
          (counts[`${name}:${check.result}`] ?? 0) + 1
      }
    }
  }

  if (Object.keys(counts).length > 0) {
    console.log('failures by check:')
    for (const [key, count] of Object.entries(counts).sort(
      (a, b) => b[1] - a[1],
    )) {
      console.log(`  ${key.padEnd(14)} ${count}`)
    }
    console.log('')
  }

  for (const problem of report.problems.slice(0, 20)) {
    console.log(
      `  ${problem.domain}${problem.delegatedToNewPair ? '' : '  (not yet delegated)'}`,
    )
    for (const [name, check] of Object.entries(problem.checks)) {
      if (check.result !== 'pass') {
        console.log(
          `    ${name.padEnd(6)} ${check.result.padEnd(7)} ${check.detail}`,
        )
      }
    }
  }

  if (report.problems.length > 20) {
    console.log(`\n  ... and ${report.problems.length - 20} more`)
  }

  process.exit(0)
}

main().catch((error) => {
  console.error('FAILED:', error instanceof Error ? error.message : error)
  process.exit(1)
})

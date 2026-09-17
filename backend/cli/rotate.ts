import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Drive an IP rotation from the command line.
 *
 * A rotation spans days — DNS propagation, a warmup ramp, a drain window — so
 * it is run as a series of short invocations against a durable plan rather
 * than one long process. Every command is safe to re-run: completed steps are
 * never repeated.
 *
 *   pnpm cli:rotate propose
 *   pnpm cli:rotate create
 *   pnpm cli:rotate status  --plan=<id>
 *   pnpm cli:rotate run     --plan=<id> [--max=dns]
 *   pnpm cli:rotate run     --plan=<id> --approve=cutover
 *   pnpm cli:rotate run     --plan=<id> --approve=retire
 *
 * `run` stops of its own accord at the first gated step. Gates are approved by
 * name, one at a time: approving `cutover` does not approve `retire`.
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
  const rotation = await import('@/services/rotation.service')
  const { db } = await import('@/lib/db')

  const command = process.argv[2] ?? 'status'
  const planId = argOf('plan')

  const org =
    argOf('org') ??
    (
      await db
        .selectFrom('infrastructure_provider')
        .select('organizationId')
        .where('provider', '=', 'hetzner')
        .where('isActive', '=', true)
        .executeTakeFirst()
    )?.organizationId

  if (!org) throw new Error('No organization with an active Hetzner provider')

  const printPlan = (
    plan: Awaited<ReturnType<typeof rotation.getRotationPlan>>,
  ) => {
    if (!plan) return
    console.log(`\nplan ${plan.id}  status=${plan.status}`)
    console.log(
      `source ${plan.sourceServerId ?? '-'} -> targets [${plan.targetServerIds.join(', ') || 'none yet'}]`,
    )
    console.log('')
    for (const step of plan.steps) {
      const mark =
        step.status === 'complete'
          ? 'x'
          : step.status === 'failed'
            ? '!'
            : step.status === 'running'
              ? '>'
              : ' '
      const flag = step.irreversible ? ' (irreversible)' : ''
      console.log(
        `  [${mark}] ${step.step.padEnd(10)} ${step.status.padEnd(9)}${flag}`,
      )
      if (step.error) console.log(`      ${step.error.slice(0, 160)}`)
    }
    if (plan.nextStep) {
      console.log(
        `\nnext: ${plan.nextStep}${plan.awaitingApproval ? `  — GATED, needs --approve=${plan.nextStep}` : ''}`,
      )
    } else {
      console.log('\nplan complete')
    }
  }

  /**
   * What the rebuild will cost, and what is forcing it.
   *
   * Server count is driven by the domain cap, not the mailbox cap: 90 domains
   * at 8 per IP needs 12 servers, while 360 mailboxes at 50 per IP needs only
   * 8. So the estate's *domain* count is what sets the bill, and shrinking it
   * is the single biggest lever — which is worth knowing here, before any
   * server is created, rather than after.
   */
  const printCost = async (
    organizationId: string,
    serverCount: number,
    domainCount: number,
  ) => {
    try {
      const infra = await import('@/services/infrastructure.service')
      const capacity = await import('@/services/hetzner-capacity.service')
      const { decryptSecret } = await import('@/lib/secrets')

      const provider = await infra.resolveActiveProvider(
        organizationId,
        'hetzner',
      )
      if (!provider) return

      const [cheapest] = await capacity.listBuildableServerTypes(
        decryptSecret(provider.encryptedApiKey),
        ['fsn1'],
        capacity.MAIL_SERVER_MINIMUM,
      )
      if (!cheapest) return

      const monthly = cheapest.monthlyEur * serverCount

      console.log(`\ncost of this plan`)
      console.log(
        `  ${serverCount} x ${cheapest.name} @ EUR${cheapest.monthlyEur.toFixed(2)} = EUR${monthly.toFixed(2)}/mo`,
      )
      console.log(
        `  driven by ${domainCount} domains at 8 per IP, not by mailbox count`,
      )
      console.log(
        `  every 8 domains removed from the estate saves EUR${cheapest.monthlyEur.toFixed(2)}/mo`,
      )
    } catch {
      // Pricing is informational; never let it block a proposal.
    }
  }

  switch (command) {
    case 'propose': {
      const proposal = await rotation.proposeRotation(org)
      console.log(JSON.stringify(proposal, null, 2))
      await printCost(org, proposal.targetServerCount, proposal.domainCount)
      break
    }

    case 'create': {
      const proposal = await rotation.proposeRotation(org)
      if (!proposal.shouldRotate && !process.argv.includes('--force')) {
        console.log(`Not proposing a rotation: ${proposal.reason}`)
        console.log('Pass --force to create a plan anyway.')
        break
      }
      await printCost(org, proposal.targetServerCount, proposal.domainCount)
      const id = await rotation.createRotationPlan(org, proposal)
      console.log(`\ncreated plan ${id}`)
      printPlan(await rotation.getRotationPlan(id))
      break
    }

    case 'status': {
      if (!planId) throw new Error('--plan=<id> is required')
      const plan = await rotation.getRotationPlan(planId)
      if (!plan) throw new Error(`No plan ${planId}`)
      printPlan(plan)
      break
    }

    case 'run': {
      if (!planId) throw new Error('--plan=<id> is required')
      const approve = argOf('approve')
      const max = argOf('max')

      const plan = await rotation.runRotationPlan(planId, {
        ...(max ? { maxStep: max as never } : {}),
        approveSteps: approve ? [approve as never] : [],
      })
      printPlan(plan)
      break
    }

    default:
      throw new Error(
        `Unknown command "${command}". Use: propose | create | status | run`,
      )
  }

  process.exit(0)
}

main().catch((error) => {
  console.error('FAILED:', error instanceof Error ? error.message : error)
  process.exit(1)
})

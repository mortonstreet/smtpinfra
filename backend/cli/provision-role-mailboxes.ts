import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Create `dmarc@`, `postmaster@` and `abuse@` on every verified sending domain.
 *
 * Every domain publishes `rua=mailto:dmarc@<domain>` and none of those mailboxes
 * exist, so every DMARC aggregate report ever sent to this estate was
 * discarded. `postmaster@` and `abuse@` are RFC 2142 requirements that
 * receivers score against.
 *
 *   pnpm --filter backend cli:provision-role-mailboxes                    # plan
 *   pnpm --filter backend cli:provision-role-mailboxes -- --apply
 *   pnpm --filter backend cli:provision-role-mailboxes -- --apply --roles=dmarc
 *   pnpm --filter backend cli:provision-role-mailboxes -- --apply --limit=10
 *
 * Provisioning is an SSH round trip per mailbox behind a global lock on the
 * host — roughly eight a minute — so a full run is long. It is resumable:
 * anything already present is skipped, so re-running after an interruption
 * picks up where it stopped.
 *
 * These are registered in `ingest_mailbox`, never `inbox`. `inbox` is counted
 * as sending capacity by the density audit, the rotation planner and every
 * bounce-rate denominator; putting report addresses there would corrupt them.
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
  const { planRoleMailboxes, orderByValue } = await import(
    '@/services/role-mailbox.service'
  )
  const { db } = await import('@/lib/db')
  const { sql } = await import('kysely')
  const { provisionMailbox } = await import('@/services/provision.service')
  const { encryptSecret } = await import('@/lib/secrets')
  const { randomUUID } = await import('node:crypto')

  const apply = hasFlag('apply')
  const limit = Number(argOf('limit') ?? '0') || 0
  const roles = (argOf('roles')
    ?.split(',')
    .map((r) => r.trim()) ?? ['dmarc', 'postmaster', 'abuse']) as Array<
    'dmarc' | 'postmaster' | 'abuse'
  >

  // Candidate domains, with the role addresses that already exist.
  const rows = await sql<{
    domainId: string
    domain: string
    serverId: string
    organizationId: string
    domainRiskLevel: string | null
    verifiedAt: Date | null
    existingRoleAddresses: string[]
  }>`
    SELECT d.id               AS "domainId",
           d.name             AS "domain",
           d."serverId",
           d."organizationId",
           dr."riskLevel"     AS "domainRiskLevel",
           d."verifiedAt",
           COALESCE(
             ARRAY(SELECT im.address FROM ingest_mailbox im
                    WHERE im."domainId" = d.id AND im.active),
             ARRAY[]::text[]
           )                  AS "existingRoleAddresses"
      FROM domain d
      LEFT JOIN domain_registration dr ON dr."domainId" = d.id
     ORDER BY d.name
  `.execute(db)

  const plan = planRoleMailboxes(rows.rows, roles)
  const ordered = orderByValue(plan.create)
  const work = limit ? ordered.slice(0, limit) : ordered

  console.log(`\nRole mailboxes — roles: ${roles.join(', ')}\n`)
  console.log(`  domains considered : ${rows.rows.length}`)
  console.log(`  already present    : ${plan.alreadyPresent}`)
  console.log(`  to create          : ${plan.create.length}`)
  console.log(`  skipped domains    : ${plan.skipped.length}`)

  if (plan.skipped.length) {
    const byReason = new Map<string, number>()
    for (const s of plan.skipped) {
      byReason.set(s.reason, (byReason.get(s.reason) ?? 0) + 1)
    }
    for (const [reason, count] of byReason) {
      console.log(`      ${count} — ${reason}`)
    }
  }

  if (!apply) {
    console.log(`\nPlan only. Re-run with --apply to create ${work.length}.\n`)
    return 0
  }

  console.log(
    `\nCreating ${work.length} mailboxes over SSH (~8/min). Resumable.\n`,
  )

  let created = 0
  const failed: Array<{ address: string; error: string }> = []

  for (const m of work) {
    try {
      const password = await provisionMailbox(m.serverId, m.address)
      if (!password) {
        failed.push({ address: m.address, error: 'no password returned' })
        continue
      }

      await db
        .insertInto('ingest_mailbox')
        .values({
          id: randomUUID(),
          organizationId: m.organizationId,
          address: m.address,
          role: m.kind,
          domainId: m.domainId,
          serverId: m.serverId,
          imapPort: 993,
          imapPasswordEncrypted: encryptSecret(password),
          active: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        } as never)
        .onConflict((oc) =>
          oc.columns(['organizationId', 'address']).doUpdateSet({
            imapPasswordEncrypted: encryptSecret(password),
            active: true,
            updatedAt: new Date(),
          } as never),
        )
        .execute()

      created += 1
      process.stdout.write(
        `\r  created ${created}/${work.length}  ${m.address}          `,
      )
    } catch (error) {
      failed.push({
        address: m.address,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  console.log(`\n\nCreated ${created}, failed ${failed.length}`)
  for (const f of failed.slice(0, 10)) {
    console.log(`  ${f.address}: ${f.error.slice(0, 100)}`)
  }
  console.log('')
  return failed.length ? 1 : 0
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(
      `\nProvisioning failed: ${error instanceof Error ? error.message : error}`,
    )
    process.exit(1)
  })

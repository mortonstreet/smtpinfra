import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Back up every domain's DKIM private key into the database.
 *
 * The key exists in exactly one place today:
 * `/etc/opendkim/keys/<domain>/default.private` on whichever host provisioned
 * it. Nothing else has a copy — the database stores no key material at all.
 * Lose a mail server and every domain on it loses its signing identity,
 * unrecoverably, because a DKIM private key cannot be derived from the
 * published public one.
 *
 * The recovery without a backup is to regenerate a key per domain, republish
 * DNS for all of them, and wait out the TTL while every already-sent message
 * fails verification at every receiver. On an estate that has already had DKIM
 * broken once, that is not a plan.
 *
 *   pnpm --filter backend cli:backup-dkim-keys              # plan
 *   pnpm --filter backend cli:backup-dkim-keys -- --apply
 *   pnpm --filter backend cli:backup-dkim-keys -- --verify  # check stored keys
 *
 * Read-only against the hosts: it cats one file per domain and writes only to
 * the database.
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
  const wiring = await import('@/services/dkim-backup.deps')
  const service = await import('@/services/dkim-backup.service')

  const apply = hasFlag('apply')
  const verifyOnly = hasFlag('verify')

  const org =
    argOf('org') ??
    (
      await db
        .selectFrom('organization')
        .select('id')
        .orderBy('createdAt')
        .executeTakeFirstOrThrow()
    ).id

  if (verifyOnly) {
    const stored = await db
      .selectFrom('dkim_key')
      .select(['domain', 'selector', 'publicKey', 'privateKeyEncrypted'])
      .where('organizationId', '=', org)
      .orderBy('domain')
      .execute()

    console.log(`\nVerifying ${stored.length} stored keys\n`)
    let ok = 0
    const bad: string[] = []
    const { decryptSecretIfEncrypted } = await import('@/lib/secrets')

    for (const row of stored) {
      const outcome = service.verifyBackup(
        decryptSecretIfEncrypted(row.privateKeyEncrypted),
        row.publicKey,
      )
      if (outcome.status === 'ok') ok += 1
      else {
        bad.push(`${row.domain} (${outcome.status})`)
      }
    }
    console.log(`  verified ${ok}, problems ${bad.length}`)
    for (const entry of bad.slice(0, 20)) console.log(`    ${entry}`)
    console.log()
    await db.destroy()
    return bad.length ? 1 : 0
  }

  const states = await wiring.loadDomainKeyStates(org)
  const plan = service.planBackups(states)
  const toBackup = plan.filter((action) => action.kind === 'backup')

  console.log(
    `\nDKIM key backup — ${apply ? 'APPLY' : 'plan'}\n` +
      `  domains          ${states.length}\n` +
      `  need backup      ${toBackup.length}\n` +
      `  already stored   ${plan.filter((a) => a.reason.includes('already')).length}\n` +
      `  not provisioned  ${plan.filter((a) => a.reason.includes('never DKIM')).length}\n`,
  )

  if (!apply) {
    console.log('Re-run with --apply to store them.\n')
    await db.destroy()
    return 0
  }

  const byDomain = new Map(states.map((s) => [s.domain, s]))
  const servers = new Map(
    (
      await db
        .selectFrom('server')
        .select(['id', 'ipAddress'])
        .where('organizationId', '=', org)
        .execute()
    ).map((s) => [s.id, s.ipAddress]),
  )

  let stored = 0
  const problems: Array<{ domain: string; detail: string }> = []

  for (const action of toBackup) {
    const state = byDomain.get(action.domain)
    if (!state?.serverId) continue
    const host = servers.get(state.serverId)
    if (!host) {
      problems.push({ domain: action.domain, detail: 'server has no address' })
      continue
    }

    const pem = await wiring.readPrivateKey(
      { host, username: 'provision' },
      action.domain,
      action.selector,
    )
    if (!pem) {
      problems.push({ domain: action.domain, detail: 'no key file on host' })
      continue
    }

    const result = await wiring.storeKey({
      organizationId: org,
      domainId: state.domainId,
      domain: action.domain,
      selector: action.selector,
      serverId: state.serverId,
      privateKeyPem: pem,
    })

    if (result.status === 'stored') stored += 1
    else
      problems.push({
        domain: action.domain,
        detail: `${result.status}: ${result.detail ?? ''}`,
      })
  }

  console.log(`  stored ${stored}, problems ${problems.length}\n`)
  for (const problem of problems.slice(0, 20)) {
    console.log(`    ${problem.domain.padEnd(34)} ${problem.detail}`)
  }
  if (problems.length > 20) {
    console.log(`    … and ${problems.length - 20} more`)
  }
  console.log()

  await db.destroy()
  return 0
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(
      `\nBackup failed: ${error instanceof Error ? error.message : error}`,
    )
    process.exit(2)
  })

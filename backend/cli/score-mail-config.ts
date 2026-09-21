import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Grade a live mail server's configuration against the platform baseline.
 *
 * Nothing in this platform inspected configuration before this.
 * `deliverability-audit` scores DNS and sending behaviour and
 * `mail-server-preflight` scores wire behaviour — both observe the outside.
 * Neither could tell you that OpenDKIM was signing with the packaged default,
 * which is what was wrong with all twelve migration targets for months while
 * every other check reported green.
 *
 *   pnpm --filter backend cli:score-mail-config
 *   pnpm --filter backend cli:score-mail-config -- --server=bud
 *   pnpm --filter backend cli:score-mail-config -- --diff=bud,mail-3
 *   pnpm --filter backend cli:score-mail-config -- --verbose
 *
 * Read-only: it runs `postconf -n`, `doveconf -n` and `cat /etc/opendkim.conf`
 * and changes nothing.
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

const GRADE_NOTE: Record<string, string> = {
  A: 'matches the platform baseline',
  B: 'minor gaps',
  C: 'several gaps worth closing',
  D: 'a critical control is failing',
  F: 'not fit to send from',
}

const main = async () => {
  const { db } = await import('@/lib/db')
  const { fetchHostConfig } = await import('@/services/mail-config-scorer.deps')
  const { scoreConfig, diffConfigs } = await import(
    '@/services/mail-config-scorer.service'
  )

  const only = argOf('server')
  const diffPair = argOf('diff')
    ?.split(',')
    .map((s) => s.trim())
  const verbose = hasFlag('verbose')

  let query = db
    .selectFrom('server')
    .select(['id', 'name', 'ipAddress'])
    .where('role', '=', 'mail')
    .orderBy('name')
  if (only) query = query.where('name', '=', only)

  const servers = await query.execute()
  if (!servers.length) {
    console.log('\nNo mail servers found.\n')
    await db.destroy()
    return 1
  }

  const selected = diffPair
    ? servers.filter((s) => diffPair.includes(s.name))
    : servers

  const configs = new Map<string, Awaited<ReturnType<typeof fetchHostConfig>>>()

  console.log(`\nGrading ${selected.length} mail server(s)\n`)

  for (const server of selected) {
    const config = await fetchHostConfig({
      host: server.ipAddress,
      username: 'provision',
    })
    configs.set(server.name, config)

    const result = scoreConfig(config)
    const sources = [
      config.postfix ? 'postfix' : null,
      config.dovecot ? 'dovecot' : null,
      config.opendkim ? 'opendkim' : null,
    ].filter(Boolean)

    console.log(
      `  ${server.name.padEnd(10)} ${String(result.grade).padEnd(2)} ` +
        `${String(result.score).padStart(3)}/100  ` +
        `${result.passed} pass, ${result.failed} fail, ${result.unknown} unknown  ` +
        `(${GRADE_NOTE[result.grade]})`,
    )
    console.log(
      `             sources: ${sources.join(', ') || 'none readable'}  ` +
        `coverage ${Math.round(result.coverage * 100)}%`,
    )
    if (result.cappedBy) {
      console.log(`             capped by ${result.cappedBy}`)
    }

    const shown = verbose ? result.failures : result.failures.slice(0, 8)
    for (const failure of shown) {
      console.log(
        `               [${failure.severity}] ${failure.title} — is ${failure.observed}`,
      )
      if (verbose) console.log(`                   fix: ${failure.remedy}`)
    }
    if (!verbose && result.failures.length > shown.length) {
      console.log(
        `               … and ${result.failures.length - shown.length} more (--verbose)`,
      )
    }
    console.log()
  }

  if (diffPair && diffPair.length === 2) {
    const [leftName, rightName] = diffPair
    const left = configs.get(leftName)
    const right = configs.get(rightName)
    if (left && right) {
      const differences = diffConfigs(left, right)
      console.log(
        `\nDifferences: ${leftName} vs ${rightName} (${differences.length})\n`,
      )
      for (const difference of differences) {
        console.log(
          `  [${difference.severity}] ${difference.title}\n` +
            `      ${leftName}: ${difference.left}\n` +
            `      ${rightName}: ${difference.right}`,
        )
      }
      console.log()
    }
  }

  await db.destroy()
  return 0
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(
      `\nScoring failed: ${error instanceof Error ? error.message : error}`,
    )
    process.exit(2)
  })

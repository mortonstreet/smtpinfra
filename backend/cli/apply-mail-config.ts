import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Close the configuration gaps the scorer finds, on a live host.
 *
 * `cli:score-mail-config` reports what is wrong and prints a remedy per
 * finding; nothing applied them. Measured against the estate, `bud` — the host
 * sending every production message today — grades D/66: it signs DKIM with
 * `relaxed/simple`, has no outbound pacing at all, no TLS floor, and still
 * advertises "(Ubuntu)" in its banner. The twelve migration targets grade B/85.
 *
 *   pnpm --filter backend cli:apply-mail-config -- --server=bud           # plan
 *   pnpm --filter backend cli:apply-mail-config -- --server=bud --apply
 *   pnpm --filter backend cli:apply-mail-config -- --apply --skip-pacing
 *
 * Every command comes from `mail-stack-config` — the same array both bootstrap
 * builders write from — so this cannot introduce a third divergent definition
 * of the mail stack. It applies only the directives the host is actually
 * missing, and re-scores afterwards to prove the change landed.
 *
 * Idempotent: `postconf -e` sets a value whatever it was, and re-running finds
 * nothing left to do.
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

/**
 * Pacing changes throughput, so it is opt-out-able.
 *
 * `smtp_destination_rate_delay = 2s` pins per-destination concurrency to 1 and
 * spaces messages to the same receiver two seconds apart. On a cold or burned
 * IP that is the point — the default of 20 parallel connections with no delay
 * is the burst pattern receivers read as bot traffic. But it *is* a throughput
 * change on a live sender, so it is called out rather than slipped in.
 */
const PACING_KEYS = new Set([
  'smtp_destination_rate_delay',
  'smtp_destination_concurrency_limit',
  'smtp_destination_recipient_limit',
  'default_destination_rate_delay',
])

const main = async () => {
  const { db } = await import('@/lib/db')
  const { fetchHostConfig } = await import('@/services/mail-config-scorer.deps')
  const { scoreConfig } = await import('@/services/mail-config-scorer.service')
  const mailStack = await import('@/services/mail-stack-config')
  const { execSsh } = await import('@/integrations/ssh.integration')

  const apply = hasFlag('apply')
  const skipPacing = hasFlag('skip-pacing')
  const only = argOf('server')

  let query = db
    .selectFrom('server')
    .select(['id', 'name', 'hostname', 'ipAddress'])
    .where('role', '=', 'mail')
    .orderBy('name')
  if (only) query = query.where('name', '=', only)

  const servers = await query.execute()
  if (!servers.length) {
    console.log('\nNo matching mail servers.\n')
    await db.destroy()
    return 1
  }

  console.log(`\nApplying mail baseline — ${apply ? 'APPLY' : 'plan'}\n`)

  let totalApplied = 0
  const failures: Array<{ server: string; error: string }> = []

  for (const server of servers) {
    const target = { host: server.ipAddress, username: 'provision' }
    const fqdn = (server.hostname || server.name).trim().toLowerCase()

    let before
    try {
      before = scoreConfig(await fetchHostConfig(target))
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      failures.push({ server: server.name, error: msg })
      console.log(
        `  ${server.name.padEnd(10)} UNREACHABLE — ${msg.slice(0, 60)}`,
      )
      continue
    }

    // Only the directives this host is actually missing, drawn from the shared
    // builder array so there is no third definition of the mail stack.
    const failingKeys = new Set(
      before.failures
        .filter((f) => f.source === 'postfix')
        .map((f) => f.id.replace(/^postfix\./, '')),
    )

    const directives = mailStack
      .allDirectives(fqdn)
      .filter((d) => failingKeys.has(d.key))
      .filter((d) => !(skipPacing && PACING_KEYS.has(d.key)))

    const needsDkim = before.failures.some((f) => f.source === 'opendkim')
    const commands = [
      ...directives.map(mailStack.postconfCommand),
      ...(needsDkim ? mailStack.OPENDKIM_COMMANDS : []),
    ]

    const pacingCount = mailStack
      .allDirectives(fqdn)
      .filter((d) => failingKeys.has(d.key) && PACING_KEYS.has(d.key)).length

    console.log(
      `  ${server.name.padEnd(10)} ${before.grade} ${String(before.score).padStart(3)}/100  ` +
        `${commands.length} change(s)` +
        (pacingCount && !skipPacing
          ? `  [includes ${pacingCount} pacing directive(s) — throughput will drop]`
          : ''),
    )

    if (!apply) {
      for (const directive of directives.slice(0, 10)) {
        console.log(`               ${directive.key} = ${directive.value}`)
      }
      if (needsDkim)
        console.log('               opendkim: Canonicalization relaxed/relaxed')
      continue
    }

    if (commands.length === 0) continue

    try {
      // Delivered as a heredoc'd script run under sudo, for two reasons.
      //
      // `postconf -e` writes `/etc/postfix/main.cf.tmp` and the `provision`
      // user cannot: it fails with `Permission denied` and exit 1. The first
      // version of this CLI ran the commands bare, and every one of them
      // failed while the run reported 22 successes and changed nothing — the
      // exact pattern that made twelve bootstrap no-ops look like twelve
      // successes.
      //
      // The delimiter is quoted so the shell does not expand the script body.
      // `smtpd_banner = $myhostname ESMTP` uses Postfix's own variable syntax;
      // an unquoted heredoc would expand it to nothing before Postfix ever
      // saw it.
      const script = [
        "cat > /tmp/smtpinfra-mail-config.sh <<'SMTPINFRA_MAIL_CFG'",
        'set -e',
        ...commands,
        'SMTPINFRA_MAIL_CFG',
        'sudo bash /tmp/smtpinfra-mail-config.sh',
        'rm -f /tmp/smtpinfra-mail-config.sh',
      ].join('\n')

      const result = await execSsh(target, script)
      // `execSsh` resolves with the exit code rather than throwing on it, so a
      // failed script is a successful *call*. Not checking this is what let
      // the no-op run report success.
      if (result.code !== 0) {
        throw new Error(
          `script exited ${result.code}: ${(result.stderr || result.stdout).slice(0, 200)}`,
        )
      }

      // Reload rather than restart: reload re-reads configuration without
      // dropping connections mid-delivery.
      await execSsh(
        target,
        'sudo systemctl reload postfix || sudo systemctl restart postfix',
      )
      if (needsDkim) {
        // OpenDKIM has no meaningful reload, so this is a restart. The milter
        // is unavailable for a second or so and `milter_default_action =
        // accept` means anything sent in that window goes unsigned — which is
        // a worse outcome per message, but briefly, against a permanently
        // broken canonicalization.
        await execSsh(target, 'sudo systemctl restart opendkim')
      }
      totalApplied += commands.length

      const after = scoreConfig(await fetchHostConfig(target))
      console.log(
        `               -> ${after.grade} ${after.score}/100  (${before.failed} fails -> ${after.failed})`,
      )
      if (after.score < before.score) {
        console.log(
          '               WARNING: score went down; inspect this host',
        )
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      failures.push({ server: server.name, error: msg })
      console.log(`               FAILED — ${msg.slice(0, 80)}`)
    }
  }

  console.log(
    `\n  ${apply ? `applied ${totalApplied} directive(s)` : 'plan only'}, ` +
      `${failures.length} failure(s)\n`,
  )
  if (!apply) console.log('Re-run with --apply.\n')

  await db.destroy()
  return failures.length ? 1 : 0
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(
      `\nApply failed: ${error instanceof Error ? error.message : error}`,
    )
    process.exit(2)
  })

import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Bring cloud-init-built mail servers up to the full bootstrap configuration.
 *
 * There are two bootstrap paths and they are not the same.
 * `buildMailServerCloudInit` runs on freshly provisioned hosts;
 * `buildExistingServerBootstrapScript` runs over SSH on existing ones. Measured
 * by counting occurrences in each builder, the cloud-init path contains **zero**
 * of the following, and the SSH path has all six:
 *
 *     smtp_destination_rate_delay   disable_vrfy_command   smtpd_helo_required
 *     OpenDKIM Canonicalization     OversignHeaders        flock
 *
 * Every one of the twelve rotation targets was built by cloud-init. Measured on
 * the hosts themselves: `smtp_destination_rate_delay` is unset,
 * `disable_vrfy_command` and `smtpd_helo_required` are `no`, and OpenDKIM signs
 * with `relaxed/simple` — the distribution default. The body half being `simple`
 * is the problem: it fails verification on any whitespace change in transit,
 * which is the same class of failure as the truncated keys from a different
 * cause. The missing `flock` also means concurrent mailbox provisioning silently
 * loses users, which matters for a step that creates hundreds of them.
 *
 * Running the SSH bootstrap over them closes the gap without waiting for the
 * two builders to be collapsed into one. That collapse is still the right fix;
 * this makes the estate correct today.
 *
 *   pnpm --filter backend cli:bootstrap-rotation-targets              # plan
 *   pnpm --filter backend cli:bootstrap-rotation-targets -- --apply
 *   pnpm --filter backend cli:bootstrap-rotation-targets -- --apply --server=mail-3
 *
 * Idempotent: the bootstrap script is written to be re-runnable, so a host that
 * already has the configuration is left as it is.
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

/** Directives the SSH bootstrap sets and cloud-init does not. */
const EXPECTED = [
  {
    probe: 'postconf -h smtp_destination_rate_delay',
    want: '2s',
    label: 'rate delay',
  },
  {
    probe: 'postconf -h disable_vrfy_command',
    want: 'yes',
    label: 'VRFY disabled',
  },
  {
    probe: 'postconf -h smtpd_helo_required',
    want: 'yes',
    label: 'HELO required',
  },
  {
    probe:
      "grep -h '^Canonicalization' /etc/opendkim.conf 2>/dev/null | head -1 | awk '{print $2}'",
    want: 'relaxed/relaxed',
    label: 'DKIM canonicalization',
  },
]

const main = async () => {
  const { db } = await import('@/lib/db')
  const serverService = await import('@/services/server.service')
  const { execSsh } = await import('@/integrations/ssh.integration')

  const only = argOf('server')
  const apply = hasFlag('apply')

  let query = db
    .selectFrom('server')
    .select(['id', 'name', 'hostname', 'ipAddress', 'organizationId', 'status'])
    .where('role', '=', 'mail')
    .where('provider', '=', 'hetzner')
    .orderBy('name')

  if (only) query = query.where('name', '=', only)

  const servers = (await query.execute()).filter(
    // `bud` is the live sender and already carries the full configuration; the
    // targets are the ones named mail-N.
    (s) => only || /^mail-\d+$/.test(s.name),
  )

  if (!servers.length) {
    console.log('\nNo rotation targets found.\n')
    return 0
  }

  console.log(`\nRotation targets: ${servers.length}\n`)

  // Probe first, so the report says what is actually missing rather than
  // assuming every host is in the same state.
  const needs: typeof servers = []
  for (const s of servers) {
    const target = { host: s.ipAddress, username: 'provision' }
    const missing: string[] = []

    for (const check of EXPECTED) {
      try {
        const r = await execSsh(target as never, check.probe)
        const value = String((r as { stdout?: string })?.stdout ?? '').trim()
        if (value !== check.want) missing.push(check.label)
      } catch {
        missing.push(`${check.label} (unreachable)`)
      }
    }

    const status = missing.length
      ? `MISSING: ${missing.join(', ')}`
      : 'complete'
    console.log(`  ${s.name.padEnd(9)} ${s.ipAddress.padEnd(16)} ${status}`)
    if (missing.length) needs.push(s)
  }

  if (!needs.length) {
    console.log('\nEvery target already has the full configuration.\n')
    return 0
  }

  if (!apply) {
    console.log(
      `\n${needs.length} need bootstrapping. Re-run with --apply.\n` +
        '\nUntil this is done the rotation must not resume: these hosts sign\n' +
        'DKIM with a simple body canonicalization, which breaks on any\n' +
        'whitespace change in transit.\n',
    )
    return 1
  }

  console.log(`\nBootstrapping ${needs.length} servers…\n`)

  let ok = 0
  const failed: Array<{ name: string; error: string }> = []

  for (const s of needs) {
    try {
      // Every flag passed explicitly.
      //
      // `BootstrapExistingServerRequestSchema` defaults all four to true, but
      // that default lives in the zod schema and only applies on the HTTP path.
      // Calling the service directly bypasses it, so an omitted flag arrives
      // `undefined` — and `if (data.installMailStack)` then skips the entire
      // mail bootstrap while the function still returns `success: true`. The
      // first run of this CLI reported twelve successes and changed nothing.
      const result = await serverService.bootstrapExistingServer({
        organizationId: s.organizationId,
        serverId: s.id,
        installMailStack: true,
        // The A records and PTR are already correct and forward-confirm; this
        // pass is about the mail configuration only.
        publishPlatformDns: false,
        setReverseDns: false,
        runProvisioningTest: false,
      } as never)

      const blocking = (result.steps ?? []).filter(
        (step: { success: boolean }) => !step.success,
      )

      // A run that never reached `mail_bootstrap` did nothing, whatever it
      // reports. Trusting `success` alone is what made twelve no-ops look like
      // twelve successes.
      const ranBootstrap = (result.steps ?? []).some(
        (step: { step: string }) => step.step === 'mail_bootstrap',
      )

      if (result.success && ranBootstrap) {
        ok += 1
        console.log(`  ${s.name.padEnd(9)} ok`)
      } else if (result.success && !ranBootstrap) {
        failed.push({
          name: s.name,
          error: 'reported success but never ran mail_bootstrap',
        })
        console.log(`  ${s.name.padEnd(9)} NO-OP — mail_bootstrap never ran`)
      } else {
        const why = blocking
          .map(
            (b: { step: string; error?: string }) =>
              `${b.step}: ${b.error ?? 'failed'}`,
          )
          .join('; ')
        failed.push({
          name: s.name,
          error: why || 'bootstrap reported failure',
        })
        console.log(`  ${s.name.padEnd(9)} FAILED — ${why.slice(0, 90)}`)
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      failed.push({ name: s.name, error: msg })
      console.log(`  ${s.name.padEnd(9)} FAILED — ${msg.slice(0, 90)}`)
    }
  }

  console.log(`\nBootstrapped ${ok}, failed ${failed.length}\n`)
  return failed.length ? 1 : 0
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(
      `\nBootstrap failed: ${error instanceof Error ? error.message : error}`,
    )
    process.exit(2)
  })

import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Stand up the authoritative nameserver pair.
 *
 * Today ns1 and ns2 both resolve to 46.224.61.102 — the box that sends the
 * mail. That is why deprovisioning it takes all 90 domains off the internet
 * rather than just stopping mail. These two hosts run PowerDNS and nothing
 * else, in two locations, so that a future mail rotation is an MX edit.
 *
 * Writes nothing to DNS and delegates nothing. The hosts serve no domain until
 * their answers have been diffed against the live nameservers deliberately.
 *
 *   pnpm cli:provision-dns-pair                 # dry run
 *   pnpm cli:provision-dns-pair --apply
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

// config/index.ts parses REDIS_URL with a zod url format and throws at import
// time if it is malformed. Nothing here touches Redis, so a placeholder keeps
// an unrelated env problem from blocking provisioning.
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
  // Dynamic so the REDIS_URL shim above is in place before config is parsed.
  const { db } = await import('@/lib/db')
  const infra = await import('@/services/infrastructure.service')
  const { decryptSecret } = await import('@/lib/secrets')
  const { provisionDnsPair } = await import(
    '@/services/dns-provision.orchestrator'
  )

  const apply = process.argv.includes('--apply')
  const nsDomain = argOf('domain') ?? 'smtpinfra.com'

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

  if (!org) {
    throw new Error(
      'No organization has an active Hetzner provider. Register one: pnpm cli:register-provider --provider=hetzner',
    )
  }

  const provider = await infra.resolveActiveProvider(org, 'hetzner')
  if (!provider) throw new Error(`No active Hetzner provider for org ${org}`)

  const apiKey = decryptSecret(provider.encryptedApiKey)

  // A nameserver with no SSH key is unreachable: PowerDNS is managed over SSH
  // and its API binds 127.0.0.1, so there is no second way in.
  const { ssh_keys: sshKeys } = (await fetch(
    'https://api.hetzner.cloud/v1/ssh_keys',
    { headers: { Authorization: `Bearer ${apiKey}` } },
  ).then((r) => r.json())) as { ssh_keys: { id: number; name: string }[] }

  if (sshKeys.length === 0) {
    throw new Error(
      'No SSH key on the Hetzner account. Upload one first — a nameserver provisioned without one cannot be managed at all.',
    )
  }

  // The account also holds keys belonging to unrelated projects. Authorizing
  // those on a nameserver would widen who can reach it for no reason, so
  // prefer this platform's own key and only fall back if it is absent.
  const keyFilter = argOf('ssh-key')
  const chosenKeys = keyFilter
    ? sshKeys.filter((k) => k.name === keyFilter)
    : sshKeys.filter((k) => k.name.includes('smtpinfra'))

  const sshKeysToUse = chosenKeys.length > 0 ? chosenKeys : sshKeys
  if (keyFilter && chosenKeys.length === 0) {
    throw new Error(
      `No SSH key named ${keyFilter}. Present: ${sshKeys.map((k) => k.name).join(', ')}`,
    )
  }

  console.log(`org        : ${org}`)
  console.log(`ns domain  : ${nsDomain}`)
  console.log(`ssh keys   : ${sshKeysToUse.map((k) => k.name).join(', ')}`)
  console.log(
    `mode       : ${apply ? 'APPLY (creates billable servers)' : 'dry run'}\n`,
  )

  const hosts = await provisionDnsPair(org, nsDomain, {
    sshKeyIds: sshKeysToUse.map((k) => k.id),
    dryRun: !apply,
  })

  console.log(`\n${apply ? 'PROVISIONED' : 'DRY RUN — nothing created'}:`)
  for (const h of hosts) {
    console.log(
      `  ${h.fqdn.padEnd(22)} ${h.ipv4.padEnd(16)} ${h.location.padEnd(6)} hetzner#${h.hetznerServerId}`,
    )
  }

  if (apply) {
    console.log(
      '\nNext: add these A records in Cloudflare on smtpinfra.com (DNS only, not proxied):',
    )
    for (const h of hosts) {
      console.log(
        `  A  ${h.fqdn.replace(`.${nsDomain}`, '').padEnd(4)} ${h.ipv4}`,
      )
    }
    console.log(
      '\nNothing is delegated to these hosts yet, and nothing should be until',
    )
    console.log('their answers have been diffed against the live nameservers.')
  }

  process.exit(0)
}

main().catch((error) => {
  console.error('FAILED:', error instanceof Error ? error.message : error)
  process.exit(1)
})

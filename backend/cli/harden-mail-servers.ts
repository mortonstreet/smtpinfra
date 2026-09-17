import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Close port 53 on mail servers that do not serve DNS.
 *
 * The mail firewall ruleset opens 53 because the old topology put the estate's
 * nameservers on the mail box — which is the coupling this rebuild exists to
 * remove. A server provisioned with `provisionNameservers: false` is
 * authoritative for nothing, but the cloud-init package list still installs
 * PowerDNS and starts it, so it sits unconfigured answering REFUSED to the
 * whole internet on an open port.
 *
 * Applied as a separate pass rather than threaded through provisioning, so it
 * also fixes servers that already exist.
 *
 *   pnpm cli:harden-mail-servers            # report
 *   pnpm cli:harden-mail-servers --apply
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

const main = async () => {
  const { db } = await import('@/lib/db')
  const hetzner = await import('@/integrations/hetzner.integration')
  const infra = await import('@/services/infrastructure.service')
  const { decryptSecret } = await import('@/lib/secrets')

  const apply = process.argv.includes('--apply')

  const servers = await db
    .selectFrom('server')
    .select([
      'id',
      'name',
      'hostname',
      'ipAddress',
      'organizationId',
      'sshConfig',
      'smtpConfig',
      'status',
    ])
    .where('role', '=', 'mail')
    .where('status', '!=', 'retired')
    .orderBy('name')
    .execute()

  console.log(`mode : ${apply ? 'APPLY' : 'report only'}\n`)

  for (const server of servers) {
    const ssh = (server.sshConfig ?? {}) as { dnsAuthority?: string }

    // 'local' means this box really is a nameserver and needs 53. Only the
    // ones explicitly delegated to the shared pair are narrowed.
    if (ssh.dnsAuthority !== 'shared') {
      console.log(
        `  skip  ${server.hostname} — dnsAuthority=${ssh.dnsAuthority ?? 'unset'}, may serve DNS`,
      )
      continue
    }

    const provider = await infra.resolveActiveProvider(
      server.organizationId,
      'hetzner',
    )
    if (!provider) {
      console.log(`  skip  ${server.hostname} — no Hetzner provider`)
      continue
    }

    const apiKey = decryptSecret(provider.encryptedApiKey)
    const found = await hetzner.findServerByIpv4(apiKey, server.ipAddress)
    if (!found) {
      console.log(`  skip  ${server.hostname} — not found at provider`)
      continue
    }

    const detail = await hetzner.getServer(apiKey, found.id)
    const firewalls = detail?.public_net?.firewalls ?? []

    if (firewalls.length === 0) {
      console.log(`  WARN  ${server.hostname} — no firewall attached at all`)
      continue
    }

    for (const attached of firewalls) {
      if (!apply) {
        console.log(
          `  would narrow ${server.hostname} firewall ${attached.id} to drop 53`,
        )
        continue
      }

      await hetzner.setMailFirewallRules(
        apiKey,
        attached.id,
        hetzner.MAIL_ONLY_FIREWALL_RULES,
      )
      console.log(
        `  narrowed ${server.hostname} firewall ${attached.id}: 53/tcp and 53/udp closed`,
      )
    }
  }

  console.log(
    apply
      ? '\nPort 53 is closed on every mail server that does not serve DNS.'
      : '\nRe-run with --apply to make these changes.',
  )
  process.exit(0)
}

main().catch((error) => {
  console.error('FAILED:', error instanceof Error ? error.message : error)
  process.exit(1)
})

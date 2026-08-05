import '@/lib/load-env'
import * as serverRepository from '@/repositories/server.repository'
import {
  provisionDomain,
  deprovisionDomain,
} from '@/services/dns-provision.service'
import { shutdownCli } from './shutdown'

/**
 * Operator CLI for the per-domain flow — the "below server level" half of the
 * feature map: generate the DKIM keypair, publish the zone (A, AAAA, NS, MX,
 * SPF, DKIM, DMARC), wire the OpenDKIM tables and add the Postfix virtual
 * domain.
 *
 * This is provider-agnostic. It reaches the server over SSH and never calls
 * Hetzner or Contabo, so it behaves identically whichever provider the box came
 * from.
 *
 * Unlike the server provisioning CLI, this performs the work synchronously
 * rather than enqueuing it — there is no queue involved and nothing is bought,
 * so there is no double-execution hazard.
 *
 *   plan         read-only; prints what would be provisioned and where
 *   provision    generates DKIM and publishes the zone
 *   deprovision  removes the zone, keys and Postfix entries
 *
 * The zone lands on the server's own PowerDNS when the server was launched with
 * dedicated nameservers. Nothing resolves until the domain's nameservers are
 * pointed at those hosts at the domain's own registrar — that is the customer's
 * step, not the platform's, so `plan` prints the exact values to hand them.
 */

type Command = 'plan' | 'provision' | 'deprovision'

function getArg(name: string) {
  const index = process.argv.findIndex((arg) => arg === `--${name}`)
  if (index < 0) return undefined
  return process.argv[index + 1]
}

function requireArg(name: string) {
  const value = getArg(name)
  if (!value) throw new Error(`--${name} is required`)
  return value
}

const hasFlag = (name: string) => process.argv.includes(`--${name}`)
const print = (value: unknown) => console.log(JSON.stringify(value, null, 2))

const normalizeHost = (host: string) =>
  host.trim().toLowerCase().replace(/\.+$/, '')

async function resolveServer(organizationId: string) {
  const serverId = getArg('server-id')
  if (serverId) {
    const server = await serverRepository.findById(organizationId, serverId)
    if (!server) throw new Error(`Server ${serverId} not found`)
    return server
  }

  const hostname = requireArg('server-hostname')
  const server = await serverRepository.findByHostnameGlobal(
    normalizeHost(hostname),
  )
  if (!server) throw new Error(`Server not found for hostname ${hostname}`)
  if (server.organizationId !== organizationId) {
    throw new Error(`Server ${hostname} belongs to a different organization`)
  }
  return server
}

async function runPlan() {
  const organizationId = requireArg('organization-id')
  const domain = normalizeHost(requireArg('domain'))
  const server = await resolveServer(organizationId)

  const sshConfig = (server.sshConfig ?? {}) as Record<string, unknown>
  const nameservers = Array.isArray(sshConfig.nameservers)
    ? (sshConfig.nameservers as Array<{ host?: string }>)
        .map((entry) => entry?.host)
        .filter(Boolean)
    : []

  print({
    command: 'plan',
    domain,
    server: {
      id: server.id,
      hostname: server.hostname,
      ipAddress: server.ipAddress,
      provider: server.provider,
      dnsAuthority: sshConfig.dnsAuthority ?? 'unknown',
    },
    zoneWillBePublishedTo:
      sshConfig.dnsAuthority === 'local'
        ? `PowerDNS on ${server.hostname} itself`
        : 'the shared PowerDNS targets',
    delegationRequired: nameservers,
    note: nameservers.length
      ? `Nothing resolves until ${domain} delegates to ${nameservers.join(', ')} at its own registrar. That is a customer action; the platform does not change registry nameservers.`
      : 'This server advertises no dedicated nameservers; the zone goes to the shared targets.',
  })
}

async function runProvision() {
  const organizationId = requireArg('organization-id')
  const domain = normalizeHost(requireArg('domain'))
  const server = await resolveServer(organizationId)

  const result = await provisionDomain(
    organizationId,
    server.id,
    domain,
    undefined,
    server.clientId,
  )

  print({
    command: 'provision',
    domain,
    server: { id: server.id, hostname: server.hostname },
    success: result.success,
    dkim: result.dkimPublicKey
      ? {
          selector: result.dkimSelector,
          host: `${result.dkimSelector}._domainkey.${domain}`,
        }
      : null,
    steps: result.steps,
    dnsRecords: result.dnsRecords,
  })
}

async function runDeprovision() {
  const organizationId = requireArg('organization-id')
  const domain = normalizeHost(requireArg('domain'))
  const server = await resolveServer(organizationId)

  if (!hasFlag('yes')) {
    throw new Error(
      `Refusing to deprovision ${domain} without --yes. This deletes its zone, DKIM keys and Postfix entries.`,
    )
  }

  const steps = await deprovisionDomain(organizationId, server.id, domain)
  print({ command: 'deprovision', domain, steps })
}

async function main() {
  const command = (process.argv[2] ?? 'plan') as Command

  switch (command) {
    case 'plan':
      return runPlan()
    case 'provision':
      return runProvision()
    case 'deprovision':
      return runDeprovision()
    default:
      throw new Error(
        `Unsupported command: ${command}. Expected plan | provision | deprovision`,
      )
  }
}

main()
  .then(() => shutdownCli(0))
  .catch((error) => {
    console.error(error)
    return shutdownCli(1)
  })

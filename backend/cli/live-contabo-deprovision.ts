import '@/lib/load-env'
import { shutdownCli } from './shutdown'
import * as serverRepository from '@/repositories/server.repository'
import * as domainRepository from '@/repositories/domain.repository'
import * as inboxRepository from '@/repositories/inbox.repository'
import * as infrastructureService from '@/services/infrastructure.service'

/**
 * Operator CLI for cancelling a Contabo mail server.
 *
 * This is NOT the Hetzner story. Deleting a Hetzner server stops hourly billing
 * at once; cancelling a Contabo instance stops billing only at the END of the
 * prepaid term, and no refund is issued. So there is nothing to save by
 * cancelling early — the box stays useful until the term runs out.
 *
 *   status        read-only; shows the server and what is still attached to it
 *   deprovision   cancels the instance. Requires --yes-no-refund.
 */

type Command = 'status' | 'deprovision'

function getArg(name: string) {
  const index = process.argv.findIndex((arg) => arg === `--${name}`)
  if (index < 0) return undefined
  return process.argv[index + 1]
}

function hasFlag(name: string) {
  return process.argv.includes(`--${name}`)
}

const print = (value: unknown) => console.log(JSON.stringify(value, null, 2))

async function resolveServer() {
  const hostname = getArg('hostname')
  const serverId = getArg('server-id')
  const organizationIdArg = getArg('organization-id')

  if (!hostname && !serverId) {
    throw new Error('Provide either --hostname or --server-id')
  }

  if (hostname) {
    const server = await serverRepository.findByHostnameGlobal(
      hostname.trim().toLowerCase().replace(/\.+$/, ''),
    )
    if (!server) {
      throw new Error(`Server not found for hostname ${hostname}`)
    }
    return server
  }

  if (!organizationIdArg) {
    throw new Error('--organization-id is required when using --server-id')
  }

  const server = await serverRepository.findById(organizationIdArg, serverId!)
  if (!server) {
    throw new Error(`Server not found for id ${serverId}`)
  }
  return server
}

async function runStatus() {
  const server = await resolveServer()
  const domains = await domainRepository.findByServerId(
    server.organizationId,
    server.id,
  )
  const inboxes = await inboxRepository.findByServerId(
    server.organizationId,
    server.id,
  )

  const blockers: string[] = []
  if (server.provider !== 'contabo') {
    blockers.push(
      `Server provider is "${server.provider}", not contabo — use the matching deprovision script`,
    )
  }
  if (domains.length > 0) {
    blockers.push(`${domains.length} domain(s) still attached`)
  }
  if (inboxes.length > 0) {
    blockers.push(`${inboxes.length} inbox(es) still attached`)
  }

  print({
    command: 'status',
    server: {
      id: server.id,
      organizationId: server.organizationId,
      clientId: server.clientId,
      provider: server.provider,
      name: server.name,
      hostname: server.hostname,
      ipAddress: server.ipAddress,
      status: server.status,
    },
    attached: {
      domains: domains.map((domain) => ({ id: domain.id, name: domain.name })),
      inboxes: inboxes.map((inbox) => ({ id: inbox.id, email: inbox.email })),
    },
    canDeprovision: blockers.length === 0,
    blockers,
    note: 'Cancelling stops billing at the end of the prepaid term, with no refund — there is no cost saving in cancelling early.',
  })
}

async function runDeprovision() {
  const server = await resolveServer()

  if (!hasFlag('yes-no-refund')) {
    throw new Error(
      'Refusing to deprovision without --yes-no-refund. Cancellation takes effect at the end of the paid term and no refund is issued. Run "status" first.',
    )
  }

  const result = await infrastructureService.deprovisionContaboMailServer({
    organizationId: server.organizationId,
    serverId: server.id,
    acknowledgeNoRefund: true,
  })

  print({
    command: 'deprovision',
    server: {
      id: server.id,
      organizationId: server.organizationId,
      hostname: server.hostname,
      ipAddress: server.ipAddress,
    },
    result,
  })
}

async function main() {
  const command = (process.argv[2] ?? 'status') as Command

  switch (command) {
    case 'status':
      return runStatus()
    case 'deprovision':
      return runDeprovision()
    default:
      throw new Error(
        `Unsupported command: ${command}. Expected status | deprovision`,
      )
  }
}

main()
  .then(() => shutdownCli(0))
  .catch((error) => {
    console.error(error)
    return shutdownCli(1)
  })

import '@/lib/load-env'
import * as serverRepository from '@/repositories/server.repository'
import * as domainRepository from '@/repositories/domain.repository'
import * as inboxRepository from '@/repositories/inbox.repository'
import * as infrastructureService from '@/services/infrastructure.service'

type Command = 'status' | 'deprovision'

function getArg(name: string) {
  const index = process.argv.findIndex((arg) => arg === `--${name}`)
  if (index < 0) return undefined
  return process.argv[index + 1]
}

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

  console.log(
    JSON.stringify(
      {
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
          domains: domains.map((domain) => ({
            id: domain.id,
            name: domain.name,
          })),
          inboxes: inboxes.map((inbox) => ({
            id: inbox.id,
            email: inbox.email,
          })),
        },
        canDeprovision:
          server.provider === 'hetzner' &&
          domains.length === 0 &&
          inboxes.length === 0,
      },
      null,
      2,
    ),
  )
}

async function runDeprovision() {
  const server = await resolveServer()
  const result = await infrastructureService.deprovisionHetznerMailServer({
    organizationId: server.organizationId,
    serverId: server.id,
  })

  console.log(
    JSON.stringify(
      {
        server: {
          id: server.id,
          organizationId: server.organizationId,
          hostname: server.hostname,
          ipAddress: server.ipAddress,
        },
        result,
      },
      null,
      2,
    ),
  )
}

async function main() {
  const command = (process.argv[2] ?? 'status') as Command

  if (command === 'status') {
    await runStatus()
    return
  }

  if (command === 'deprovision') {
    await runDeprovision()
    return
  }

  throw new Error(`Unsupported command: ${command}`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

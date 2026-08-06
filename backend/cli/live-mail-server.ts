import dotenv from 'dotenv'
import type { ServerLaunchProviderId } from '@shared/types'
import type { ProvisionMailServerRequest } from '@shared/types/src/requests/infrastructure'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

type Command =
  | 'context'
  | 'preflight'
  | 'provision'
  | 'status'
  | 'deprovision'
  | 'roundtrip'
type LiveProvider = Extract<ServerLaunchProviderId, 'hetzner' | 'vultr'>

const LIVE_PROVIDERS = new Set<ServerLaunchProviderId>(['hetzner', 'vultr'])

function getArg(name: string) {
  const index = process.argv.findIndex((arg) => arg === `--${name}`)
  if (index < 0) return undefined
  return process.argv[index + 1]
}

function hasFlag(name: string) {
  return process.argv.includes(`--${name}`)
}

function requireArg(name: string) {
  const value = getArg(name)?.trim()
  if (!value) throw new Error(`Missing required --${name}`)
  return value
}

function assertValidUrl(value: string | undefined) {
  if (!value?.trim()) return false
  try {
    new URL(value)
    return true
  } catch {
    return false
  }
}

function normalizeCliEnv() {
  if (process.env.REDIS_URL && !assertValidUrl(process.env.REDIS_URL)) {
    console.warn(
      'REDIS_URL is not a valid URL; using redis://localhost:6379 for this CLI run.',
    )
    process.env.REDIS_URL = 'redis://localhost:6379'
  }
}

function parseProvider(): LiveProvider {
  const provider = requireArg('provider') as ServerLaunchProviderId
  if (!LIVE_PROVIDERS.has(provider)) {
    throw new Error('Use --provider hetzner or --provider vultr')
  }
  return provider as LiveProvider
}

function parseSshKeyIds() {
  return (
    getArg('ssh-key-ids')
      ?.split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => (/^\d+$/.test(item) ? Number(item) : item)) ?? []
  )
}

function normalizeHostname(hostname: string) {
  return hostname.trim().toLowerCase().replace(/\.+$/, '')
}

function assertConfirmedLive(command: Command) {
  if (
    ['provision', 'deprovision', 'roundtrip'].includes(command) &&
    !hasFlag('confirm-live')
  ) {
    throw new Error(
      `Add --confirm-live to acknowledge ${command} will create and/or delete billable cloud resources.`,
    )
  }
}

function buildProvisionRequest(): ProvisionMailServerRequest {
  const provider = parseProvider()
  const buildId =
    getArg('build-id') ?? (provider === 'hetzner' ? 'cax11' : 'vc2-1c-1gb')

  return {
    organizationId: requireArg('organization-id'),
    clientId: requireArg('client-id'),
    provider,
    providerId: getArg('provider-id'),
    name: getArg('name'),
    hostname: getArg('hostname')?.trim()
      ? normalizeHostname(getArg('hostname')!)
      : undefined,
    nameserverLabel: getArg('label'),
    buildId,
    region: getArg('region'),
    location: getArg('location'),
    sshKeyIds: parseSshKeyIds(),
    createFirewall: !hasFlag('skip-firewall'),
    provisionNameservers: !hasFlag('skip-nameservers'),
    startAfterCreate: !hasFlag('no-start'),
  }
}

async function loadRuntime() {
  normalizeCliEnv()
  const [
    infrastructureService,
    serverRepository,
    clientRepository,
    domainRepository,
    inboxRepository,
    dbModule,
  ] = await Promise.all([
    import('@/services/infrastructure.service'),
    import('@/repositories/server.repository'),
    import('@/repositories/client.repository'),
    import('@/repositories/domain.repository'),
    import('@/repositories/inbox.repository'),
    import('@/lib/db'),
  ])

  return {
    infrastructureService,
    serverRepository,
    clientRepository,
    domainRepository,
    inboxRepository,
    db: dbModule.db,
  }
}

async function resolveServer(runtime: Awaited<ReturnType<typeof loadRuntime>>) {
  const hostname = getArg('hostname')
  const serverId = getArg('server-id')
  const organizationId = getArg('organization-id')

  if (!hostname && !serverId) {
    throw new Error('Provide --hostname or --server-id')
  }

  if (hostname) {
    const server = await runtime.serverRepository.findByHostnameGlobal(
      normalizeHostname(hostname),
    )
    if (!server) throw new Error(`Server not found for hostname ${hostname}`)
    return server
  }

  if (!organizationId) {
    throw new Error('--organization-id is required with --server-id')
  }

  const server = await runtime.serverRepository.findById(
    organizationId,
    serverId!,
  )
  if (!server) throw new Error(`Server not found for id ${serverId}`)
  return server
}

async function runContext(runtime: Awaited<ReturnType<typeof loadRuntime>>) {
  const organizationId = getArg('organization-id')
  const organizations = await runtime.db
    .selectFrom('organization')
    .select(['id', 'name', 'slug'])
    .orderBy('createdAt', 'desc')
    .limit(20)
    .execute()

  const clients = organizationId
    ? await runtime.clientRepository.findAll(organizationId, { limit: 50 })
    : []
  const providers = organizationId
    ? await runtime.infrastructureService.listProviders(organizationId)
    : []
  const dnsTargets = organizationId
    ? await runtime.infrastructureService.listDnsTargets(organizationId)
    : []

  console.log(
    JSON.stringify(
      {
        organizations,
        clients: clients.map((client) => ({
          id: client.id,
          name: client.name,
          slug: client.slug,
        })),
        providers: providers.map((provider) => ({
          id: provider.id,
          provider: provider.provider,
          name: provider.name,
          isActive: provider.isActive,
          hasApiKey: provider.hasApiKey,
          source: provider.source,
          config: provider.config,
        })),
        dnsTargets: dnsTargets.map((target) => ({
          id: target.id,
          name: target.name,
          host: target.host,
          port: target.port,
          isActive: target.isActive,
          isDefault: target.isDefault,
          hasApiKey: target.hasApiKey,
        })),
      },
      null,
      2,
    ),
  )
}

async function runPreflight(runtime: Awaited<ReturnType<typeof loadRuntime>>) {
  const request = buildProvisionRequest()
  const result =
    await runtime.infrastructureService.preflightMailServerProvision(request)
  console.log(JSON.stringify(result, null, 2))
}

async function runProvision(runtime: Awaited<ReturnType<typeof loadRuntime>>) {
  const request = buildProvisionRequest()
  const preflight =
    await runtime.infrastructureService.preflightMailServerProvision(request)
  const result =
    await runtime.infrastructureService.provisionMailServer(request)
  console.log(JSON.stringify({ preflight, result }, null, 2))

  if ('error' in result) {
    throw new Error(result.error)
  }
}

async function runStatus(runtime: Awaited<ReturnType<typeof loadRuntime>>) {
  const server = await resolveServer(runtime)
  const [domains, inboxes] = await Promise.all([
    runtime.domainRepository.findByServerId(server.organizationId, server.id),
    runtime.inboxRepository.findByServerId(server.organizationId, server.id),
  ])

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
          sshConfig: server.sshConfig,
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
          ['hetzner', 'vultr'].includes(server.provider ?? '') &&
          domains.length === 0 &&
          inboxes.length === 0,
      },
      null,
      2,
    ),
  )
}

async function runDeprovision(
  runtime: Awaited<ReturnType<typeof loadRuntime>>,
) {
  const server = await resolveServer(runtime)
  const result = await runtime.infrastructureService.deprovisionMailServer({
    organizationId: server.organizationId,
    serverId: server.id,
    acknowledgeNoRefund: true,
  })
  console.log(JSON.stringify({ serverId: server.id, result }, null, 2))

  if ('error' in result) {
    throw new Error(result.error)
  }
}

async function runRoundtrip(runtime: Awaited<ReturnType<typeof loadRuntime>>) {
  const request = buildProvisionRequest()
  const preflight =
    await runtime.infrastructureService.preflightMailServerProvision(request)
  const provisionResult =
    await runtime.infrastructureService.provisionMailServer(request)
  if ('error' in provisionResult) {
    console.log(JSON.stringify({ preflight, provisionResult }, null, 2))
    throw new Error(provisionResult.error)
  }
  if (!('server' in provisionResult)) {
    console.log(JSON.stringify({ preflight, provisionResult }, null, 2))
    throw new Error('Provisioning did not return a server to deprovision')
  }

  const deprovisionResult =
    await runtime.infrastructureService.deprovisionMailServer({
      organizationId: request.organizationId,
      serverId: provisionResult.server.id,
      acknowledgeNoRefund: true,
    })
  console.log(
    JSON.stringify(
      {
        preflight,
        provisionResult,
        deprovisionResult,
      },
      null,
      2,
    ),
  )

  if ('error' in deprovisionResult) {
    throw new Error(deprovisionResult.error)
  }
}

async function main() {
  const command = (process.argv[2] ?? 'context') as Command
  if (
    ![
      'context',
      'preflight',
      'provision',
      'status',
      'deprovision',
      'roundtrip',
    ].includes(command)
  ) {
    throw new Error(`Unsupported command: ${command}`)
  }
  assertConfirmedLive(command)

  const runtime = await loadRuntime()
  if (command === 'context') await runContext(runtime)
  if (command === 'preflight') await runPreflight(runtime)
  if (command === 'provision') await runProvision(runtime)
  if (command === 'status') await runStatus(runtime)
  if (command === 'deprovision') await runDeprovision(runtime)
  if (command === 'roundtrip') await runRoundtrip(runtime)
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })

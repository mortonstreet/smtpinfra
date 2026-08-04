import '@/lib/load-env'
import { config } from '@/config'
import * as clientRepository from '@/repositories/client.repository'
import * as infrastructureRepository from '@/repositories/infrastructure.repository'
import * as infrastructureService from '@/services/infrastructure.service'
import * as powerdns from '@/integrations/powerdns.integration'
import * as hetzner from '@/integrations/hetzner.integration'

type Command = 'preflight' | 'launch'

function getArg(name: string) {
  const index = process.argv.findIndex((arg) => arg === `--${name}`)
  if (index < 0) return undefined
  return process.argv[index + 1]
}

async function runPreflight() {
  const apiKey = config.infrastructureProviders.hetzner.apiKey
  if (!apiKey) {
    throw new Error('HETZNER_API_KEY is not configured')
  }

  const verify = await hetzner.verifyApiKey(apiKey)
  const sshKeys = await hetzner.getSshKeyPublicKeys(
    apiKey,
    config.infrastructureProviders.hetzner.defaultSshKeyIds,
  )
  const pdnsTarget = { host: '87.99.137.177', port: 22 }
  const pdnsApiKey = await powerdns.getApiKey(
    pdnsTarget,
    config.powerdns.apiKey,
  )
  const pdnsServer = await powerdns.getLocalServer(pdnsTarget, pdnsApiKey)

  console.log(
    JSON.stringify(
      {
        verify,
        sshKeyCount: sshKeys.length,
        pdns: {
          target: pdnsTarget,
          apiKeyLoaded: Boolean(pdnsApiKey),
          server: pdnsServer,
        },
      },
      null,
      2,
    ),
  )
}

async function ensureSharedDnsTarget(organizationId: string) {
  const existing =
    await infrastructureRepository.listActiveDnsTargets(organizationId)
  if (existing.length > 0) {
    return existing
  }

  await infrastructureService.upsertDnsTarget({
    organizationId,
    name: 'shared-smtpinfra-pdns',
    host: '87.99.137.177',
    port: 22,
    publicIp: '87.99.137.177',
    isActive: true,
    isDefault: true,
  })

  return infrastructureRepository.listActiveDnsTargets(organizationId)
}

async function runLaunch() {
  const organizationId = getArg('organization-id')
  const clientId = getArg('client-id')
  const nameserverLabel = getArg('label') ?? 'mortonstreet-live'
  const serverType = (getArg('server-type') ?? 'cax11') as 'cax11' | 'cx33'
  const location = (getArg('location') ?? 'nbg1') as
    | 'nbg1'
    | 'fsn1'
    | 'hel1'
    | 'ash'
    | 'hil'
    | 'sin'

  if (!organizationId || !clientId) {
    throw new Error(
      'launch requires --organization-id and --client-id arguments',
    )
  }

  const client = await clientRepository.findById(organizationId, clientId)
  if (!client) {
    throw new Error('Client not found for live launch')
  }

  const dnsTargets = await ensureSharedDnsTarget(organizationId)
  const result = await infrastructureService.provisionHetznerMailServer({
    organizationId,
    clientId,
    nameserverLabel,
    location,
    serverType,
    budgetTier: serverType === 'cax11' ? 'usd_5' : 'usd_6',
    image: 'ubuntu-24.04',
    sshKeyIds: [],
    createFirewall: true,
    provisionNameservers: true,
    startAfterCreate: true,
  })

  console.log(
    JSON.stringify(
      {
        client: {
          id: client.id,
          name: client.name,
          slug: client.slug,
        },
        dnsTargetCount: dnsTargets.length,
        result,
      },
      null,
      2,
    ),
  )
}

async function main() {
  const command = (process.argv[2] ?? 'preflight') as Command

  if (command === 'preflight') {
    await runPreflight()
    return
  }

  if (command === 'launch') {
    await runLaunch()
    return
  }

  throw new Error(`Unsupported command: ${command}`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

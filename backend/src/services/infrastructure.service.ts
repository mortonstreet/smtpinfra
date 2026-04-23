import { config } from '@/config'
import * as cloudflare from '@/integrations/cloudflare.integration'
import * as hetzner from '@/integrations/hetzner.integration'
import * as porkbun from '@/integrations/porkbun.integration'
import * as powerdns from '@/integrations/powerdns.integration'
import * as infrastructureRepository from '@/repositories/infrastructure.repository'
import * as clientRepository from '@/repositories/client.repository'
import * as serverRepository from '@/repositories/server.repository'
import * as reputationRepository from '@/repositories/reputation.repository'
import { createLog } from '@/repositories/log.repository'
import { addIpBlacklistCheck } from '@/queues'
import { decryptSecret, encryptSecret } from '@/lib/secrets'
import logger from '@/lib/logger'
import {
  MAIL_HEALTH_SCRIPT,
  MAIL_SERVER_PACKAGES,
  buildMailSecurityScript,
  indentBlock,
} from '@/services/mail-server-bootstrap'
import type { SshTarget } from '@/integrations/ssh.integration'
import type {
  CreateDeliverabilitySignalRequest,
  ProvisionHetznerMailServerRequest,
  UpsertDnsTargetRequest,
  UpsertInfrastructureProviderRequest,
} from '@shared/types/src/requests/infrastructure'
import type {
  DBClientDnsNamespace,
  DBDnsTarget,
  DBInfrastructureProvider,
  DBProvisioningJob,
} from '@shared/db/src/types'

export type DnsProvisionTarget = {
  label: string
  target: SshTarget
  pdnsApiKey?: string
  source: 'shared' | 'db'
}

type ClientNameserver = {
  host: string
  ip?: string
  ipv6?: string
}

type InfrastructureProviderName = 'hetzner' | 'cloudflare' | 'porkbun'
type InfrastructureProviderSource = 'settings' | 'environment'
type ResolvedInfrastructureProvider = DBInfrastructureProvider & {
  source: InfrastructureProviderSource
}

const DEFAULT_SMTP_PORT = 587
const DEFAULT_IMAP_PORT = 993
const ENV_PROVIDER_DATE = new Date(0)
const ENV_PROVIDER_IDS = {
  hetzner: 'env:hetzner',
  cloudflare: 'env:cloudflare',
  porkbun: 'env:porkbun',
} satisfies Record<InfrastructureProviderName, string>

const HETZNER_MAIL_SERVER_BUDGETS = {
  usd_5: {
    label: '$5/mo mail server',
    defaultServerType: 'cax11',
    allowedServerTypes: ['cax11'],
  },
  usd_6: {
    label: '$6/mo mail server',
    defaultServerType: 'cx33',
    allowedServerTypes: ['cax11', 'cx33'],
  },
} as const
const SUPPORTED_HETZNER_MAIL_SERVER_TYPES = ['cax11', 'cx33'] as const

const normalizeHost = (host: string) =>
  host.trim().toLowerCase().replace(/\.+$/, '')

const slugifyLabel = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const parseRecord = (value: unknown): Record<string, unknown> => {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {}
    } catch {
      return {}
    }
  }
  return typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

const parseString = (
  value: unknown,
  fallback: string | undefined = undefined,
) => {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

const parseStringArray = (value: unknown): Array<string | number> => {
  if (!Array.isArray(value)) return []
  return value.filter(
    (item): item is string | number =>
      (typeof item === 'string' && item.trim().length > 0) ||
      (typeof item === 'number' && Number.isFinite(item)),
  )
}

const yamlSingleQuote = (value: string) => `'${value.replace(/'/g, "''")}'`

const parseNumber = (
  value: unknown,
  fallback: number | undefined = undefined,
) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return fallback
}

const compactRecord = (record: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(record).filter(([, value]) => {
      if (value === undefined || value === null) return false
      if (typeof value === 'string') return value.trim().length > 0
      if (Array.isArray(value)) return value.length > 0
      return true
    }),
  ) as Record<string, unknown>

const withSettingsSource = (
  provider: DBInfrastructureProvider,
): ResolvedInfrastructureProvider => ({
  ...provider,
  source: 'settings',
})

function buildEnvProvider(
  organizationId: string,
  providerName: InfrastructureProviderName,
): ResolvedInfrastructureProvider | undefined {
  const base = {
    id: ENV_PROVIDER_IDS[providerName],
    organizationId,
    provider: providerName,
    name: 'coolify-env',
    isActive: true,
    lastVerifiedAt: null,
    createdAt: ENV_PROVIDER_DATE,
    updatedAt: ENV_PROVIDER_DATE,
    source: 'environment' as const,
  }

  if (providerName === 'hetzner') {
    const providerConfig = config.infrastructureProviders.hetzner
    if (!providerConfig.apiKey) return undefined

    return {
      ...base,
      encryptedApiKey: encryptSecret(providerConfig.apiKey),
      config: compactRecord({
        defaultLocation: providerConfig.defaultLocation,
        defaultServerType: providerConfig.defaultServerType,
        defaultImage: providerConfig.defaultImage,
        defaultSshKeyIds: providerConfig.defaultSshKeyIds,
      }),
    }
  }

  if (providerName === 'cloudflare') {
    const providerConfig = config.infrastructureProviders.cloudflare
    if (!providerConfig.apiKey) return undefined

    return {
      ...base,
      encryptedApiKey: encryptSecret(providerConfig.apiKey),
      config: compactRecord({
        accountId: providerConfig.accountId,
        zoneId: providerConfig.zoneId,
        zoneName: providerConfig.zoneName,
        ttl: providerConfig.ttl,
      }),
    }
  }

  const providerConfig = config.infrastructureProviders.porkbun
  if (!providerConfig.apiKey || !providerConfig.secretApiKey) {
    return undefined
  }

  return {
    ...base,
    encryptedApiKey: encryptSecret(
      JSON.stringify({
        apiKey: providerConfig.apiKey,
        secretApiKey: providerConfig.secretApiKey,
      }),
    ),
    config: compactRecord({
      domain: providerConfig.domain,
    }),
  }
}

const providerNameFromEnvId = (
  providerId: string,
): InfrastructureProviderName | undefined =>
  (Object.keys(ENV_PROVIDER_IDS) as InfrastructureProviderName[]).find(
    (providerName) => ENV_PROVIDER_IDS[providerName] === providerId,
  )

const listEnvProviders = (organizationId: string) =>
  (Object.keys(ENV_PROVIDER_IDS) as InfrastructureProviderName[])
    .map((providerName) => buildEnvProvider(organizationId, providerName))
    .filter(
      (provider): provider is ResolvedInfrastructureProvider =>
        provider !== undefined,
    )

async function resolveProviderById(organizationId: string, providerId: string) {
  const envProviderName = providerNameFromEnvId(providerId)
  if (envProviderName) {
    return buildEnvProvider(organizationId, envProviderName)
  }

  const provider = await infrastructureRepository.findProviderById(
    organizationId,
    providerId,
  )

  return provider ? withSettingsSource(provider) : undefined
}

async function resolveActiveProvider(
  organizationId: string,
  providerName: InfrastructureProviderName,
) {
  const envProvider = buildEnvProvider(organizationId, providerName)
  if (envProvider) return envProvider

  const provider = await infrastructureRepository.findActiveProvider(
    organizationId,
    providerName,
  )

  return provider ? withSettingsSource(provider) : undefined
}

const parseNameservers = (value: unknown): ClientNameserver[] => {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => {
      if (!item || typeof item !== 'object') return null
      const row = item as Record<string, unknown>
      const host = parseString(row.host)
      if (!host) return null
      const ip = parseString(row.ip)
      const ipv6 = parseString(row.ipv6)
      return {
        host,
        ...(ip ? { ip } : {}),
        ...(ipv6 ? { ipv6 } : {}),
      }
    })
    .filter((item): item is ClientNameserver => Boolean(item))
}

const decryptPorkbunCredentials = (
  provider: DBInfrastructureProvider,
): porkbun.PorkbunCredentials => {
  const decrypted = decryptSecret(provider.encryptedApiKey)
  let parsed: unknown

  try {
    parsed = JSON.parse(decrypted)
  } catch {
    parsed = null
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Stored Porkbun credentials are invalid')
  }

  const record = parsed as Record<string, unknown>
  const apiKey = parseString(record.apiKey)
  const secretApiKey = parseString(record.secretApiKey)
  if (!apiKey || !secretApiKey) {
    throw new Error('Stored Porkbun credentials are incomplete')
  }

  return { apiKey, secretApiKey }
}

function buildEncryptedProviderSecret(
  data: UpsertInfrastructureProviderRequest,
  existing?: DBInfrastructureProvider,
) {
  if (data.provider === 'porkbun') {
    const existingCredentials = existing?.encryptedApiKey
      ? decryptPorkbunCredentials(existing)
      : undefined
    const apiKey = data.apiKey?.trim() || existingCredentials?.apiKey
    const secretApiKey =
      data.secretApiKey?.trim() || existingCredentials?.secretApiKey

    if (!apiKey || !secretApiKey) {
      throw new Error('Porkbun API key and secret API key are required')
    }

    return encryptSecret(JSON.stringify({ apiKey, secretApiKey }))
  }

  if (data.apiKey?.trim()) {
    return encryptSecret(data.apiKey.trim())
  }

  if (existing?.encryptedApiKey) {
    return existing.encryptedApiKey
  }

  return null
}

function resolveBudgetedServerType(
  data: ProvisionHetznerMailServerRequest,
  providerConfig: Record<string, unknown>,
) {
  const budget = data.budgetTier
    ? HETZNER_MAIL_SERVER_BUDGETS[data.budgetTier]
    : undefined
  const configuredDefault = parseString(providerConfig.defaultServerType)
  const supportedConfiguredDefault =
    configuredDefault &&
    SUPPORTED_HETZNER_MAIL_SERVER_TYPES.includes(
      configuredDefault as (typeof SUPPORTED_HETZNER_MAIL_SERVER_TYPES)[number],
    )
      ? configuredDefault
      : undefined
  const serverType =
    data.serverType ||
    budget?.defaultServerType ||
    supportedConfiguredDefault ||
    'cax11'
  const allowedServerTypes = budget?.allowedServerTypes as
    | readonly string[]
    | undefined

  if (
    !SUPPORTED_HETZNER_MAIL_SERVER_TYPES.includes(
      serverType as (typeof SUPPORTED_HETZNER_MAIL_SERVER_TYPES)[number],
    )
  ) {
    throw new Error(
      'Automated Hetzner mail provisioning only supports CAX11 and CX33',
    )
  }

  if (
    budget &&
    allowedServerTypes &&
    !allowedServerTypes.includes(serverType)
  ) {
    throw new Error(
      `Server type ${serverType} is outside the ${budget.label} budget preset. Allowed types: ${allowedServerTypes.join(', ')}`,
    )
  }

  return {
    serverType,
    budget: budget
      ? {
          tier: data.budgetTier,
          label: budget.label,
          defaultServerType: budget.defaultServerType,
          allowedServerTypes: [...budget.allowedServerTypes],
        }
      : null,
  }
}

const isMissingInfrastructureTableError = (error: unknown) => {
  const err = error as { code?: unknown; message?: unknown }
  const message = typeof err.message === 'string' ? err.message : ''

  return (
    err.code === '42P01' ||
    message.includes('relation "dns_target" does not exist') ||
    message.includes('relation "client_dns_namespace" does not exist') ||
    message.includes('relation "provisioning_job" does not exist')
  )
}

const missingTableWarnings = new Set<string>()

function warnMissingInfrastructureTables(
  key: string,
  fallback: string,
  error: unknown,
) {
  if (missingTableWarnings.has(key)) return
  missingTableWarnings.add(key)
  logger.warn(
    { error },
    `Infrastructure DNS tables are not installed; ${fallback}`,
  )
}

async function findClientDnsNamespaceForProvisioning(
  organizationId: string,
  clientId: string,
) {
  try {
    return await infrastructureRepository.findClientDnsNamespace(
      organizationId,
      clientId,
    )
  } catch (error) {
    if (isMissingInfrastructureTableError(error)) {
      warnMissingInfrastructureTables(
        'client_dns_namespace',
        'using server or platform nameservers',
        error,
      )
      return undefined
    }
    throw error
  }
}

async function listActiveDnsTargetsForProvisioning(organizationId: string) {
  try {
    return await infrastructureRepository.listActiveDnsTargets(organizationId)
  } catch (error) {
    if (isMissingInfrastructureTableError(error)) {
      warnMissingInfrastructureTables(
        'dns_target',
        'using PDNS_TARGETS or legacy server PowerDNS fallback',
        error,
      )
      return []
    }
    throw error
  }
}

const mapProvider = (provider: ResolvedInfrastructureProvider) => ({
  id: provider.id,
  organizationId: provider.organizationId,
  provider: provider.provider,
  name: provider.name,
  config: parseRecord(provider.config),
  isActive: provider.isActive,
  lastVerifiedAt: provider.lastVerifiedAt,
  createdAt: provider.createdAt,
  updatedAt: provider.updatedAt,
  hasApiKey: Boolean(provider.encryptedApiKey),
  source: provider.source,
})

const mapDnsTarget = (target: DBDnsTarget) => ({
  id: target.id,
  organizationId: target.organizationId,
  name: target.name,
  host: target.host,
  port: target.port,
  publicIp: target.publicIp,
  nameserverHost: target.nameserverHost,
  isActive: target.isActive,
  isDefault: target.isDefault,
  metadata: parseRecord(target.metadata),
  createdAt: target.createdAt,
  updatedAt: target.updatedAt,
  hasApiKey: Boolean(target.encryptedApiKey),
})

const mapProvisioningJob = (job: DBProvisioningJob) => ({
  id: job.id,
  organizationId: job.organizationId,
  clientId: job.clientId,
  serverId: job.serverId,
  infrastructureProviderId: job.infrastructureProviderId,
  type: job.type,
  status: job.status,
  currentStep: job.currentStep,
  input: parseRecord(job.input),
  result: parseRecord(job.result),
  errorMessage: job.errorMessage,
  startedAt: job.startedAt,
  completedAt: job.completedAt,
  createdAt: job.createdAt,
  updatedAt: job.updatedAt,
})

const mapNamespace = (namespace: DBClientDnsNamespace) => ({
  id: namespace.id,
  organizationId: namespace.organizationId,
  clientId: namespace.clientId,
  baseDomain: namespace.baseDomain,
  nameservers: parseNameservers(namespace.nameservers),
  status: namespace.status,
  metadata: parseRecord(namespace.metadata),
  createdAt: namespace.createdAt,
  updatedAt: namespace.updatedAt,
})

export const listProviders = async (organizationId: string) => {
  const providers = await infrastructureRepository.listProviders(organizationId)
  return [
    ...listEnvProviders(organizationId),
    ...providers.map(withSettingsSource),
  ].map(mapProvider)
}

export const upsertProvider = async (
  data: UpsertInfrastructureProviderRequest,
) => {
  const existing = await infrastructureRepository.findActiveProvider(
    data.organizationId,
    data.provider,
  )
  const encryptedApiKey = buildEncryptedProviderSecret(data, existing)

  if (!encryptedApiKey) {
    throw new Error('API key is required for a new provider')
  }

  const provider = await infrastructureRepository.upsertProvider({
    organizationId: data.organizationId,
    provider: data.provider,
    name: data.name,
    encryptedApiKey,
    config: data.config ?? parseRecord(existing?.config),
    isActive: data.isActive ?? existing?.isActive ?? true,
    lastVerifiedAt:
      data.apiKey || data.secretApiKey
        ? null
        : (existing?.lastVerifiedAt ?? null),
  })

  return mapProvider(withSettingsSource(provider))
}

export const verifyProvider = async (
  organizationId: string,
  providerId: string,
) => {
  const provider = await resolveProviderById(organizationId, providerId)
  if (!provider) {
    throw new Error('Infrastructure provider not found')
  }

  let result: {
    valid: boolean
    message?: string
    error?: string
  }

  if (provider.provider === 'hetzner') {
    result = await hetzner.verifyApiKey(decryptSecret(provider.encryptedApiKey))
  } else if (provider.provider === 'cloudflare') {
    const providerConfig = parseRecord(provider.config)
    const tokenResult = await cloudflare.verifyApiToken(
      decryptSecret(provider.encryptedApiKey),
    )
    if (!tokenResult.valid) {
      result = tokenResult
    } else {
      const zone = await cloudflare.getZone(
        decryptSecret(provider.encryptedApiKey),
        {
          zoneId: parseString(providerConfig.zoneId),
          zoneName: parseString(
            providerConfig.zoneName,
            config.platformDns.zone,
          ),
          accountId: parseString(providerConfig.accountId),
        },
      )
      result = {
        valid: true,
        message: `Cloudflare API token verified for ${zone.name}`,
      }
    }
  } else if (provider.provider === 'porkbun') {
    result = await porkbun.verifyCredentials(
      decryptPorkbunCredentials(provider),
    )
  } else {
    throw new Error(`Unsupported infrastructure provider: ${provider.provider}`)
  }

  if (!result.valid) {
    return { provider: mapProvider(provider), ...result }
  }

  if (provider.source === 'environment') {
    return {
      provider: mapProvider({ ...provider, lastVerifiedAt: new Date() }),
      ...result,
    }
  }

  const updated = await infrastructureRepository.markProviderVerified(
    organizationId,
    providerId,
  )
  return {
    provider: updated
      ? mapProvider(withSettingsSource(updated))
      : mapProvider(provider),
    ...result,
  }
}

export const listDnsTargets = async (organizationId: string) => {
  let targets: DBDnsTarget[]
  try {
    targets = await infrastructureRepository.listDnsTargets(organizationId)
  } catch (error) {
    if (!isMissingInfrastructureTableError(error)) throw error
    warnMissingInfrastructureTables(
      'list_dns_targets',
      'returning an empty DNS target list',
      error,
    )
    targets = []
  }
  return targets.map(mapDnsTarget)
}

export const upsertDnsTarget = async (data: UpsertDnsTargetRequest) => {
  const existingTargets = await infrastructureRepository.listDnsTargets(
    data.organizationId,
  )
  const existing = existingTargets.find((target) => target.name === data.name)

  const target = await infrastructureRepository.upsertDnsTarget({
    organizationId: data.organizationId,
    name: data.name,
    host: data.host,
    port: data.port,
    publicIp: data.publicIp?.trim() || null,
    encryptedApiKey: data.apiKey
      ? encryptSecret(data.apiKey.trim())
      : (existing?.encryptedApiKey ?? null),
    nameserverHost: data.nameserverHost
      ? normalizeHost(data.nameserverHost)
      : null,
    isActive: data.isActive,
    isDefault: data.isDefault,
    metadata: data.metadata ?? parseRecord(existing?.metadata),
  })

  return mapDnsTarget(target)
}

export const resolveDbPowerDnsTargets = async (
  organizationId: string,
): Promise<DnsProvisionTarget[]> => {
  const targets = await listActiveDnsTargetsForProvisioning(organizationId)

  return targets.map((target) => ({
    label: target.name || target.host,
    target: {
      host: target.host,
      port: target.port,
    },
    pdnsApiKey: target.encryptedApiKey
      ? decryptSecret(target.encryptedApiKey)
      : undefined,
    source: 'db' as const,
  }))
}

const resolvePowerDnsTargetsForPlatform = async (
  organizationId: string,
): Promise<DnsProvisionTarget[]> => {
  const dbTargets = await resolveDbPowerDnsTargets(organizationId)
  if (dbTargets.length > 0) return dbTargets

  return config.powerdns.targets.map((target, index) => ({
    label: target.name || target.host || `shared-dns-${index + 1}`,
    target: {
      host: target.host,
      port: target.port,
    },
    pdnsApiKey: target.pdnsApiKey,
    source: 'shared' as const,
  }))
}

export const getAdvertisedNameservers = async (
  organizationId: string,
  clientId?: string | null,
): Promise<string[]> => {
  if (clientId) {
    const namespace = await findClientDnsNamespaceForProvisioning(
      organizationId,
      clientId,
    )
    const nameservers = parseNameservers(namespace?.nameservers)
      .map((nameserver) => nameserver.host)
      .filter(Boolean)
    if (nameservers.length > 0) return nameservers
  }

  const activeTargets =
    await listActiveDnsTargetsForProvisioning(organizationId)
  const targetNameservers = activeTargets
    .map((target) => target.nameserverHost)
    .filter((host): host is string => Boolean(host?.trim()))

  if (targetNameservers.length > 0) return targetNameservers.map(normalizeHost)
  if (config.powerdns.nameservers.length > 0) return config.powerdns.nameservers
  return ['ns1.smtpinfra.com', 'ns2.smtpinfra.com']
}

const publishPlatformRecords = async (
  organizationId: string,
  rrsets: powerdns.PdnsRRSet[],
) => {
  const targets = await resolvePowerDnsTargetsForPlatform(organizationId)
  if (targets.length === 0) {
    return [
      {
        success: false,
        target: 'none',
        error:
          'No DB-backed DNS targets or PDNS_TARGETS are configured for platform DNS publishing',
      },
    ]
  }

  const zoneName = config.platformDns.zone
  const nameservers = await getAdvertisedNameservers(organizationId)
  const steps = []

  for (const dnsTarget of targets) {
    try {
      const apiKey = await powerdns.getApiKey(
        dnsTarget.target,
        dnsTarget.pdnsApiKey ?? config.powerdns.apiKey,
      )
      await powerdns.createZone(
        dnsTarget.target,
        apiKey,
        zoneName,
        [
          powerdns.nsRecord(zoneName, nameservers),
          powerdns.soaRecord(
            zoneName,
            nameservers[0] ?? 'ns1.smtpinfra.com',
            Math.floor(Date.now() / 1000),
            config.platformDns.hostmaster,
          ),
          ...rrsets,
        ],
        nameservers,
      )
      steps.push({ success: true, target: dnsTarget.label })
    } catch (error) {
      steps.push({
        success: false,
        target: dnsTarget.label,
        error: error instanceof Error ? error.message : 'Unknown DNS error',
      })
    }
  }

  return steps
}

export const publishPlatformARecord = async (
  organizationId: string,
  hostname: string,
  ipAddress: string,
) => {
  return publishPlatformRecords(organizationId, [
    powerdns.aRecord(normalizeHost(hostname), ipAddress),
  ])
}

export const setHetznerReverseDnsForIp = async (
  organizationId: string,
  ipAddress: string,
  hostname: string,
) => {
  const provider = await resolveActiveProvider(organizationId, 'hetzner')
  if (!provider) {
    return {
      success: false,
      skipped: true,
      error: 'No active Hetzner provider is configured',
    }
  }

  const apiKey = decryptSecret(provider.encryptedApiKey)
  const hetznerServer = await hetzner.findServerByIpv4(apiKey, ipAddress)
  if (!hetznerServer) {
    return {
      success: false,
      skipped: true,
      error: `No Hetzner server found with IPv4 ${ipAddress}`,
    }
  }

  const action = await hetzner.changeDnsPtr(
    apiKey,
    hetznerServer.id,
    ipAddress,
    hostname,
  )

  return {
    success: true,
    skipped: false,
    hetznerServerId: hetznerServer.id,
    action,
  }
}

export const ensureClientDnsNamespace = async (
  organizationId: string,
  clientId: string,
) => {
  const client = await clientRepository.findById(organizationId, clientId)
  if (!client) {
    throw new Error('Client not found')
  }

  const baseDomain = config.platformDns.zone
  const clientSlug = slugifyLabel(client.slug || client.name) || 'client'
  const activeTargets =
    await infrastructureRepository.listActiveDnsTargets(organizationId)
  const publicTargets = activeTargets.filter((target) => target.publicIp)

  let status = 'active'
  let metadata: Record<string, unknown> = {
    strategy: 'client-branded-shared-dns',
    targetCount: activeTargets.length,
  }

  let nameservers: ClientNameserver[]
  if (publicTargets.length > 0) {
    const first = publicTargets[0]
    const second = publicTargets[1] ?? publicTargets[0]
    nameservers = [
      {
        host: `ns1.${clientSlug}.${baseDomain}`,
        ip: first.publicIp ?? undefined,
      },
      {
        host: `ns2.${clientSlug}.${baseDomain}`,
        ip: second.publicIp ?? undefined,
      },
    ]

    const dnsSteps = await publishPlatformRecords(
      organizationId,
      nameservers
        .filter((nameserver) => nameserver.ip)
        .map((nameserver) =>
          powerdns.aRecord(nameserver.host, nameserver.ip as string),
        ),
    )

    const failures = dnsSteps.filter((step) => !step.success)
    if (failures.length > 0) {
      status = 'warning'
      metadata = {
        ...metadata,
        dnsSteps,
        warning: 'A record publishing failed',
      }
    } else {
      metadata = { ...metadata, dnsSteps }
    }
  } else {
    nameservers = await getAdvertisedNameservers(organizationId)
      .then((hosts) => hosts.map((host) => ({ host })))
      .catch(() => [])
    status = nameservers.length > 0 ? 'shared' : 'pending'
    metadata = {
      ...metadata,
      warning:
        'No DNS targets with publicIp are configured; using shared/default nameserver hostnames',
    }
  }

  const existing = await infrastructureRepository.findClientDnsNamespace(
    organizationId,
    clientId,
  )

  const namespace = existing
    ? await infrastructureRepository.updateClientDnsNamespace(
        organizationId,
        clientId,
        {
          baseDomain,
          nameservers,
          status,
          metadata,
        },
      )
    : await infrastructureRepository.createClientDnsNamespace({
        organizationId,
        clientId,
        baseDomain,
        nameservers,
        status,
        metadata,
      })

  return mapNamespace(namespace as DBClientDnsNamespace)
}

function buildMailServerNameservers(
  hostname: string,
  ipAddress: string,
  ipv6Address?: string | null,
): ClientNameserver[] {
  const platformZone = normalizeHost(config.platformDns.zone)
  const normalizedHostname = normalizeHost(hostname)
  const hostLabel = normalizedHostname.endsWith(`.${platformZone}`)
    ? normalizedHostname.slice(0, -platformZone.length - 1)
    : normalizedHostname
  const nameserverLabel = slugifyLabel(hostLabel) || 'mail'

  return [
    {
      host: `ns-${nameserverLabel}-1.${platformZone}`,
      ip: ipAddress,
      ...(ipv6Address ? { ipv6: ipv6Address } : {}),
    },
    {
      host: `ns-${nameserverLabel}-2.${platformZone}`,
      ip: ipAddress,
      ...(ipv6Address ? { ipv6: ipv6Address } : {}),
    },
  ]
}

async function getRequiredActiveProvider(
  organizationId: string,
  providerName: InfrastructureProviderName,
) {
  const provider = await resolveActiveProvider(organizationId, providerName)

  if (!provider) {
    throw new Error(`Active ${providerName} provider not found`)
  }

  return provider
}

async function assertHetznerMailServerPreflight({
  organizationId,
  provisionNameservers,
}: {
  organizationId: string
  provisionNameservers: boolean
}) {
  if (provisionNameservers) {
    await getRequiredActiveProvider(organizationId, 'porkbun')
  }

  const dnsTargets = await resolvePowerDnsTargetsForPlatform(organizationId)
  if (dnsTargets.length === 0) {
    throw new Error(
      'No active PowerDNS target is configured. Set PDNS_TARGETS or add an active DNS target before launching a Hetzner mail server.',
    )
  }
}

async function provisionNameserverAutomation({
  organizationId,
  hostname,
  publicIp,
  publicIpv6,
  nameservers,
}: {
  organizationId: string
  hostname: string
  publicIp: string
  publicIpv6?: string | null
  nameservers: ClientNameserver[]
}) {
  const porkbunProvider = await getRequiredActiveProvider(
    organizationId,
    'porkbun',
  )
  const dnsHostnames = [
    normalizeHost(hostname),
    ...nameservers.map((nameserver) => normalizeHost(nameserver.host)),
  ]
  const cloudflareProvider = await resolveActiveProvider(
    organizationId,
    'cloudflare',
  )
  let cloudflareResult:
    | {
        skipped: true
        reason: string
      }
    | {
        zone: Awaited<ReturnType<typeof cloudflare.getZone>>
        records: Array<Awaited<ReturnType<typeof cloudflare.upsertDnsRecord>>>
      }

  if (cloudflareProvider) {
    const cloudflareConfig = parseRecord(cloudflareProvider.config)
    const cloudflareToken = decryptSecret(cloudflareProvider.encryptedApiKey)
    const zone = await cloudflare.getZone(cloudflareToken, {
      zoneId: parseString(cloudflareConfig.zoneId),
      zoneName: parseString(cloudflareConfig.zoneName, config.platformDns.zone),
      accountId: parseString(cloudflareConfig.accountId),
    })
    const ttl = parseNumber(cloudflareConfig.ttl, 300) ?? 300
    const cloudflareRecords = []

    for (const dnsHostname of dnsHostnames) {
      cloudflareRecords.push(
        await cloudflare.upsertARecord(cloudflareToken, {
          zoneId: zone.id,
          name: dnsHostname,
          content: publicIp,
          ttl,
          proxied: false,
          comment: 'Managed by SMTPInfra mail server provisioning',
        }),
      )
      if (publicIpv6) {
        cloudflareRecords.push(
          await cloudflare.upsertAaaaRecord(cloudflareToken, {
            zoneId: zone.id,
            name: dnsHostname,
            content: publicIpv6,
            ttl,
            proxied: false,
            comment: 'Managed by SMTPInfra mail server provisioning',
          }),
        )
      }
    }

    cloudflareResult = {
      zone,
      records: cloudflareRecords,
    }
  } else {
    cloudflareResult = {
      skipped: true,
      reason: 'No active Cloudflare provider configured',
    }
  }

  const porkbunConfig = parseRecord(porkbunProvider.config)
  const porkbunDomain =
    parseString(porkbunConfig.domain, config.platformDns.zone) ??
    config.platformDns.zone
  const porkbunCredentials = decryptPorkbunCredentials(porkbunProvider)
  const glueRecords = []
  const glueIps = [publicIp, publicIpv6].filter((ip): ip is string =>
    Boolean(ip),
  )

  for (const nameserver of nameservers) {
    glueRecords.push(
      await porkbun.ensureGlueRecord(
        porkbunCredentials,
        porkbunDomain,
        nameserver.host,
        glueIps,
      ),
    )
  }

  return {
    cloudflare: cloudflareResult,
    porkbun: {
      domain: porkbunDomain,
      glueRecords,
    },
  }
}

const buildMailServerCloudInit = (
  hostname: string,
  provisionPublicKeys: string[],
) => {
  const fqdn = normalizeHost(hostname)
  const authorizedKeys = provisionPublicKeys
    .map((publicKey) => `      - ${yamlSingleQuote(publicKey)}`)
    .join('\n')

  return `#cloud-config
hostname: ${fqdn.split('.')[0]}
fqdn: ${fqdn}
manage_etc_hosts: true
users:
  - default
  - name: provision
    gecos: SMTPInfra Provision User
    groups: sudo
    shell: /bin/bash
    lock_passwd: true
    sudo: ALL=(ALL) NOPASSWD:ALL
    ssh_authorized_keys:
${authorizedKeys}
debconf_selections:
  postfix: |
    postfix postfix/mailname string ${fqdn}
    postfix postfix/main_mailer_type string Internet Site
package_update: true
write_files:
  - path: /etc/ssh/sshd_config.d/99-smtpinfra-hardening.conf
    owner: root:root
    permissions: '0644'
    content: |
      PasswordAuthentication no
      KbdInteractiveAuthentication no
      ChallengeResponseAuthentication no
      PermitEmptyPasswords no
      PermitRootLogin prohibit-password
      X11Forwarding no
      MaxAuthTries 4
  - path: /usr/local/sbin/smtpinfra-configure-powerdns
    owner: root:root
    permissions: '0755'
    content: |
      #!/usr/bin/env bash
      set -euo pipefail
      pdns_api_key_file=/etc/powerdns/smtpinfra-api-key
      if [ ! -s "$pdns_api_key_file" ]; then
        install -m 0600 -o root -g root /dev/null "$pdns_api_key_file"
        openssl rand -hex 24 > "$pdns_api_key_file"
      fi
      pdns_api_key="$(tr -d '\\n' < "$pdns_api_key_file")"
      pdns_local_address="0.0.0.0"

      install -d -m 0755 /etc/powerdns/pdns.d
      install -d -m 0755 /var/lib/powerdns
      if [ ! -s /var/lib/powerdns/pdns.sqlite3 ]; then
        pdns_schema_path="$(find /usr/share/doc /usr/share/pdns-backend-sqlite3 /usr/share/pdns -path '*schema.sqlite3.sql*' -type f 2>/dev/null | head -1 || true)"
        if [ -n "$pdns_schema_path" ]; then
          zcat -f "$pdns_schema_path" | sqlite3 /var/lib/powerdns/pdns.sqlite3
        else
          sqlite3 /var/lib/powerdns/pdns.sqlite3 <<'SMTPINFRA_PDNS_SCHEMA'
      CREATE TABLE IF NOT EXISTS domains (id INTEGER PRIMARY KEY, name VARCHAR(255) NOT NULL COLLATE NOCASE, master VARCHAR(128) DEFAULT NULL, last_check INTEGER DEFAULT NULL, type VARCHAR(6) NOT NULL, notified_serial INTEGER DEFAULT NULL, account VARCHAR(40) DEFAULT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS name_index ON domains(name);
      CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY, domain_id INTEGER DEFAULT NULL, name VARCHAR(255) DEFAULT NULL, type VARCHAR(10) DEFAULT NULL, content VARCHAR(65535) DEFAULT NULL, ttl INTEGER DEFAULT NULL, prio INTEGER DEFAULT NULL, disabled BOOLEAN DEFAULT 0, ordername VARCHAR(255), auth BOOL DEFAULT 1);
      CREATE INDEX IF NOT EXISTS rec_name_index ON records(name);
      CREATE INDEX IF NOT EXISTS nametype_index ON records(name,type);
      CREATE INDEX IF NOT EXISTS domain_id ON records(domain_id);
      CREATE TABLE IF NOT EXISTS supermasters (ip VARCHAR(64) NOT NULL, nameserver VARCHAR(255) NOT NULL COLLATE NOCASE, account VARCHAR(40) NOT NULL);
      CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY, domain_id INTEGER NOT NULL, name VARCHAR(255) NOT NULL, type VARCHAR(10) NOT NULL, modified_at INTEGER NOT NULL, account VARCHAR(40) DEFAULT NULL, comment VARCHAR(65535) NOT NULL);
      CREATE INDEX IF NOT EXISTS comments_name_type_idx ON comments(name, type);
      CREATE INDEX IF NOT EXISTS comments_order_idx ON comments(domain_id, modified_at);
      CREATE TABLE IF NOT EXISTS domainmetadata (id INTEGER PRIMARY KEY, domain_id INT NOT NULL, kind VARCHAR(32), content TEXT);
      CREATE INDEX IF NOT EXISTS domainmetadata_idx ON domainmetadata(domain_id, kind);
      CREATE TABLE IF NOT EXISTS cryptokeys (id INTEGER PRIMARY KEY, domain_id INT NOT NULL, flags INT NOT NULL, active BOOL, published BOOL DEFAULT 1, content TEXT);
      CREATE INDEX IF NOT EXISTS domainidindex ON cryptokeys(domain_id);
      CREATE TABLE IF NOT EXISTS tsigkeys (id INTEGER PRIMARY KEY, name VARCHAR(255), algorithm VARCHAR(50), secret VARCHAR(255));
      CREATE UNIQUE INDEX IF NOT EXISTS namealgoindex ON tsigkeys(name, algorithm);
      SMTPINFRA_PDNS_SCHEMA
        fi
      fi
      chown -R pdns:pdns /var/lib/powerdns

      for pdns_conf in /etc/powerdns/pdns.conf /etc/powerdns/pdns.d/*.conf; do
        [ "$pdns_conf" = "/etc/powerdns/pdns.d/smtpinfra.conf" ] && continue
        [ -f "$pdns_conf" ] || continue
        sed -i -E 's/^[[:space:]]*launch[+]*[[:space:]]*=/# smtpinfra disabled: &/' "$pdns_conf"
      done

      cat > /etc/powerdns/pdns.d/smtpinfra.conf <<SMTPINFRA_PDNS_CONF
      launch=gsqlite3
      gsqlite3-database=/var/lib/powerdns/pdns.sqlite3
      local-address=$pdns_local_address
      local-port=53
      webserver=yes
      webserver-address=127.0.0.1
      webserver-port=8081
      webserver-allow-from=127.0.0.1,::1
      api=yes
      api-key=$pdns_api_key
      SMTPINFRA_PDNS_CONF
  - path: /usr/local/sbin/smtpinfra-configure-mail-security
    owner: root:root
    permissions: '0755'
    content: |
${indentBlock(buildMailSecurityScript(fqdn), 6)}
  - path: /usr/local/bin/smtpinfra-mail-health
    owner: root:root
    permissions: '0755'
    content: |
${indentBlock(MAIL_HEALTH_SCRIPT, 6)}
  - path: /usr/local/bin/dovecot-add-mailbox
    owner: root:root
    permissions: '0755'
    content: |
      #!/usr/bin/env bash
      set -euo pipefail
      email="$1"
      local_part="\${email%@*}"
      domain="\${email#*@}"
      password="$(openssl rand -base64 18 | tr -d '\\n')"
      hash="$(doveadm pw -s SHA512-CRYPT -p "$password")"
      install -d -m 0750 -o vmail -g vmail "/var/mail/vhosts/$domain/$local_part"
      touch /etc/dovecot/users
      grep -v "^$email:" /etc/dovecot/users > /etc/dovecot/users.tmp || true
      printf '%s:%s::::::\\n' "$email" "$hash" >> /etc/dovecot/users.tmp
      mv /etc/dovecot/users.tmp /etc/dovecot/users
      chown root:dovecot /etc/dovecot/users
      chmod 0640 /etc/dovecot/users
      mkdir -p /etc/postfix/virtual
      touch /etc/postfix/virtual/domains /etc/postfix/virtual/mailboxes
      grep -qxF "$domain OK" /etc/postfix/virtual/domains || printf '%s OK\\n' "$domain" >> /etc/postfix/virtual/domains
      grep -v "^$email[[:space:]]" /etc/postfix/virtual/mailboxes > /etc/postfix/virtual/mailboxes.tmp || true
      printf '%s %s/%s/\\n' "$email" "$domain" "$local_part" >> /etc/postfix/virtual/mailboxes.tmp
      mv /etc/postfix/virtual/mailboxes.tmp /etc/postfix/virtual/mailboxes
      postmap /etc/postfix/virtual/domains
      postmap /etc/postfix/virtual/mailboxes
      systemctl reload postfix || true
      systemctl reload dovecot || true
      printf 'PROVISIONED_PASS:%s\\n' "$password"
  - path: /usr/local/bin/dovecot-remove-mailbox
    owner: root:root
    permissions: '0755'
    content: |
      #!/usr/bin/env bash
      set -euo pipefail
      email="$1"
      local_part="\${email%@*}"
      domain="\${email#*@}"
      if [ -f /etc/dovecot/users ]; then
        grep -v "^$email:" /etc/dovecot/users > /etc/dovecot/users.tmp || true
        mv /etc/dovecot/users.tmp /etc/dovecot/users
        chown root:dovecot /etc/dovecot/users
        chmod 0640 /etc/dovecot/users
      fi
      if [ -f /etc/postfix/virtual/mailboxes ]; then
        grep -v "^$email[[:space:]]" /etc/postfix/virtual/mailboxes > /etc/postfix/virtual/mailboxes.tmp || true
        mv /etc/postfix/virtual/mailboxes.tmp /etc/postfix/virtual/mailboxes
        postmap /etc/postfix/virtual/mailboxes || true
      fi
      if [ -d "/var/mail/vhosts/$domain/$local_part" ]; then
        mv "/var/mail/vhosts/$domain/$local_part" "/var/mail/vhosts/$domain/$local_part.archived.$(date +%s)"
      fi
      systemctl reload postfix || true
      systemctl reload dovecot || true
  - path: /etc/dovecot/conf.d/99-smtpinfra-auth.conf
    owner: root:root
    permissions: '0644'
    content: |
      service auth {
        unix_listener /var/spool/postfix/private/auth {
          mode = 0660
          user = postfix
          group = postfix
        }
      }
runcmd:
  - apt-get update
  - DEBIAN_FRONTEND=noninteractive apt-get install -y software-properties-common || true
  - command -v add-apt-repository >/dev/null 2>&1 && add-apt-repository -y universe || true
  - apt-get update
  - DEBIAN_FRONTEND=noninteractive apt-get install -y ${MAIL_SERVER_PACKAGES.join(' ')}
  - /usr/local/sbin/smtpinfra-configure-powerdns
  - groupadd -g 5000 vmail || true
  - useradd -u 5000 -g vmail -s /usr/sbin/nologin -d /var/mail/vhosts vmail || true
  - install -d -m 0750 -o vmail -g vmail /var/mail/vhosts
  - install -d /etc/postfix/virtual
  - touch /etc/postfix/virtual/domains /etc/postfix/virtual/mailboxes /etc/dovecot/users
  - chown root:dovecot /etc/dovecot/users
  - chmod 0640 /etc/dovecot/users
  - printf 'passdb {\\n  driver = passwd-file\\n  args = scheme=SHA512-CRYPT username_format=%%u /etc/dovecot/users\\n}\\nuserdb {\\n  driver = static\\n  args = uid=vmail gid=vmail home=/var/mail/vhosts/%%d/%%n\\n}\\n' > /etc/dovecot/conf.d/auth-passwdfile.conf.ext
  - grep -qxF '!include auth-passwdfile.conf.ext' /etc/dovecot/conf.d/10-auth.conf || printf '\\n!include auth-passwdfile.conf.ext\\n' >> /etc/dovecot/conf.d/10-auth.conf
  - sed -i 's#^mail_location =.*#mail_location = maildir:/var/mail/vhosts/%d/%n#' /etc/dovecot/conf.d/10-mail.conf || true
  - touch /etc/opendkim/signing.table /etc/opendkim/key.table /etc/opendkim/trusted.hosts
  - chown -R opendkim:opendkim /etc/opendkim
  - grep -q '^Socket' /etc/opendkim.conf && sed -i 's#^Socket.*#Socket inet:8891@localhost#' /etc/opendkim.conf || printf '\\nSocket inet:8891@localhost\\n' >> /etc/opendkim.conf
  - grep -q '^KeyTable' /etc/opendkim.conf && sed -i 's#^KeyTable.*#KeyTable refile:/etc/opendkim/key.table#' /etc/opendkim.conf || printf '\\nKeyTable refile:/etc/opendkim/key.table\\n' >> /etc/opendkim.conf
  - grep -q '^SigningTable' /etc/opendkim.conf && sed -i 's#^SigningTable.*#SigningTable refile:/etc/opendkim/signing.table#' /etc/opendkim.conf || printf '\\nSigningTable refile:/etc/opendkim/signing.table\\n' >> /etc/opendkim.conf
  - grep -q '^ExternalIgnoreList' /etc/opendkim.conf && sed -i 's#^ExternalIgnoreList.*#ExternalIgnoreList refile:/etc/opendkim/trusted.hosts#' /etc/opendkim.conf || printf '\\nExternalIgnoreList refile:/etc/opendkim/trusted.hosts\\n' >> /etc/opendkim.conf
  - grep -q '^InternalHosts' /etc/opendkim.conf && sed -i 's#^InternalHosts.*#InternalHosts refile:/etc/opendkim/trusted.hosts#' /etc/opendkim.conf || printf '\\nInternalHosts refile:/etc/opendkim/trusted.hosts\\n' >> /etc/opendkim.conf
  - postconf -e "myhostname = ${fqdn}"
  - postconf -e "virtual_mailbox_domains = hash:/etc/postfix/virtual/domains"
  - postconf -e "virtual_mailbox_base = /var/mail/vhosts"
  - postconf -e "virtual_mailbox_maps = hash:/etc/postfix/virtual/mailboxes"
  - postconf -e "virtual_uid_maps = static:5000"
  - postconf -e "virtual_gid_maps = static:5000"
  - postconf -e "smtpd_sasl_type = dovecot"
  - postconf -e "smtpd_sasl_path = private/auth"
  - postconf -e "smtpd_sasl_auth_enable = yes"
  - postconf -e "smtpd_recipient_restrictions = permit_sasl_authenticated,reject_unauth_destination"
  - postconf -e "milter_default_action = accept"
  - postconf -e "milter_protocol = 6"
  - postconf -e "smtpd_milters = inet:127.0.0.1:8891"
  - postconf -e "non_smtpd_milters = inet:127.0.0.1:8891"
  - postconf -M submission/inet="submission inet n - y - - smtpd"
  - postconf -P "submission/inet/syslog_name=postfix/submission"
  - postconf -P "submission/inet/smtpd_tls_security_level=encrypt"
  - postconf -P "submission/inet/smtpd_sasl_auth_enable=yes"
  - postconf -P "submission/inet/smtpd_recipient_restrictions=permit_sasl_authenticated,reject"
  - ufw allow 80/tcp
  - ufw allow 443/tcp
  - /usr/local/sbin/smtpinfra-configure-mail-security
  - systemctl reload ssh || systemctl reload sshd || true
  - postmap /etc/postfix/virtual/domains
  - postmap /etc/postfix/virtual/mailboxes
  - systemctl enable postfix dovecot opendkim opendmarc pdns rspamd fail2ban rsyslog
  - systemctl restart postfix dovecot opendkim opendmarc pdns rspamd fail2ban rsyslog
  - ufw allow 22/tcp
  - ufw allow 53/tcp
  - ufw allow 53/udp
  - ufw allow 80/tcp
  - ufw allow 443/tcp
  - ufw allow 25/tcp
  - ufw allow 465/tcp
  - ufw allow 587/tcp
  - ufw allow 993/tcp
  - ufw --force enable
`
}

const allocateHostname = async (
  organizationId: string,
  clientId: string,
  requestedHostname?: string,
  requestedLabel?: string,
) => {
  if (requestedHostname?.trim()) return normalizeHost(requestedHostname)

  const client = await clientRepository.findById(organizationId, clientId)
  if (!client) {
    throw new Error('Client not found')
  }

  const servers = await serverRepository.findAll(organizationId, clientId)
  const clientSlug =
    slugifyLabel(requestedLabel || client.slug || client.name) || 'client'
  const platformZone = normalizeHost(config.platformDns.zone)
  const hostnamePattern = new RegExp(
    `^${escapeRegExp(clientSlug)}(\\d+)\\.${escapeRegExp(platformZone)}$`,
  )
  const highestExisting = servers.reduce((highest, server) => {
    const match = normalizeHost(server.hostname).match(hostnamePattern)
    if (!match) return highest
    const iteration = Number(match[1])
    return Number.isFinite(iteration) ? Math.max(highest, iteration) : highest
  }, 0)
  const next = await infrastructureRepository.reserveClientServerIteration(
    organizationId,
    clientId,
    clientSlug,
    highestExisting + 1,
  )

  return `${clientSlug}${next}.${platformZone}`
}

export const provisionHetznerMailServer = async (
  data: ProvisionHetznerMailServerRequest,
) => {
  const provider = data.providerId
    ? await resolveProviderById(data.organizationId, data.providerId)
    : await resolveActiveProvider(data.organizationId, 'hetzner')

  if (!provider) {
    throw new Error('Active Hetzner provider not found')
  }
  if (provider.provider !== 'hetzner') {
    throw new Error('Selected provider is not Hetzner')
  }

  const client = await clientRepository.findById(
    data.organizationId,
    data.clientId,
  )
  if (!client) {
    throw new Error('Client not found')
  }

  const hostname = await allocateHostname(
    data.organizationId,
    data.clientId,
    data.hostname,
    data.nameserverLabel,
  )
  const serverName = data.name || hostname
  const job = await infrastructureRepository.createProvisioningJob({
    organizationId: data.organizationId,
    clientId: data.clientId,
    infrastructureProviderId:
      provider.source === 'settings' ? provider.id : null,
    serverId: null,
    type: 'hetzner_mail_server',
    status: 'running',
    currentStep: 'creating_hetzner_server',
    input: {
      name: serverName,
      hostname,
      nameserverLabel: data.nameserverLabel,
      location: data.location,
      serverType: data.serverType,
      budgetTier: data.budgetTier,
      image: data.image,
      createFirewall: data.createFirewall,
      firewallId: data.firewallId,
      provisionNameservers: data.provisionNameservers,
      startAfterCreate: data.startAfterCreate,
    },
    result: {},
    errorMessage: null,
    startedAt: new Date(),
    completedAt: null,
  })

  const updateJob = (
    patch: Parameters<typeof infrastructureRepository.updateProvisioningJob>[2],
  ) =>
    infrastructureRepository.updateProvisioningJob(
      data.organizationId,
      job.id,
      patch,
    )

  try {
    const providerConfig = parseRecord(provider.config)
    const { serverType, budget } = resolveBudgetedServerType(
      data,
      providerConfig,
    )
    const location =
      data.location ||
      parseString(providerConfig.defaultLocation, 'ash') ||
      'ash'
    const image =
      data.image ||
      parseString(providerConfig.defaultImage, 'ubuntu-24.04') ||
      'ubuntu-24.04'
    const sshKeys =
      data.sshKeyIds.length > 0
        ? data.sshKeyIds
        : parseStringArray(providerConfig.defaultSshKeyIds)
    const apiKey = decryptSecret(provider.encryptedApiKey)
    if (sshKeys.length === 0) {
      throw new Error(
        'At least one Hetzner SSH key ID is required for automated mail server provisioning. Set HETZNER_DEFAULT_SSH_KEY_IDS in the backend environment or enter key IDs in the wizard.',
      )
    }
    const provisionPublicKeys = await hetzner.getSshKeyPublicKeys(
      apiKey,
      sshKeys,
    )
    if (provisionPublicKeys.length === 0) {
      throw new Error(
        'Could not resolve any Hetzner SSH public keys for provisioning',
      )
    }

    if (!data.createFirewall) {
      throw new Error(
        'Managed Hetzner mail firewall is required for automated mail server provisioning',
      )
    }
    await assertHetznerMailServerPreflight({
      organizationId: data.organizationId,
      provisionNameservers: data.provisionNameservers,
    })

    const namespace = await ensureClientDnsNamespace(
      data.organizationId,
      data.clientId,
    )

    const createResponse = await hetzner.createServer(apiKey, {
      name: serverName,
      server_type: serverType,
      image,
      location,
      ssh_keys: sshKeys,
      start_after_create: data.startAfterCreate,
      public_net: {
        enable_ipv4: true,
        enable_ipv6: true,
      },
      user_data: buildMailServerCloudInit(hostname, provisionPublicKeys),
      labels: {
        managed_by: 'smtpinfra',
        purpose: 'mail-server',
        client: slugifyLabel(client.slug || client.name) || 'client',
        server_label:
          slugifyLabel(data.nameserverLabel || client.slug || client.name) ||
          'client',
      },
    })

    const publicIp = hetzner.getPrimaryIpv4(createResponse.server)
    if (!publicIp) {
      throw new Error(
        'Hetzner server was created without a public IPv4 address',
      )
    }
    const publicIpv6 = hetzner.getPrimaryIpv6(createResponse.server)
    const publicIpv6Network = hetzner.getPrimaryIpv6Network(
      createResponse.server,
    )
    if (!publicIpv6) {
      throw new Error(
        'Hetzner server was created without a public IPv6 address',
      )
    }
    const mailServerNameservers = data.provisionNameservers
      ? buildMailServerNameservers(hostname, publicIp, publicIpv6)
      : namespace.nameservers

    await updateJob({
      currentStep: 'configuring_rdns',
      result: {
        hetznerServerId: createResponse.server.id,
        publicIp,
        publicIpv6,
        publicIpv6Network,
        rootPasswordReturned: Boolean(createResponse.root_password),
      },
    })

    const ptrAction = await hetzner.changeDnsPtr(
      apiKey,
      createResponse.server.id,
      publicIp,
      hostname,
    )
    const ipv6PtrAction = await hetzner.changeDnsPtr(
      apiKey,
      createResponse.server.id,
      publicIpv6,
      hostname,
    )

    let firewall: Awaited<
      ReturnType<typeof hetzner.ensureMailFirewall>
    > | null = null
    if (data.createFirewall) {
      await updateJob({ currentStep: 'configuring_firewall' })
      firewall = await hetzner.ensureMailFirewall(
        apiKey,
        `${serverName}-mail`,
        createResponse.server.id,
        data.firewallId,
      )
      if (firewall.warning || (firewall.missingRules?.length ?? 0) > 0) {
        throw new Error(
          `Hetzner firewall provisioning failed: ${
            firewall.warning ??
            `missing rules: ${firewall.missingRules?.join('; ')}`
          }`,
        )
      }
    }

    let nameserverAutomation: Awaited<
      ReturnType<typeof provisionNameserverAutomation>
    > | null = null
    if (data.provisionNameservers) {
      await updateJob({ currentStep: 'configuring_nameservers' })
      nameserverAutomation = await provisionNameserverAutomation({
        organizationId: data.organizationId,
        hostname,
        publicIp,
        publicIpv6,
        nameservers: mailServerNameservers,
      })
    }

    await updateJob({ currentStep: 'publishing_platform_dns' })
    const platformRrsets: powerdns.PdnsRRSet[] = [
      powerdns.aRecord(normalizeHost(hostname), publicIp),
      powerdns.aaaaRecord(normalizeHost(hostname), publicIpv6),
    ]
    for (const nameserver of mailServerNameservers) {
      platformRrsets.push(
        powerdns.aRecord(nameserver.host, nameserver.ip ?? publicIp),
      )
      if (nameserver.ipv6) {
        platformRrsets.push(
          powerdns.aaaaRecord(nameserver.host, nameserver.ipv6),
        )
      }
    }
    const platformDnsSteps = await publishPlatformRecords(
      data.organizationId,
      platformRrsets,
    )
    const platformDnsFailures = platformDnsSteps.filter((step) => !step.success)
    if (platformDnsFailures.length > 0) {
      throw new Error(
        `Platform DNS publishing failed: ${platformDnsFailures
          .map((step) => `${step.target}: ${step.error ?? 'unknown error'}`)
          .join('; ')}`,
      )
    }

    await updateJob({ currentStep: 'creating_server_inventory' })
    const server = await serverRepository.create({
      organizationId: data.organizationId,
      clientId: data.clientId,
      name: serverName,
      hostname,
      ipAddress: publicIp,
      provider: 'hetzner',
      smtpConfig: {
        host: hostname,
        port: DEFAULT_SMTP_PORT,
        secure: false,
        tls: true,
      },
      imapConfig: null,
      sshConfig: {
        host: publicIp,
        ipv6Address: publicIpv6,
        port: 22,
        username: 'provision',
        dnsAuthority: data.provisionNameservers ? 'local' : 'shared',
        mailboxAddCommand: '/usr/local/bin/dovecot-add-mailbox',
        mailboxRemoveCommand: '/usr/local/bin/dovecot-remove-mailbox',
        nameservers: mailServerNameservers,
      },
      status: 'disconnected',
    })

    try {
      const ipAddress = await reputationRepository.createIpAddress({
        organizationId: data.organizationId,
        serverId: server.id,
        address: publicIp,
      })
      if (ipAddress) {
        await addIpBlacklistCheck(data.organizationId, ipAddress.id)
      }
    } catch (error) {
      logger.warn(
        { error, serverId: server.id, ipAddress: publicIp },
        'Failed to register newly provisioned Hetzner IP for reputation checks',
      )
    }

    await createLog({
      organizationId: data.organizationId,
      level: 'info',
      category: 'server',
      message: `Hetzner mail server "${serverName}" provisioned`,
      metadata: {
        serverId: server.id,
        clientId: data.clientId,
        hetznerServerId: createResponse.server.id,
        publicIp,
        publicIpv6,
        publicIpv6Network,
        hostname,
      },
    })

    const completed = await updateJob({
      status: 'completed',
      currentStep: 'completed',
      serverId: server.id,
      completedAt: new Date(),
      result: {
        hetznerServerId: createResponse.server.id,
        publicIp,
        publicIpv6,
        publicIpv6Network,
        hostname,
        serverId: server.id,
        ptrAction,
        ipv6PtrAction,
        firewall,
        firewallRules: hetzner.MAIL_SERVER_FIREWALL_RULES,
        nameserverAutomation,
        budget,
        platformDnsSteps,
        clientDnsNamespace: namespace,
        rootPasswordReturned: Boolean(createResponse.root_password),
      },
    })

    return {
      job: completed ? mapProvisioningJob(completed) : mapProvisioningJob(job),
      server,
      namespace,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    const failed = await updateJob({
      status: 'failed',
      errorMessage: message,
      completedAt: new Date(),
    })

    await createLog({
      organizationId: data.organizationId,
      level: 'error',
      category: 'server',
      message: `Hetzner mail server provisioning failed: ${message}`,
      metadata: { clientId: data.clientId, jobId: job.id },
    })

    return {
      job: failed ? mapProvisioningJob(failed) : mapProvisioningJob(job),
      error: message,
    }
  }
}

export const getProvisioningJob = async (
  organizationId: string,
  jobId: string,
) => {
  const job = await infrastructureRepository.findProvisioningJob(
    organizationId,
    jobId,
  )
  return job ? mapProvisioningJob(job) : null
}

export const listProvisioningJobs = async (
  organizationId: string,
  filters?: {
    clientId?: string
    serverId?: string
    status?: string
    limit?: number
  },
) => {
  const jobs = await infrastructureRepository.listProvisioningJobs(
    organizationId,
    filters,
  )
  return jobs.map(mapProvisioningJob)
}

export const createDeliverabilitySignal = async (
  data: CreateDeliverabilitySignalRequest,
) => {
  return infrastructureRepository.createDeliverabilitySignal({
    organizationId: data.organizationId,
    clientId: data.clientId ?? null,
    serverId: data.serverId ?? null,
    domainId: data.domainId ?? null,
    inboxId: data.inboxId ?? null,
    source: data.source,
    metric: data.metric,
    value: data.value,
    dimensions: data.dimensions ?? {},
    occurredAt: data.occurredAt ?? new Date(),
  })
}

export const getDefaultSmtpPort = () => DEFAULT_SMTP_PORT
export const getDefaultImapPort = () => DEFAULT_IMAP_PORT

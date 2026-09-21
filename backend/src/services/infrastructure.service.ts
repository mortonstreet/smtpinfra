import {
  filterBuildablePlacements,
  MAIL_SERVER_MINIMUM,
  resolveBuildableServerType,
} from '@/services/hetzner-capacity.service'
import { config } from '@/config'
import * as cloudflare from '@/integrations/cloudflare.integration'
import * as contabo from '@/integrations/contabo.integration'
import * as hetzner from '@/integrations/hetzner.integration'
import * as ovhcloud from '@/integrations/ovhcloud.integration'
import * as porkbun from '@/integrations/porkbun.integration'
import * as powerdns from '@/integrations/powerdns.integration'
import * as rarecloud from '@/integrations/rarecloud.integration'
import * as vultr from '@/integrations/vultr.integration'
import * as infrastructureRepository from '@/repositories/infrastructure.repository'
import * as clientRepository from '@/repositories/client.repository'
import * as serverRepository from '@/repositories/server.repository'
import * as domainRepository from '@/repositories/domain.repository'
import * as inboxRepository from '@/repositories/inbox.repository'
import * as reputationRepository from '@/repositories/reputation.repository'
import { createLog } from '@/repositories/log.repository'
import { addContaboMailServerProvision, addIpBlacklistCheck } from '@/queues'
import { decryptSecret, encryptSecret } from '@/lib/secrets'
import { derivePublicSshKeyFromPrivateKey } from '@/lib/ssh-keys'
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
  DeprovisionHetznerMailServerRequest,
  DeprovisionMailServerRequest,
  ProvisionHetznerMailServerRequest,
  ProvisionMailServerRequest,
  UpsertDnsTargetRequest,
  UpsertInfrastructureProviderRequest,
} from '@shared/types/src/requests/infrastructure'
import {
  buildDedicatedMailServerNameserverHosts,
  getAllowedHetznerLocationsForServerType,
  normalizeHetznerLocationForServerType,
  CONTABO_DEFAULT_IMAGE_NAME,
  CONTABO_DEFAULT_PRODUCT,
  normalizeContaboPeriod,
  normalizeContaboRegion,
  HETZNER_LOCATION_DETAILS,
  HETZNER_MAIL_SERVER_TYPES,
  SERVER_LAUNCH_PROVIDER_DETAILS,
  type ContaboContractPeriod,
  type ContaboMailServerProduct,
  type ContaboRegion,
  type InfrastructureProviderId,
  type HetznerLocationId,
  type HetznerMailServerType,
  type ServerLaunchProviderId,
} from '@shared/types'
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

type PlatformDnsPublisher =
  | {
      type: 'cloudflare'
      target: string
    }
  | {
      type: 'powerdns'
      targets: DnsProvisionTarget[]
    }

type PlatformDnsStep = {
  success: boolean
  target: string
  error?: string
}

type ClientNameserver = {
  host: string
  ip?: string
  ipv6?: string
}

type InfrastructureProviderName = InfrastructureProviderId
type InfrastructureProviderSource = 'settings' | 'environment'
type ResolvedInfrastructureProvider = DBInfrastructureProvider & {
  source: InfrastructureProviderSource
}

const DEFAULT_SMTP_PORT = 587
const DEFAULT_IMAP_PORT = 993
const ENV_PROVIDER_DATE = new Date(0)
const ENV_PROVIDER_IDS = {
  hetzner: 'env:hetzner',
  contabo: 'env:contabo',
  vultr: 'env:vultr',
  rarecloud: 'env:rarecloud',
  ovhcloud: 'env:ovhcloud',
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
const PROVISIONING_SCHEMA_ERROR_MESSAGE =
  'Provisioning schema is not installed in this database. Run the production migration step before launching servers.'

const normalizeHost = (host: string) =>
  host.trim().toLowerCase().replace(/\.+$/, '')
const platformZoneSuffix = `.${normalizeHost(config.platformDns.zone)}`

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

const firstNonEmptyArray = <T>(...values: T[][]): T[] => {
  for (const value of values) {
    if (value.length > 0) return value
  }

  return []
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

function platformZoneForHostname(hostname: string) {
  const normalized = normalizeHost(hostname)
  const firstDot = normalized.indexOf('.')
  if (firstDot < 0) return config.platformDns.zone
  return normalized.slice(firstDot + 1)
}

function assertProvisioningHostnameInPlatformZone(hostname: string) {
  if (!hostname.endsWith(platformZoneSuffix)) {
    throw new Error(
      `Provisioned mail server hostnames must stay inside ${config.platformDns.zone}`,
    )
  }
}

const parsePorkbunFlag = (value: unknown): boolean | null => {
  if (value === undefined || value === null) return null
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value === 1
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (['1', 'true', 'yes', 'on'].includes(normalized)) return true
    if (['0', 'false', 'no', 'off'].includes(normalized)) return false
  }
  return null
}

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

  if (providerName === 'contabo') {
    const providerConfig = config.infrastructureProviders.contabo
    if (
      !providerConfig.clientId ||
      !providerConfig.clientSecret ||
      !providerConfig.apiUser ||
      !providerConfig.apiPassword
    ) {
      return undefined
    }

    return {
      ...base,
      encryptedApiKey: encryptSecret(
        JSON.stringify({
          clientId: providerConfig.clientId,
          clientSecret: providerConfig.clientSecret,
          apiUser: providerConfig.apiUser,
          apiPassword: providerConfig.apiPassword,
        }),
      ),
      config: compactRecord({
        defaultProductId: providerConfig.defaultProductId,
        defaultRegion: providerConfig.defaultRegion,
        defaultImageId: providerConfig.defaultImageId,
        defaultPeriod: providerConfig.defaultPeriod,
        defaultSshKeyIds: providerConfig.defaultSshKeyIds,
        provisionPublicKeys: providerConfig.provisionPublicKeys,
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

  if (providerName === 'vultr') {
    const providerConfig = config.infrastructureProviders.vultr
    if (!providerConfig.apiKey) return undefined

    return {
      ...base,
      encryptedApiKey: encryptSecret(providerConfig.apiKey),
      config: compactRecord({
        defaultRegion: providerConfig.defaultRegion,
        defaultPlan: providerConfig.defaultPlan,
        defaultOsId: providerConfig.defaultOsId,
        defaultSshKeyIds: providerConfig.defaultSshKeyIds,
        provisionPublicKeys: providerConfig.provisionPublicKeys,
      }),
    }
  }

  if (providerName === 'rarecloud') {
    const providerConfig = config.infrastructureProviders.rarecloud
    if (!providerConfig.apiKey) return undefined

    return {
      ...base,
      encryptedApiKey: encryptSecret(providerConfig.apiKey),
      config: {},
    }
  }

  if (providerName === 'ovhcloud') {
    const providerConfig = config.infrastructureProviders.ovhcloud
    if (
      !providerConfig.applicationKey ||
      !providerConfig.applicationSecret ||
      !providerConfig.consumerKey
    ) {
      return undefined
    }

    return {
      ...base,
      encryptedApiKey: encryptSecret(
        JSON.stringify({
          applicationKey: providerConfig.applicationKey,
          applicationSecret: providerConfig.applicationSecret,
          consumerKey: providerConfig.consumerKey,
        }),
      ),
      config: compactRecord({
        endpoint: providerConfig.endpoint,
        projectId: providerConfig.projectId,
        defaultRegion: providerConfig.defaultRegion,
        defaultFlavorId: providerConfig.defaultFlavorId,
        defaultImageId: providerConfig.defaultImageId,
        defaultSshKeyId: providerConfig.defaultSshKeyId,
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

export async function resolveActiveProvider(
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

const decryptContaboCredentials = (
  provider: DBInfrastructureProvider,
): contabo.ContaboCredentials => {
  const decrypted = decryptSecret(provider.encryptedApiKey)
  let parsed: unknown

  try {
    parsed = JSON.parse(decrypted)
  } catch {
    parsed = null
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Stored Contabo credentials are invalid')
  }

  const record = parsed as Record<string, unknown>
  const clientId = parseString(record.clientId)
  const clientSecret = parseString(record.clientSecret)
  const apiUser = parseString(record.apiUser)
  const apiPassword = parseString(record.apiPassword)

  if (!clientId || !clientSecret || !apiUser || !apiPassword) {
    throw new Error('Stored Contabo credentials are incomplete')
  }

  return { clientId, clientSecret, apiUser, apiPassword }
}

const decryptOvhcloudCredentials = (
  provider: DBInfrastructureProvider,
): ovhcloud.OvhcloudCredentials => {
  const decrypted = decryptSecret(provider.encryptedApiKey)
  let parsed: unknown

  try {
    parsed = JSON.parse(decrypted)
  } catch {
    parsed = null
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Stored OVHcloud credentials are invalid')
  }

  const record = parsed as Record<string, unknown>
  const applicationKey = parseString(record.applicationKey)
  const applicationSecret = parseString(record.applicationSecret)
  const consumerKey = parseString(record.consumerKey)
  const providerConfig = parseRecord(provider.config)
  const endpoint = parseString(providerConfig.endpoint)

  if (!applicationKey || !applicationSecret || !consumerKey) {
    throw new Error('Stored OVHcloud credentials are incomplete')
  }

  return {
    applicationKey,
    applicationSecret,
    consumerKey,
    endpoint,
  }
}

function buildEncryptedProviderSecret(
  data: UpsertInfrastructureProviderRequest,
  existing?: DBInfrastructureProvider,
) {
  if (data.provider === 'contabo') {
    let existingCredentials: contabo.ContaboCredentials | undefined
    if (existing?.encryptedApiKey) {
      try {
        existingCredentials = decryptContaboCredentials(existing)
      } catch {
        existingCredentials = undefined
      }
    }

    const clientId = data.clientId?.trim() || existingCredentials?.clientId
    const clientSecret =
      data.clientSecret?.trim() || existingCredentials?.clientSecret
    const apiUser = data.apiUser?.trim() || existingCredentials?.apiUser
    const apiPassword =
      data.apiPassword?.trim() || existingCredentials?.apiPassword

    if (!clientId || !clientSecret || !apiUser || !apiPassword) {
      throw new Error(
        'Contabo client ID, client secret, API user, and API password are all required',
      )
    }

    return encryptSecret(
      JSON.stringify({ clientId, clientSecret, apiUser, apiPassword }),
    )
  }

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

  if (data.provider === 'ovhcloud') {
    const existingCredentials = existing?.encryptedApiKey
      ? decryptOvhcloudCredentials(existing)
      : undefined
    const applicationKey =
      data.apiKey?.trim() || existingCredentials?.applicationKey
    const applicationSecret =
      data.secretApiKey?.trim() || existingCredentials?.applicationSecret
    const consumerKey =
      parseString(data.config?.consumerKey) || existingCredentials?.consumerKey

    if (!applicationKey || !applicationSecret || !consumerKey) {
      throw new Error(
        'OVHcloud application key, application secret, and consumer key are required',
      )
    }

    return encryptSecret(
      JSON.stringify({
        applicationKey,
        applicationSecret,
        consumerKey,
      }),
    )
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
  const configuredDefault = parseString(
    providerConfig.defaultServerType,
    config.infrastructureProviders.hetzner.defaultServerType,
  )
  const supportedConfiguredDefault =
    configuredDefault &&
    HETZNER_MAIL_SERVER_TYPES.includes(
      configuredDefault as HetznerMailServerType,
    )
      ? configuredDefault
      : undefined
  const serverType =
    data.serverType ||
    budget?.defaultServerType ||
    supportedConfiguredDefault ||
    'cx33'
  const allowedServerTypes = budget?.allowedServerTypes as
    | readonly string[]
    | undefined

  if (
    !HETZNER_MAIL_SERVER_TYPES.includes(serverType as HetznerMailServerType)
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
    serverType: serverType as HetznerMailServerType,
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

function formatHetznerLocationList(locations: readonly HetznerLocationId[]) {
  return locations.map((location) => HETZNER_LOCATION_DETAILS[location].name)
}

function buildHetznerLocationAttempts(
  serverType: HetznerMailServerType,
  primaryLocation: HetznerLocationId,
) {
  const allowedLocations = getAllowedHetznerLocationsForServerType(serverType)
  return [
    primaryLocation,
    ...allowedLocations.filter((location) => location !== primaryLocation),
  ]
}

function buildHetznerPlacementAttempts(
  serverType: HetznerMailServerType,
  primaryLocation: HetznerLocationId,
) {
  const attempts = [
    {
      serverType,
      primaryLocation,
      locationAttempts: buildHetznerLocationAttempts(
        serverType,
        primaryLocation,
      ),
    },
  ]

  if (serverType === 'cax11') {
    const fallbackServerType: HetznerMailServerType = 'cx33'
    const fallbackLocation =
      normalizeHetznerLocationForServerType(fallbackServerType)

    attempts.push({
      serverType: fallbackServerType,
      primaryLocation: fallbackLocation,
      locationAttempts: buildHetznerLocationAttempts(
        fallbackServerType,
        fallbackLocation,
      ),
    })
  }

  return attempts
}

function formatHetznerPlacementFailure({
  attempts,
  errors,
}: {
  attempts: Array<{
    serverType: HetznerMailServerType
    locationAttempts: HetznerLocationId[]
  }>
  errors: string[]
}) {
  const attemptedTargets = attempts
    .map(
      (attempt) =>
        `${attempt.serverType.toUpperCase()} in ${formatHetznerLocationList(attempt.locationAttempts).join(', ')}`,
    )
    .join('; ')
  const providerMessages = errors.length > 0 ? ` ${errors.join(' ')}` : ''

  return `Hetzner could not place a server after trying ${attemptedTargets}. This is Hetzner capacity/placement, not SMTPInfra endpoint wiring. Retry later.${providerMessages}`
}

function resolveHetznerProvisionLocation(
  serverType: HetznerMailServerType,
  data: ProvisionHetznerMailServerRequest,
  providerConfig: Record<string, unknown>,
): HetznerLocationId {
  const allowedLocations = getAllowedHetznerLocationsForServerType(serverType)
  const requestedLocation = data.location
  if (requestedLocation && !allowedLocations.includes(requestedLocation)) {
    throw new Error(
      `${serverType.toUpperCase()} can only launch in ${formatHetznerLocationList(allowedLocations).join(', ')}`,
    )
  }
  if (requestedLocation) {
    return requestedLocation
  }

  const configuredDefaultLocation = parseString(providerConfig.defaultLocation)
  const defaultLocation =
    configuredDefaultLocation ??
    config.infrastructureProviders.hetzner.defaultLocation
  return normalizeHetznerLocationForServerType(serverType, defaultLocation)
}

function isMissingInfrastructureTableError(error: unknown) {
  const err = error as { code?: unknown; message?: unknown }
  const message = typeof err.message === 'string' ? err.message : ''

  return (
    err.code === '42P01' ||
    message.includes('relation "infrastructure_provider" does not exist') ||
    message.includes('relation "dns_target" does not exist') ||
    message.includes('relation "client_dns_namespace" does not exist') ||
    message.includes('relation "provisioning_job" does not exist') ||
    message.includes('relation "client_server_sequence" does not exist') ||
    message.includes('relation "deliverability_signal" does not exist')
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
  let providers: DBInfrastructureProvider[]
  try {
    providers = await infrastructureRepository.listProviders(organizationId)
  } catch (error) {
    if (isMissingInfrastructureTableError(error)) {
      throw new Error(PROVISIONING_SCHEMA_ERROR_MESSAGE)
    }
    throw error
  }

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
  } else if (provider.provider === 'contabo') {
    result = await contabo.verifyCredentials(
      decryptContaboCredentials(provider),
    )
  } else if (provider.provider === 'vultr') {
    result = await vultr.verifyApiKey(decryptSecret(provider.encryptedApiKey))
  } else if (provider.provider === 'rarecloud') {
    result = await rarecloud.verifyApiToken(
      decryptSecret(provider.encryptedApiKey),
    )
  } else if (provider.provider === 'ovhcloud') {
    result = await ovhcloud.verifyCredentials(
      decryptOvhcloudCredentials(provider),
    )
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

export const listPorkbunDomains = async (
  organizationId: string,
  options: {
    search?: string
    limit?: number
  } = {},
) => {
  const provider = await resolveActiveProvider(organizationId, 'porkbun')
  if (!provider) {
    throw new Error('Porkbun provider is not configured')
  }

  const [registrarDomains, localDomains] = await Promise.all([
    porkbun.listDomains(decryptPorkbunCredentials(provider), options),
    domainRepository.getDomainsWithInboxCount(organizationId),
  ])
  const localDomainByName = new Map(
    localDomains.map((domain) => [domain.name.toLowerCase(), domain]),
  )

  return registrarDomains
    .filter((item) => item.domain?.trim())
    .map((item) => {
      const name = item.domain.trim().toLowerCase().replace(/\.+$/, '')
      const localDomain = localDomainByName.get(name)

      return {
        domain: name,
        status: item.status ?? null,
        tld: item.tld ?? null,
        createDate: item.createDate ?? null,
        expireDate: item.expireDate ?? null,
        securityLock: parsePorkbunFlag(item.securityLock),
        whoisPrivacy: parsePorkbunFlag(item.whoisPrivacy),
        autoRenew: parsePorkbunFlag(item.autoRenew),
        apiAccess: parsePorkbunFlag(item.apiAccess),
        notLocal: parsePorkbunFlag(item.notLocal),
        labels: Array.isArray(item.labels) ? item.labels : [],
        imported: Boolean(localDomain),
        importedDomainId: localDomain?.id ?? null,
        serverId: localDomain?.serverId ?? null,
        serverName: localDomain?.serverName ?? null,
        serverHostname: localDomain?.serverHostname ?? null,
        clientId: localDomain?.clientId ?? null,
        clientName: localDomain?.clientName ?? null,
        inboxCount: localDomain?.inboxCount ?? 0,
      }
    })
}

export const updatePorkbunDomainNameservers = async (
  organizationId: string,
  domainName: string,
  nameservers: string[],
) => {
  const normalizedDomain = normalizeHost(domainName)
  const normalizedNameservers = Array.from(
    new Set(nameservers.map(normalizeHost).filter(Boolean)),
  )

  if (normalizedNameservers.length < 2) {
    throw new Error(
      `At least two nameservers are required to update ${normalizedDomain}`,
    )
  }

  const provider = await resolveActiveProvider(organizationId, 'porkbun')
  if (!provider) {
    throw new Error('Porkbun provider is not configured')
  }

  const credentials = decryptPorkbunCredentials(provider)
  return await porkbun.updateNameservers(
    credentials,
    normalizedDomain,
    normalizedNameservers,
  )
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
      // Carried through explicitly. Omitting it let `execSsh` fall back to its
      // `provision` default, which does not exist on a DNS host.
      username: target.username,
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

const resolveCloudflarePlatformDnsPublisher = async (
  organizationId: string,
) => {
  const provider = await resolveActiveProvider(organizationId, 'cloudflare')
  if (!provider) return null

  const providerConfig = parseRecord(provider.config)
  const apiToken = decryptSecret(provider.encryptedApiKey)
  const zone = await cloudflare.getZone(apiToken, {
    zoneId: parseString(providerConfig.zoneId),
    zoneName: parseString(providerConfig.zoneName, config.platformDns.zone),
    accountId: parseString(providerConfig.accountId),
  })
  const ttl =
    parseNumber(
      providerConfig.ttl,
      config.infrastructureProviders.cloudflare.ttl,
    ) ?? 300

  return {
    apiToken,
    zone,
    ttl,
  }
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
  options?: {
    conflictMode?: 'patch' | 'error'
  },
): Promise<PlatformDnsStep[]> => {
  try {
    const cloudflarePublisher =
      await resolveCloudflarePlatformDnsPublisher(organizationId)

    if (cloudflarePublisher) {
      for (const rrset of rrsets) {
        const type = rrset.type.toUpperCase()
        if (type !== 'A' && type !== 'AAAA') continue

        for (const record of rrset.records ?? []) {
          if (record.disabled) continue
          await cloudflare.upsertDnsRecord(cloudflarePublisher.apiToken, {
            zoneId: cloudflarePublisher.zone.id,
            type,
            name: normalizeHost(rrset.name),
            content: record.content,
            ttl: cloudflarePublisher.ttl,
            proxied: false,
            comment: 'Managed by SMTPInfra mail server provisioning',
            conflictMode:
              options?.conflictMode === 'error' ? 'error' : 'upsert',
          })
        }
      }

      return [
        {
          success: true,
          target: `cloudflare:${cloudflarePublisher.zone.name}`,
        },
      ]
    }
  } catch (error) {
    return [
      {
        success: false,
        target: 'cloudflare',
        error:
          error instanceof Error
            ? error.message
            : 'Unknown Cloudflare DNS error',
      },
    ]
  }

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
        options,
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

const deletePlatformRecords = async (
  organizationId: string,
  rrsets: Array<Pick<powerdns.PdnsRRSet, 'name' | 'type'>>,
  zoneNameOverride?: string,
): Promise<PlatformDnsStep[]> => {
  try {
    const cloudflarePublisher =
      await resolveCloudflarePlatformDnsPublisher(organizationId)

    if (cloudflarePublisher) {
      for (const rrset of rrsets) {
        const type = rrset.type.toUpperCase()
        if (type !== 'A' && type !== 'AAAA') continue

        await cloudflare.deleteDnsRecordIfPresent(
          cloudflarePublisher.apiToken,
          cloudflarePublisher.zone.id,
          type,
          normalizeHost(rrset.name),
        )
      }

      return [
        {
          success: true,
          target: `cloudflare:${cloudflarePublisher.zone.name}`,
        },
      ]
    }
  } catch (error) {
    return [
      {
        success: false,
        target: 'cloudflare',
        error:
          error instanceof Error
            ? error.message
            : 'Unknown Cloudflare DNS cleanup error',
      },
    ]
  }

  const targets = await resolvePowerDnsTargetsForPlatform(organizationId)
  if (targets.length === 0) {
    return [
      {
        success: false,
        target: 'none',
        error:
          'No DB-backed DNS targets or PDNS_TARGETS are configured for platform DNS cleanup',
      },
    ]
  }

  const zoneName = zoneNameOverride ?? config.platformDns.zone
  const steps = []

  for (const dnsTarget of targets) {
    try {
      const apiKey = await powerdns.getApiKey(
        dnsTarget.target,
        dnsTarget.pdnsApiKey ?? config.powerdns.apiKey,
      )
      await powerdns.patchRecords(
        dnsTarget.target,
        apiKey,
        zoneName,
        rrsets.map((rrset) => ({
          name: rrset.name.endsWith('.') ? rrset.name : `${rrset.name}.`,
          type: rrset.type,
          ttl: 300,
          changetype: 'DELETE' as const,
          records: [],
        })),
      )
      steps.push({ success: true, target: dnsTarget.label })
    } catch (error) {
      steps.push({
        success: false,
        target: dnsTarget.label,
        error:
          error instanceof Error ? error.message : 'Unknown DNS cleanup error',
      })
    }
  }

  return steps
}

const summarizeFailedSteps = (
  label: string,
  steps: Array<{ success: boolean; target: string; error?: string }>,
) => {
  const failures = steps.filter((step) => !step.success)
  if (failures.length === 0) return null

  return `${label}: ${failures
    .map((step) => `${step.target}: ${step.error ?? 'unknown error'}`)
    .join('; ')}`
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

export const ensureHetznerMailFirewallForIp = async (
  organizationId: string,
  ipAddress: string,
  firewallName: string,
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

  const firewall = await hetzner.ensureMailFirewall(
    apiKey,
    firewallName,
    hetznerServer.id,
  )
  const missingRules = firewall.missingRules ?? []
  const success = !firewall.warning && missingRules.length === 0

  return {
    success,
    skipped: false,
    hetznerServerId: hetznerServer.id,
    firewall,
    error: success
      ? undefined
      : (firewall.warning ??
        `Missing firewall rules: ${missingRules.join('; ')}`),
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
      { conflictMode: 'error' },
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
  const nameserverHosts = buildDedicatedMailServerNameserverHosts(
    slugifyLabel(hostLabel) || 'mail',
    platformZone,
  )

  return [
    {
      host: nameserverHosts[0],
      ip: ipAddress,
      ...(ipv6Address ? { ipv6: ipv6Address } : {}),
    },
    {
      host: nameserverHosts[1],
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

async function assertManagedMailServerPreflight({
  organizationId,
  provisionNameservers,
  providerLabel,
}: {
  organizationId: string
  provisionNameservers: boolean
  providerLabel: string
}): Promise<PlatformDnsPublisher> {
  if (provisionNameservers) {
    await getRequiredActiveProvider(organizationId, 'porkbun')
  }

  try {
    const cloudflarePublisher =
      await resolveCloudflarePlatformDnsPublisher(organizationId)

    if (cloudflarePublisher) {
      return {
        type: 'cloudflare' as const,
        target: `cloudflare:${cloudflarePublisher.zone.name}`,
      }
    }
  } catch (error) {
    throw new Error(
      `${providerLabel} Cloudflare platform DNS preflight failed: ${
        error instanceof Error ? error.message : 'unknown error'
      }`,
    )
  }

  const dnsTargets = await resolvePowerDnsTargetsForPlatform(organizationId)
  if (dnsTargets.length === 0) {
    throw new Error(
      `No active platform DNS publisher is configured. Configure Cloudflare for ${config.platformDns.zone}, set PDNS_TARGETS, or add an active DNS target before launching a ${providerLabel} mail server.`,
    )
  }

  const failures: string[] = []
  for (const dnsTarget of dnsTargets) {
    try {
      const apiKey = await powerdns.getApiKey(
        dnsTarget.target,
        dnsTarget.pdnsApiKey ?? config.powerdns.apiKey,
      )
      await powerdns.getLocalServer(dnsTarget.target, apiKey)
    } catch (error) {
      failures.push(
        `${dnsTarget.label}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      )
    }
  }

  if (failures.length > 0) {
    throw new Error(
      `${providerLabel} PowerDNS preflight failed: ${failures.join('; ')}`,
    )
  }

  return {
    type: 'powerdns' as const,
    targets: dnsTargets,
  }
}

async function assertHetznerMailServerPreflight({
  organizationId,
  provisionNameservers,
}: {
  organizationId: string
  provisionNameservers: boolean
}): Promise<PlatformDnsPublisher> {
  return await assertManagedMailServerPreflight({
    organizationId,
    provisionNameservers,
    providerLabel: 'Hetzner',
  })
}

export const preflightMailServerProvision = async (
  data: ProvisionMailServerRequest,
) => {
  const client = await clientRepository.findById(
    data.organizationId,
    data.clientId,
  )
  if (!client) {
    throw new Error('Client not found')
  }

  const provisionNameservers = data.provisionNameservers

  if (data.provider === 'hetzner') {
    const provider = data.providerId
      ? await resolveProviderById(data.organizationId, data.providerId)
      : await resolveActiveProvider(data.organizationId, 'hetzner')
    if (!provider) {
      throw new Error('Active Hetzner provider not found')
    }
    if (provider.provider !== 'hetzner') {
      throw new Error('Selected provider is not Hetzner')
    }

    const platformDnsPublisher = await assertHetznerMailServerPreflight({
      organizationId: data.organizationId,
      provisionNameservers,
    })

    const providerConfig = parseRecord(provider.config)
    const { serverType, budget } = resolveBudgetedServerType(
      {
        organizationId: data.organizationId,
        clientId: data.clientId,
        providerId: data.providerId,
        name: data.name,
        hostname: data.hostname,
        nameserverLabel: data.nameserverLabel,
        location: data.location as HetznerLocationId | undefined,
        serverType: data.buildId as HetznerMailServerType | undefined,
        budgetTier:
          data.buildId === 'cax11'
            ? 'usd_5'
            : data.buildId === 'cx33'
              ? 'usd_6'
              : undefined,
        image: data.image ?? 'ubuntu-24.04',
        sshKeyIds: data.sshKeyIds,
        createFirewall: data.createFirewall,
        firewallId:
          typeof data.firewallId === 'number' ? data.firewallId : undefined,
        provisionNameservers,
        startAfterCreate: data.startAfterCreate,
      },
      providerConfig,
    )
    const location = resolveHetznerProvisionLocation(
      serverType,
      {
        organizationId: data.organizationId,
        clientId: data.clientId,
        providerId: data.providerId,
        name: data.name,
        hostname: data.hostname,
        nameserverLabel: data.nameserverLabel,
        location: data.location as HetznerLocationId | undefined,
        serverType,
        budgetTier: budget?.tier,
        image: data.image ?? 'ubuntu-24.04',
        sshKeyIds: data.sshKeyIds,
        createFirewall: data.createFirewall,
        firewallId:
          typeof data.firewallId === 'number' ? data.firewallId : undefined,
        provisionNameservers,
        startAfterCreate: data.startAfterCreate,
      },
      providerConfig,
    )
    const image =
      data.image ||
      parseString(
        providerConfig.defaultImage,
        config.infrastructureProviders.hetzner.defaultImage,
      ) ||
      'ubuntu-24.04'
    const configuredSshKeyIds = parseStringArray(
      providerConfig.defaultSshKeyIds,
    )
    const sshKeyIds =
      data.sshKeyIds.length > 0
        ? data.sshKeyIds
        : firstNonEmptyArray(
            configuredSshKeyIds,
            config.infrastructureProviders.hetzner.defaultSshKeyIds,
          )
    if (sshKeyIds.length === 0) {
      throw new Error(
        'At least one Hetzner SSH key ID is required for automated mail server provisioning.',
      )
    }

    const apiKey = decryptSecret(provider.encryptedApiKey)
    const providerVerification = await hetzner.verifyApiKey(apiKey)
    if (!providerVerification.valid) {
      throw new Error(
        providerVerification.message || 'Hetzner API key verification failed',
      )
    }

    const publicKeys = await hetzner.getSshKeyPublicKeys(apiKey, sshKeyIds)
    if (publicKeys.length === 0) {
      throw new Error(
        'Could not resolve any Hetzner SSH public keys for provisioning',
      )
    }

    return {
      provider: 'hetzner' as const,
      providerId: provider.id,
      providerSource: provider.source,
      client: {
        id: client.id,
        name: client.name,
        slug: client.slug,
      },
      serverType,
      budget,
      location,
      image,
      sshKeyCount: publicKeys.length,
      dnsTargetCount:
        platformDnsPublisher.type === 'powerdns'
          ? platformDnsPublisher.targets.length
          : 0,
      platformDnsPublisher:
        platformDnsPublisher.type === 'cloudflare'
          ? platformDnsPublisher.target
          : platformDnsPublisher.type,
      provisionNameservers,
      providerVerification,
    }
  }

  if (data.provider === 'vultr') {
    const provider = data.providerId
      ? await resolveProviderById(data.organizationId, data.providerId)
      : await resolveActiveProvider(data.organizationId, 'vultr')
    if (!provider) {
      throw new Error('Active Vultr provider not found')
    }
    if (provider.provider !== 'vultr') {
      throw new Error('Selected provider is not Vultr')
    }

    const platformDnsPublisher = await assertManagedMailServerPreflight({
      organizationId: data.organizationId,
      provisionNameservers,
      providerLabel: 'Vultr',
    })

    const providerConfig = parseRecord(provider.config)
    const {
      plan,
      region,
      configuredOsId,
      sshKeyIds,
      configuredProvisionPublicKeys,
      build,
    } = resolveVultrProvisionOptions(data, providerConfig)
    const apiKey = decryptSecret(provider.encryptedApiKey)
    const providerVerification = await vultr.verifyApiKey(apiKey)
    if (!providerVerification.valid) {
      throw new Error(
        providerVerification.error ||
          providerVerification.message ||
          'Vultr API token verification failed',
      )
    }

    await vultr.assertProvisioningAccess(apiKey)
    await vultr.assertPlanAvailable(apiKey, plan, region)
    const osId = await vultr.resolveUbuntu2404OsId(apiKey, configuredOsId)
    const derivedProvisionPublicKey = derivePublicSshKeyFromPrivateKey(
      config.ssh.provisionPrivateKey,
    )
    const fallbackProvisionPublicKeys = [
      ...configuredProvisionPublicKeys,
      ...(derivedProvisionPublicKey ? [derivedProvisionPublicKey] : []),
    ]
    const accountPublicKeys =
      sshKeyIds.length > 0 || fallbackProvisionPublicKeys.length === 0
        ? await vultr.getSshKeyPublicKeys(apiKey, sshKeyIds)
        : []
    const publicKeys =
      accountPublicKeys.length > 0
        ? accountPublicKeys
        : fallbackProvisionPublicKeys
    if (publicKeys.length === 0) {
      throw new Error(
        'At least one provisioning SSH public key is required for Vultr mail server provisioning.',
      )
    }

    return {
      provider: 'vultr' as const,
      providerId: provider.id,
      providerSource: provider.source,
      client: {
        id: client.id,
        name: client.name,
        slug: client.slug,
      },
      plan,
      region,
      osId,
      sshKeyCount: publicKeys.length,
      dnsTargetCount:
        platformDnsPublisher.type === 'powerdns'
          ? platformDnsPublisher.targets.length
          : 0,
      platformDnsPublisher:
        platformDnsPublisher.type === 'cloudflare'
          ? platformDnsPublisher.target
          : platformDnsPublisher.type,
      provisionNameservers,
      providerVerification,
      build,
    }
  }

  return {
    provider: data.provider,
    error: unsupportedProviderError(data.provider),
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
          conflictMode: 'upsert',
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
            conflictMode: 'upsert',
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

  const porkbunProvider = await resolveActiveProvider(organizationId, 'porkbun')
  let porkbunResult:
    | { skipped: true; reason: string }
    | {
        domain: string
        failed?: true
        error?: string
        glueRecords: Array<Awaited<ReturnType<typeof porkbun.ensureGlueRecord>>>
      }

  if (porkbunProvider) {
    const porkbunConfig = parseRecord(porkbunProvider.config)
    const porkbunDomain =
      parseString(porkbunConfig.domain, config.platformDns.zone) ??
      config.platformDns.zone
    const porkbunCredentials = decryptPorkbunCredentials(porkbunProvider)
    const glueRecords = []
    const glueIps = [publicIp, publicIpv6].filter((ip): ip is string =>
      Boolean(ip),
    )

    try {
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

      porkbunResult = { domain: porkbunDomain, glueRecords }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      logger.warn(
        { porkbunDomain, hostname, error },
        'Porkbun glue records could not be created; continuing without them',
      )
      porkbunResult = {
        domain: porkbunDomain,
        failed: true,
        error: `Registrar glue records could not be created for ${porkbunDomain} (${message}). Delegation still resolves without them because the nameservers live in the platform zone, but create them by hand if a registry requires host objects.`,
        glueRecords,
      }
    }
  } else {
    porkbunResult = {
      skipped: true,
      reason:
        'No active Porkbun provider configured; registrar glue records were not created. Set them at the registrar by hand if these nameservers are to be delegated to.',
    }
  }

  return {
    cloudflare: cloudflareResult,
    porkbun: porkbunResult,
  }
}

async function deprovisionNameserverAutomation({
  organizationId,
  hostname,
  nameservers,
}: {
  organizationId: string
  hostname: string
  nameservers: ClientNameserver[]
}) {
  const dnsHostnames = [
    normalizeHost(hostname),
    ...nameservers.map((nameserver) => normalizeHost(nameserver.host)),
  ]
  const cloudflareProvider = await resolveActiveProvider(
    organizationId,
    'cloudflare',
  )
  const porkbunProvider = await resolveActiveProvider(organizationId, 'porkbun')

  let cloudflareResult:
    | {
        skipped: true
        reason: string
      }
    | {
        zone: Awaited<ReturnType<typeof cloudflare.getZone>>
        records: Array<{
          type: 'A' | 'AAAA'
          hostname: string
          action: 'deleted' | 'missing'
        }>
      }

  if (cloudflareProvider) {
    const cloudflareConfig = parseRecord(cloudflareProvider.config)
    const cloudflareToken = decryptSecret(cloudflareProvider.encryptedApiKey)
    const zone = await cloudflare.getZone(cloudflareToken, {
      zoneId: parseString(cloudflareConfig.zoneId),
      zoneName: parseString(cloudflareConfig.zoneName, config.platformDns.zone),
      accountId: parseString(cloudflareConfig.accountId),
    })
    const cloudflareRecords = []

    for (const dnsHostname of dnsHostnames) {
      cloudflareRecords.push({
        type: 'A' as const,
        hostname: dnsHostname,
        ...(await cloudflare.deleteDnsRecordIfPresent(
          cloudflareToken,
          zone.id,
          'A',
          dnsHostname,
        )),
      })
      cloudflareRecords.push({
        type: 'AAAA' as const,
        hostname: dnsHostname,
        ...(await cloudflare.deleteDnsRecordIfPresent(
          cloudflareToken,
          zone.id,
          'AAAA',
          dnsHostname,
        )),
      })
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

  let porkbunResult:
    | { skipped: true; reason: string }
    | {
        domain: string
        failed?: true
        error?: string
        glueRecords: Array<
          Awaited<ReturnType<typeof porkbun.deleteGlueRecordIfPresent>>
        >
      }

  if (porkbunProvider) {
    const porkbunConfig = parseRecord(porkbunProvider.config)
    const porkbunDomain =
      parseString(porkbunConfig.domain, config.platformDns.zone) ??
      config.platformDns.zone
    const porkbunCredentials = decryptPorkbunCredentials(porkbunProvider)
    const glueRecords = []

    try {
      for (const nameserver of nameservers) {
        glueRecords.push(
          await porkbun.deleteGlueRecordIfPresent(
            porkbunCredentials,
            porkbunDomain,
            nameserver.host,
          ),
        )
      }

      porkbunResult = { domain: porkbunDomain, glueRecords }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      logger.warn(
        { porkbunDomain, hostname, error },
        'Porkbun glue records could not be removed; continuing with teardown',
      )
      porkbunResult = {
        domain: porkbunDomain,
        failed: true,
        error: `Registrar glue records could not be removed for ${porkbunDomain} (${message}). Remove them by hand; they point at an address that is no longer serving DNS.`,
        glueRecords,
      }
    }
  } else {
    porkbunResult = {
      skipped: true,
      reason:
        'No active Porkbun provider configured; registrar glue records were not removed.',
    }
  }

  return {
    cloudflare: cloudflareResult,
    porkbun: porkbunResult,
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
      install -d -m 0755 /etc/systemd/resolved.conf.d
      install -d -m 0755 /var/lib/powerdns
      if [ ! -s /var/lib/powerdns/pdns.sqlite3 ]; then
        sqlite3 /var/lib/powerdns/pdns.sqlite3 <<'SMTPINFRA_PDNS_SCHEMA'
      CREATE TABLE IF NOT EXISTS domains (id INTEGER PRIMARY KEY, name VARCHAR(255) NOT NULL COLLATE NOCASE, master VARCHAR(128) DEFAULT NULL, last_check INTEGER DEFAULT NULL, type VARCHAR(6) NOT NULL, notified_serial INTEGER DEFAULT NULL, options VARCHAR(65535) DEFAULT NULL, catalog VARCHAR(255) DEFAULT NULL, account VARCHAR(40) DEFAULT NULL);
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
      sqlite3 /var/lib/powerdns/pdns.sqlite3 "ALTER TABLE domains ADD COLUMN options VARCHAR(65535) DEFAULT NULL;" 2>/dev/null || true
      sqlite3 /var/lib/powerdns/pdns.sqlite3 "ALTER TABLE domains ADD COLUMN catalog VARCHAR(255) DEFAULT NULL;" 2>/dev/null || true
      chown -R pdns:pdns /var/lib/powerdns

      cat > /etc/systemd/resolved.conf.d/smtpinfra.conf <<'SMTPINFRA_RESOLVED_CONF'
      [Resolve]
      DNSStubListener=no
      SMTPINFRA_RESOLVED_CONF
      systemctl restart systemd-resolved || true

      install -d -m 0755 /etc/powerdns/pdns.d.disabled
      for pdns_conf in /etc/powerdns/pdns.d/*.conf; do
        [ "$pdns_conf" = "/etc/powerdns/pdns.d/smtpinfra.conf" ] && continue
        [ -f "$pdns_conf" ] || continue
        mv "$pdns_conf" "/etc/powerdns/pdns.d.disabled/$(basename "$pdns_conf").disabled"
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
  - install -d -m 0755 /etc/opendkim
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
  if (requestedHostname?.trim()) {
    const normalizedRequestedHostname = normalizeHost(requestedHostname)
    assertProvisioningHostnameInPlatformZone(normalizedRequestedHostname)
    const existingServer = await serverRepository.findByHostnameGlobal(
      normalizedRequestedHostname,
    )
    if (existingServer) {
      throw new Error(
        `Server hostname ${normalizedRequestedHostname} is already reserved`,
      )
    }
    return normalizedRequestedHostname
  }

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
  let minimumIteration = highestExisting + 1

  for (let attempt = 0; attempt < 100; attempt += 1) {
    const next = await infrastructureRepository.reserveClientServerIteration(
      organizationId,
      clientId,
      clientSlug,
      minimumIteration,
    )
    const candidate = `${clientSlug}${next}.${platformZone}`
    const existingServer =
      await serverRepository.findByHostnameGlobal(candidate)
    if (!existingServer) {
      return candidate
    }
    minimumIteration = next + 1
  }

  throw new Error(
    `Could not reserve a globally unique hostname for label ${clientSlug}`,
  )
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

  let hostname: string
  try {
    hostname = await allocateHostname(
      data.organizationId,
      data.clientId,
      data.hostname,
      data.nameserverLabel,
    )
  } catch (error) {
    if (isMissingInfrastructureTableError(error)) {
      throw new Error(PROVISIONING_SCHEMA_ERROR_MESSAGE)
    }
    throw error
  }
  const serverName = data.name || hostname
  let job: DBProvisioningJob
  try {
    job = await infrastructureRepository.createProvisioningJob({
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
  } catch (error) {
    if (isMissingInfrastructureTableError(error)) {
      throw new Error(PROVISIONING_SCHEMA_ERROR_MESSAGE)
    }
    throw error
  }

  const updateJob = (
    patch: Parameters<typeof infrastructureRepository.updateProvisioningJob>[2],
  ) =>
    infrastructureRepository.updateProvisioningJob(
      data.organizationId,
      job.id,
      patch,
    )

  let hetznerApiKey: string | null = null
  let createdHetznerServerId: number | null = null
  let inventoryServerId: string | null = null

  try {
    const providerConfig = parseRecord(provider.config)
    const { serverType, budget } = resolveBudgetedServerType(
      data,
      providerConfig,
    )
    const location = resolveHetznerProvisionLocation(
      serverType,
      data,
      providerConfig,
    )
    const image =
      data.image ||
      parseString(
        providerConfig.defaultImage,
        config.infrastructureProviders.hetzner.defaultImage,
      ) ||
      'ubuntu-24.04'
    const configuredSshKeyIds = parseStringArray(
      providerConfig.defaultSshKeyIds,
    )
    const sshKeys =
      data.sshKeyIds.length > 0
        ? data.sshKeyIds
        : firstNonEmptyArray(
            configuredSshKeyIds,
            config.infrastructureProviders.hetzner.defaultSshKeyIds,
          )
    const apiKey = decryptSecret(provider.encryptedApiKey)
    hetznerApiKey = apiKey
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

    const requestedAttempts = buildHetznerPlacementAttempts(
      serverType,
      location,
    )

    // Drop combinations Hetzner will refuse before spending an attempt on
    // them. Both configured mail types are affected on this account: cax11 is
    // ARM, which is refused outright, and cx33 is not in any allowed
    // location's availability list. Without this the loop exhausts every
    // attempt on 422s and reports it as capacity.
    const { viable, rejected } = await filterBuildablePlacements(
      apiKey,
      requestedAttempts,
    )

    if (rejected.length > 0) {
      logger.warn(
        { rejected, organizationId: data.organizationId },
        'Skipping Hetzner placements that cannot be built on this account',
      )
    }

    let placementAttempts = viable

    if (placementAttempts.length === 0) {
      // Nothing configured is buildable. Rather than fail with a misleading
      // capacity message, fall back to whatever this account can actually
      // build in the allowed locations.
      const allowedLocations =
        getAllowedHetznerLocationsForServerType(serverType)
      const fallbackType = await resolveBuildableServerType(
        apiKey,
        [allowedLocations[0]],
        undefined,
        MAIL_SERVER_MINIMUM,
      )

      logger.warn(
        {
          requested: serverType,
          fallbackType,
          organizationId: data.organizationId,
        },
        'No configured mail server type is buildable; falling back to the cheapest that is',
      )

      placementAttempts = [
        {
          serverType: fallbackType as HetznerMailServerType,
          primaryLocation: allowedLocations[0],
          locationAttempts: [allowedLocations[0]],
        },
      ]
    }

    const placementErrors: string[] = []
    let provisionedLocation = location
    let provisionedServerType = serverType
    let createResponse: hetzner.HetznerCreateServerResponse | null = null

    for (const attempt of placementAttempts) {
      for (const attemptLocation of attempt.locationAttempts) {
        let attemptResponse: hetzner.HetznerCreateServerResponse | null = null

        try {
          if (
            attempt.serverType !== serverType ||
            attemptLocation !== location
          ) {
            await updateJob({
              currentStep: 'creating_hetzner_server',
              result: {
                placementFallback: {
                  requestedServerType: serverType,
                  attemptedServerType: attempt.serverType,
                  requestedLocation: location,
                  attemptedLocation: attemptLocation,
                  attemptedLocationName:
                    HETZNER_LOCATION_DETAILS[attemptLocation].name,
                },
              },
            })
          }

          attemptResponse = await hetzner.createServer(apiKey, {
            name: serverName,
            server_type: attempt.serverType,
            image,
            location: attemptLocation,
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
                slugifyLabel(
                  data.nameserverLabel || client.slug || client.name,
                ) || 'client',
            },
          })

          const attemptCreateActionIds = [
            attemptResponse.action?.id,
            ...(attemptResponse.next_actions ?? []).map((action) => action.id),
          ].filter((actionId): actionId is number => Number.isFinite(actionId))

          if (attemptCreateActionIds.length > 0) {
            await updateJob({
              currentStep: 'waiting_for_hetzner_server',
              result: {
                hetznerServerId: attemptResponse.server.id,
                createActionIds: attemptCreateActionIds,
                requestedServerType: serverType,
                serverType: attempt.serverType,
                requestedLocation: location,
                location: attemptLocation,
              },
            })
            await hetzner.waitForActions(apiKey, attemptCreateActionIds)
          }

          createResponse = attemptResponse
          provisionedServerType = attempt.serverType
          provisionedLocation = attemptLocation
          createdHetznerServerId = attemptResponse.server.id
          break
        } catch (error) {
          if (!hetzner.isPlacementError(error)) {
            throw error
          }

          const detail = error instanceof Error ? error.message : String(error)
          placementErrors.push(
            `${attempt.serverType.toUpperCase()} ${HETZNER_LOCATION_DETAILS[attemptLocation].name}: ${detail}`,
          )

          if (attemptResponse?.server?.id) {
            try {
              await hetzner.deleteServer(apiKey, attemptResponse.server.id)
            } catch (deleteError) {
              const deleteDetail =
                deleteError instanceof Error
                  ? deleteError.message
                  : String(deleteError)
              if (!deleteDetail.includes('Hetzner API error 404')) {
                throw new Error(
                  `Hetzner placement failed for ${attemptResponse.server.id}, and SMTPInfra could not delete that failed server before retrying: ${deleteDetail}. Check the Hetzner project for an orphaned server before launching again.`,
                )
              }
            }
          }
        }
      }

      if (createResponse) break
    }

    if (!createResponse) {
      throw new Error(
        formatHetznerPlacementFailure({
          attempts: placementAttempts,
          errors: placementErrors,
        }),
      )
    }

    const liveServer =
      (await hetzner.getServer(apiKey, createResponse.server.id)) ??
      createResponse.server

    const publicIp = hetzner.getPrimaryIpv4(liveServer)
    if (!publicIp) {
      throw new Error(
        'Hetzner server was created without a public IPv4 address',
      )
    }
    const publicIpv6 = hetzner.getPrimaryIpv6(liveServer)
    const publicIpv6Network = hetzner.getPrimaryIpv6Network(liveServer)
    if (!publicIpv6) {
      throw new Error(
        'Hetzner server was created without a public IPv6 address',
      )
    }
    const existingHostname =
      await serverRepository.findByHostnameGlobal(hostname)
    if (existingHostname) {
      throw new Error(`Server hostname ${hostname} is already reserved`)
    }
    const existingIp = await serverRepository.findByIpAddressGlobal(publicIp)
    if (existingIp) {
      throw new Error(`Server IP ${publicIp} is already assigned in inventory`)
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
        requestedServerType: serverType,
        serverType: provisionedServerType,
        requestedLocation: location,
        location: provisionedLocation,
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
      { conflictMode: 'patch' },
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
        requestedServerType: serverType,
        serverType: provisionedServerType,
        requestedLocation: location,
        location: provisionedLocation,
      },
      status: 'disconnected',
    })
    inventoryServerId = server.id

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
        requestedServerType: serverType,
        serverType: provisionedServerType,
        requestedLocation: location,
        location: provisionedLocation,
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
        requestedServerType: serverType,
        serverType: provisionedServerType,
        requestedLocation: location,
        location: provisionedLocation,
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
    let rollbackMessage: string | null = null

    if (createdHetznerServerId && hetznerApiKey && !inventoryServerId) {
      try {
        await hetzner.deleteServer(hetznerApiKey, createdHetznerServerId)
        rollbackMessage = `Deleted failed Hetzner server ${createdHetznerServerId}`
      } catch (rollbackError) {
        const detail =
          rollbackError instanceof Error
            ? rollbackError.message
            : String(rollbackError)
        rollbackMessage = `Failed to delete Hetzner server ${createdHetznerServerId}: ${detail}`
      }
    }

    const failed = await updateJob({
      status: 'failed',
      errorMessage: message,
      completedAt: new Date(),
      ...(rollbackMessage
        ? {
            result: {
              rollback: rollbackMessage,
              hetznerServerId: createdHetznerServerId,
            },
          }
        : {}),
    })

    await createLog({
      organizationId: data.organizationId,
      level: 'error',
      category: 'server',
      message: rollbackMessage
        ? `Hetzner mail server provisioning failed: ${message}. ${rollbackMessage}`
        : `Hetzner mail server provisioning failed: ${message}`,
      metadata: {
        clientId: data.clientId,
        jobId: job.id,
        ...(createdHetznerServerId
          ? { hetznerServerId: createdHetznerServerId }
          : {}),
        ...(rollbackMessage ? { rollback: rollbackMessage } : {}),
      },
    })

    return {
      job: failed ? mapProvisioningJob(failed) : mapProvisioningJob(job),
      error: message,
    }
  }
}

function resolveVultrProvisionOptions(
  data: ProvisionMailServerRequest,
  providerConfig: Record<string, unknown>,
) {
  const providerDetails = SERVER_LAUNCH_PROVIDER_DETAILS.vultr
  const allowedPlans = new Set<string>(
    providerDetails.builds.map((build) => build.id),
  )
  const configuredDefaultPlan = parseString(
    providerConfig.defaultPlan,
    config.infrastructureProviders.vultr.defaultPlan,
  )
  const plan =
    data.buildId ||
    (configuredDefaultPlan && allowedPlans.has(configuredDefaultPlan)
      ? configuredDefaultPlan
      : undefined) ||
    providerDetails.builds[0].id

  if (!allowedPlans.has(plan)) {
    throw new Error(
      `Automated Vultr mail provisioning only supports these lean builds: ${[
        ...allowedPlans,
      ].join(', ')}`,
    )
  }

  const region =
    data.region ||
    data.location ||
    parseString(
      providerConfig.defaultRegion,
      config.infrastructureProviders.vultr.defaultRegion,
    ) ||
    'ewr'
  const configuredOsId = parseNumber(
    providerConfig.defaultOsId,
    config.infrastructureProviders.vultr.defaultOsId,
  )
  const configuredSshKeyIds = parseStringArray(providerConfig.defaultSshKeyIds)
  const sshKeyIds =
    data.sshKeyIds.length > 0
      ? data.sshKeyIds
      : firstNonEmptyArray(
          configuredSshKeyIds,
          config.infrastructureProviders.vultr.defaultSshKeyIds,
        )
  const configuredProvisionPublicKeys = firstNonEmptyArray(
    parseStringArray(providerConfig.provisionPublicKeys).map((publicKey) =>
      String(publicKey),
    ),
    config.infrastructureProviders.vultr.provisionPublicKeys,
  )

  return {
    plan,
    region,
    configuredOsId,
    sshKeyIds,
    configuredProvisionPublicKeys,
    build:
      providerDetails.builds.find((build) => build.id === plan) ??
      providerDetails.builds[0],
  }
}

export const provisionVultrMailServer = async (
  data: ProvisionMailServerRequest,
) => {
  const provider = data.providerId
    ? await resolveProviderById(data.organizationId, data.providerId)
    : await resolveActiveProvider(data.organizationId, 'vultr')

  if (!provider) {
    throw new Error('Active Vultr provider not found')
  }
  if (provider.provider !== 'vultr') {
    throw new Error('Selected provider is not Vultr')
  }

  const client = await clientRepository.findById(
    data.organizationId,
    data.clientId,
  )
  if (!client) {
    throw new Error('Client not found')
  }

  let hostname: string
  try {
    hostname = await allocateHostname(
      data.organizationId,
      data.clientId,
      data.hostname,
      data.nameserverLabel,
    )
  } catch (error) {
    if (isMissingInfrastructureTableError(error)) {
      throw new Error(PROVISIONING_SCHEMA_ERROR_MESSAGE)
    }
    throw error
  }
  const serverName = data.name || hostname
  let job: DBProvisioningJob
  try {
    job = await infrastructureRepository.createProvisioningJob({
      organizationId: data.organizationId,
      clientId: data.clientId,
      infrastructureProviderId:
        provider.source === 'settings' ? provider.id : null,
      serverId: null,
      type: 'vultr_mail_server',
      status: 'running',
      currentStep: 'creating_vultr_firewall',
      input: {
        name: serverName,
        hostname,
        nameserverLabel: data.nameserverLabel,
        buildId: data.buildId,
        region: data.region || data.location,
        createFirewall: data.createFirewall,
        provisionNameservers: data.provisionNameservers,
        startAfterCreate: data.startAfterCreate,
      },
      result: {},
      errorMessage: null,
      startedAt: new Date(),
      completedAt: null,
    })
  } catch (error) {
    if (isMissingInfrastructureTableError(error)) {
      throw new Error(PROVISIONING_SCHEMA_ERROR_MESSAGE)
    }
    throw error
  }

  const updateJob = (
    patch: Parameters<typeof infrastructureRepository.updateProvisioningJob>[2],
  ) =>
    infrastructureRepository.updateProvisioningJob(
      data.organizationId,
      job.id,
      patch,
    )

  let vultrApiKey: string | null = null
  let createdVultrInstanceId: string | null = null
  let createdFirewallGroupId: string | null = null
  let inventoryServerId: string | null = null

  try {
    if (!data.createFirewall) {
      throw new Error(
        'Managed Vultr mail firewall is required for automated mail server provisioning',
      )
    }
    if (data.firewallId) {
      throw new Error(
        'Vultr mail provisioning currently creates its own managed firewall group so rule coverage can be verified',
      )
    }

    await assertManagedMailServerPreflight({
      organizationId: data.organizationId,
      provisionNameservers: data.provisionNameservers,
      providerLabel: 'Vultr',
    })

    const providerConfig = parseRecord(provider.config)
    const {
      plan,
      region,
      configuredOsId,
      sshKeyIds,
      configuredProvisionPublicKeys,
      build,
    } = resolveVultrProvisionOptions(data, providerConfig)
    const apiKey = decryptSecret(provider.encryptedApiKey)
    vultrApiKey = apiKey

    await vultr.assertProvisioningAccess(apiKey)
    await vultr.assertPlanAvailable(apiKey, plan, region)
    const osId = await vultr.resolveUbuntu2404OsId(apiKey, configuredOsId)
    const derivedProvisionPublicKey = derivePublicSshKeyFromPrivateKey(
      config.ssh.provisionPrivateKey,
    )
    const fallbackProvisionPublicKeys = [
      ...configuredProvisionPublicKeys,
      ...(derivedProvisionPublicKey ? [derivedProvisionPublicKey] : []),
    ]
    const accountPublicKeys =
      sshKeyIds.length > 0 || fallbackProvisionPublicKeys.length === 0
        ? await vultr.getSshKeyPublicKeys(apiKey, sshKeyIds)
        : []
    const provisionPublicKeys =
      accountPublicKeys.length > 0
        ? accountPublicKeys
        : fallbackProvisionPublicKeys
    if (provisionPublicKeys.length === 0) {
      throw new Error(
        'At least one provisioning SSH public key is required for Vultr mail server provisioning. Add a Vultr SSH key or set VULTR_PROVISION_PUBLIC_KEYS / SSH_PROVISION_PUBLIC_KEYS.',
      )
    }

    const namespace = await ensureClientDnsNamespace(
      data.organizationId,
      data.clientId,
    )

    const firewall = await vultr.createMailFirewall(
      apiKey,
      `${serverName}-mail`,
    )
    createdFirewallGroupId = firewall.id

    await updateJob({
      currentStep: 'creating_vultr_server',
      result: {
        firewall,
        region,
        plan,
        osId,
        sshKeyCount: provisionPublicKeys.length,
      },
    })

    const createResponse = await vultr.createInstance(apiKey, {
      region,
      plan,
      os_id: osId,
      label: serverName,
      hostname,
      enable_ipv6: true,
      activation_email: false,
      firewall_group_id: firewall.id,
      user_data: Buffer.from(
        buildMailServerCloudInit(hostname, provisionPublicKeys),
        'utf8',
      ).toString('base64'),
      ...(sshKeyIds.length > 0
        ? { sshkey_id: sshKeyIds.map((identifier) => String(identifier)) }
        : {}),
      tags: [
        'managed-by:smtpinfra',
        'purpose:mail-server',
        `client:${slugifyLabel(client.slug || client.name) || 'client'}`,
      ],
    })
    const createdInstance = createResponse.instance
    if (!createdInstance?.id) {
      throw new Error('Vultr instance creation returned no instance id')
    }
    createdVultrInstanceId = createdInstance.id

    await updateJob({
      currentStep: 'waiting_for_vultr_server',
      result: {
        vultrInstanceId: createdInstance.id,
        firewall,
        region,
        plan,
        osId,
      },
    })
    const liveServer = await vultr.waitForInstance(apiKey, createdInstance.id)

    const publicIp = liveServer.main_ip
    if (!publicIp) {
      throw new Error(
        'Vultr instance was created without a public IPv4 address',
      )
    }
    const publicIpv6 = await vultr.getPrimaryIpv6(apiKey, liveServer)
    if (!publicIpv6) {
      throw new Error(
        'Vultr instance was created without a public IPv6 address',
      )
    }

    const existingHostname =
      await serverRepository.findByHostnameGlobal(hostname)
    if (existingHostname) {
      throw new Error(`Server hostname ${hostname} is already reserved`)
    }
    const existingIp = await serverRepository.findByIpAddressGlobal(publicIp)
    if (existingIp) {
      throw new Error(`Server IP ${publicIp} is already assigned in inventory`)
    }

    const mailServerNameservers = data.provisionNameservers
      ? buildMailServerNameservers(hostname, publicIp, publicIpv6)
      : namespace.nameservers

    await updateJob({
      currentStep: 'configuring_rdns',
      result: {
        vultrInstanceId: liveServer.id,
        publicIp,
        publicIpv6,
        firewall,
        region,
        plan,
      },
    })
    await vultr.setIpv4ReverseDns(apiKey, liveServer.id, publicIp, hostname)
    await vultr.setIpv6ReverseDns(apiKey, liveServer.id, publicIpv6, hostname)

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
      { conflictMode: 'patch' },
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
      provider: 'vultr',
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
        providerInstanceId: liveServer.id,
        firewallGroupId: firewall.id,
        region,
        plan,
        dnsAuthority: data.provisionNameservers ? 'local' : 'shared',
        mailboxAddCommand: '/usr/local/bin/dovecot-add-mailbox',
        mailboxRemoveCommand: '/usr/local/bin/dovecot-remove-mailbox',
        nameservers: mailServerNameservers,
      },
      status: 'disconnected',
    })
    inventoryServerId = server.id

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
        'Failed to register newly provisioned Vultr IP for reputation checks',
      )
    }

    await createLog({
      organizationId: data.organizationId,
      level: 'info',
      category: 'server',
      message: `Vultr mail server "${serverName}" provisioned`,
      metadata: {
        serverId: server.id,
        clientId: data.clientId,
        vultrInstanceId: liveServer.id,
        publicIp,
        publicIpv6,
        hostname,
        region,
        plan,
      },
    })

    const completed = await updateJob({
      status: 'completed',
      currentStep: 'completed',
      serverId: server.id,
      completedAt: new Date(),
      result: {
        vultrInstanceId: liveServer.id,
        publicIp,
        publicIpv6,
        hostname,
        serverId: server.id,
        firewall,
        firewallRules: vultr.MAIL_SERVER_FIREWALL_RULES,
        nameserverAutomation,
        build,
        region,
        plan,
        platformDnsSteps,
        clientDnsNamespace: namespace,
      },
    })

    return {
      job: completed ? mapProvisioningJob(completed) : mapProvisioningJob(job),
      server,
      namespace,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    const rollbackSteps: string[] = []

    if (createdVultrInstanceId && vultrApiKey && !inventoryServerId) {
      try {
        await vultr.deleteInstance(vultrApiKey, createdVultrInstanceId)
        rollbackSteps.push(
          `Deleted failed Vultr instance ${createdVultrInstanceId}`,
        )
      } catch (rollbackError) {
        const detail =
          rollbackError instanceof Error
            ? rollbackError.message
            : String(rollbackError)
        rollbackSteps.push(
          `Failed to delete Vultr instance ${createdVultrInstanceId}: ${detail}`,
        )
      }
    }

    if (createdFirewallGroupId && vultrApiKey && !inventoryServerId) {
      try {
        await vultr.deleteFirewallGroup(vultrApiKey, createdFirewallGroupId)
        rollbackSteps.push(
          `Deleted failed Vultr firewall ${createdFirewallGroupId}`,
        )
      } catch (rollbackError) {
        const detail =
          rollbackError instanceof Error
            ? rollbackError.message
            : String(rollbackError)
        rollbackSteps.push(
          `Failed to delete Vultr firewall ${createdFirewallGroupId}: ${detail}`,
        )
      }
    }

    const failed = await updateJob({
      status: 'failed',
      errorMessage: message,
      completedAt: new Date(),
      ...(rollbackSteps.length > 0
        ? {
            result: {
              rollback: rollbackSteps,
              vultrInstanceId: createdVultrInstanceId,
              firewallGroupId: createdFirewallGroupId,
            },
          }
        : {}),
    })

    await createLog({
      organizationId: data.organizationId,
      level: 'error',
      category: 'server',
      message:
        rollbackSteps.length > 0
          ? `Vultr mail server provisioning failed: ${message}. ${rollbackSteps.join('; ')}`
          : `Vultr mail server provisioning failed: ${message}`,
      metadata: {
        clientId: data.clientId,
        jobId: job.id,
        ...(createdVultrInstanceId
          ? { vultrInstanceId: createdVultrInstanceId }
          : {}),
        ...(createdFirewallGroupId
          ? { firewallGroupId: createdFirewallGroupId }
          : {}),
      },
    })

    return {
      job: failed ? mapProvisioningJob(failed) : mapProvisioningJob(job),
      error: message,
    }
  }
}

export const deprovisionHetznerMailServer = async (
  data: DeprovisionHetznerMailServerRequest,
) => {
  const server = await serverRepository.findById(
    data.organizationId,
    data.serverId,
  )
  if (!server) {
    throw new Error('Server not found')
  }
  if (server.provider !== 'hetzner') {
    throw new Error('Only Hetzner-managed servers can be deprovisioned here')
  }

  const domains = await domainRepository.findByServerId(
    data.organizationId,
    data.serverId,
  )
  const inboxes = await inboxRepository.findByServerId(
    data.organizationId,
    data.serverId,
  )
  if (domains.length > 0 || inboxes.length > 0) {
    throw new Error(
      'Remove all domains and inboxes before deprovisioning this Hetzner server',
    )
  }

  const provider = await resolveActiveProvider(data.organizationId, 'hetzner')
  if (!provider) {
    throw new Error('Active Hetzner provider not found')
  }

  const sshConfig = parseRecord(server.sshConfig)
  const nameservers = parseNameservers(sshConfig.nameservers)
  const publicIpv6 = parseString(sshConfig.ipv6Address)
  const job = await infrastructureRepository.createProvisioningJob({
    organizationId: data.organizationId,
    clientId: server.clientId,
    serverId: server.id,
    infrastructureProviderId:
      provider.source === 'settings' ? provider.id : null,
    type: 'hetzner_mail_server_deprovision',
    status: 'running',
    currentStep: 'deleting_hetzner_server',
    input: {
      serverId: server.id,
      name: server.name,
      hostname: server.hostname,
      ipAddress: server.ipAddress,
      nameservers,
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
    const apiKey = decryptSecret(provider.encryptedApiKey)
    const hetznerServer = await hetzner.findServerByIpv4(
      apiKey,
      server.ipAddress,
    )
    const warnings: string[] = []

    if (hetznerServer) {
      await hetzner.deleteServer(apiKey, hetznerServer.id)
    } else {
      warnings.push(
        `No live Hetzner server was found for IPv4 ${server.ipAddress}; continuing with DNS cleanup`,
      )
    }

    let nameserverAutomation:
      | Awaited<ReturnType<typeof deprovisionNameserverAutomation>>
      | {
          skipped: true
          reason: string
        } = {
      skipped: true,
      reason: 'No dedicated nameserver hosts were configured on this server',
    }
    if (nameservers.length > 0) {
      await updateJob({ currentStep: 'removing_nameserver_automation' })
      try {
        nameserverAutomation = await deprovisionNameserverAutomation({
          organizationId: data.organizationId,
          hostname: server.hostname,
          nameservers,
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : 'unknown error'
        warnings.push(`Nameserver automation cleanup failed: ${message}`)
        logger.warn(
          {
            organizationId: data.organizationId,
            serverId: server.id,
            hostname: server.hostname,
            error,
          },
          'Hetzner nameserver automation cleanup failed during deprovision; continuing with inventory cleanup',
        )
        nameserverAutomation = {
          skipped: true,
          reason: `Nameserver automation cleanup failed: ${message}`,
        }
      }
    }

    await updateJob({ currentStep: 'removing_platform_dns' })
    const platformDnsSteps = await deletePlatformRecords(data.organizationId, [
      { name: normalizeHost(server.hostname), type: 'A' },
      ...(publicIpv6
        ? [{ name: normalizeHost(server.hostname), type: 'AAAA' }]
        : []),
      ...nameservers.flatMap((nameserver) => [
        { name: normalizeHost(nameserver.host), type: 'A' as const },
        ...(nameserver.ipv6
          ? [{ name: normalizeHost(nameserver.host), type: 'AAAA' as const }]
          : []),
      ]),
    ])
    const platformDnsWarning = summarizeFailedSteps(
      'Platform DNS cleanup failed',
      platformDnsSteps,
    )
    if (platformDnsWarning) {
      warnings.push(platformDnsWarning)
      logger.warn(
        {
          organizationId: data.organizationId,
          serverId: server.id,
          hostname: server.hostname,
          platformDnsSteps,
        },
        'Hetzner platform DNS cleanup failed during deprovision; continuing with inventory cleanup',
      )
    }

    await updateJob({ currentStep: 'deleting_server_inventory' })
    const deleted = await serverRepository.remove(
      data.organizationId,
      server.id,
    )
    if (!deleted) {
      throw new Error('Server inventory cleanup failed')
    }

    await createLog({
      organizationId: data.organizationId,
      level: 'info',
      category: 'server',
      message: `Hetzner mail server "${server.name}" deprovisioned`,
      metadata: {
        serverId: server.id,
        clientId: server.clientId,
        ipAddress: server.ipAddress,
        hostname: server.hostname,
      },
    })

    const completed = await updateJob({
      status: 'completed',
      currentStep: 'completed',
      completedAt: new Date(),
      result: {
        hetznerServerId: hetznerServer?.id ?? null,
        hostname: server.hostname,
        ipAddress: server.ipAddress,
        platformDnsSteps,
        nameserverAutomation,
        warnings,
      },
    })

    return {
      job: completed ? mapProvisioningJob(completed) : mapProvisioningJob(job),
      server: {
        id: server.id,
        name: server.name,
        hostname: server.hostname,
        ipAddress: server.ipAddress,
      },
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
      message: `Hetzner mail server deprovisioning failed: ${message}`,
      metadata: {
        clientId: server.clientId,
        serverId: server.id,
        jobId: job.id,
        hostname: server.hostname,
        ipAddress: server.ipAddress,
      },
    })

    return {
      job: failed ? mapProvisioningJob(failed) : mapProvisioningJob(job),
      error: message,
    }
  }
}

export const deprovisionVultrMailServer = async (
  data: DeprovisionMailServerRequest,
) => {
  const server = await serverRepository.findById(
    data.organizationId,
    data.serverId,
  )
  if (!server) {
    throw new Error('Server not found')
  }
  if (server.provider !== 'vultr') {
    throw new Error('Only Vultr-managed servers can be deprovisioned here')
  }

  const domains = await domainRepository.findByServerId(
    data.organizationId,
    data.serverId,
  )
  const inboxes = await inboxRepository.findByServerId(
    data.organizationId,
    data.serverId,
  )
  if (domains.length > 0 || inboxes.length > 0) {
    throw new Error(
      'Remove all domains and inboxes before deprovisioning this Vultr server',
    )
  }

  const provider = await resolveActiveProvider(data.organizationId, 'vultr')
  if (!provider) {
    throw new Error('Active Vultr provider not found')
  }

  const sshConfig = parseRecord(server.sshConfig)
  const nameservers = parseNameservers(sshConfig.nameservers)
  const publicIpv6 = parseString(sshConfig.ipv6Address)
  const providerInstanceId = parseString(sshConfig.providerInstanceId)
  const firewallGroupId = parseString(sshConfig.firewallGroupId)
  const job = await infrastructureRepository.createProvisioningJob({
    organizationId: data.organizationId,
    clientId: server.clientId,
    serverId: server.id,
    infrastructureProviderId:
      provider.source === 'settings' ? provider.id : null,
    type: 'vultr_mail_server_deprovision',
    status: 'running',
    currentStep: 'deleting_vultr_server',
    input: {
      serverId: server.id,
      name: server.name,
      hostname: server.hostname,
      ipAddress: server.ipAddress,
      providerInstanceId,
      firewallGroupId,
      nameservers,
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
    const apiKey = decryptSecret(provider.encryptedApiKey)
    const warnings: string[] = []
    const vultrInstance = providerInstanceId
      ? await vultr.getInstance(apiKey, providerInstanceId).catch(() => null)
      : await vultr.findInstanceByIpv4(apiKey, server.ipAddress)

    if (vultrInstance?.id) {
      await vultr.deleteInstance(apiKey, vultrInstance.id)
    } else {
      warnings.push(
        `No live Vultr instance was found for IPv4 ${server.ipAddress}; continuing with DNS cleanup`,
      )
    }

    if (firewallGroupId) {
      try {
        await updateJob({ currentStep: 'deleting_vultr_firewall' })
        await vultr.deleteFirewallGroup(apiKey, firewallGroupId)
      } catch (error) {
        warnings.push(
          `Vultr firewall ${firewallGroupId} cleanup failed: ${
            error instanceof Error ? error.message : 'unknown error'
          }`,
        )
      }
    }

    let nameserverAutomation:
      | Awaited<ReturnType<typeof deprovisionNameserverAutomation>>
      | {
          skipped: true
          reason: string
        } = {
      skipped: true,
      reason: 'No dedicated nameserver hosts were configured on this server',
    }
    if (nameservers.length > 0) {
      await updateJob({ currentStep: 'removing_nameserver_automation' })
      try {
        nameserverAutomation = await deprovisionNameserverAutomation({
          organizationId: data.organizationId,
          hostname: server.hostname,
          nameservers,
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : 'unknown error'
        warnings.push(`Nameserver automation cleanup failed: ${message}`)
        logger.warn(
          {
            organizationId: data.organizationId,
            serverId: server.id,
            hostname: server.hostname,
            error,
          },
          'Vultr nameserver automation cleanup failed during deprovision; continuing with inventory cleanup',
        )
        nameserverAutomation = {
          skipped: true,
          reason: `Nameserver automation cleanup failed: ${message}`,
        }
      }
    }

    await updateJob({ currentStep: 'removing_platform_dns' })
    const platformDnsSteps = await deletePlatformRecords(data.organizationId, [
      { name: normalizeHost(server.hostname), type: 'A' },
      ...(publicIpv6
        ? [{ name: normalizeHost(server.hostname), type: 'AAAA' as const }]
        : []),
      ...nameservers.flatMap((nameserver) => [
        { name: normalizeHost(nameserver.host), type: 'A' as const },
        ...(nameserver.ipv6
          ? [{ name: normalizeHost(nameserver.host), type: 'AAAA' as const }]
          : []),
      ]),
    ])
    const platformDnsWarning = summarizeFailedSteps(
      'Platform DNS cleanup failed',
      platformDnsSteps,
    )
    if (platformDnsWarning) {
      warnings.push(platformDnsWarning)
      logger.warn(
        {
          organizationId: data.organizationId,
          serverId: server.id,
          hostname: server.hostname,
          platformDnsSteps,
        },
        'Vultr platform DNS cleanup failed during deprovision; continuing with inventory cleanup',
      )
    }

    await updateJob({ currentStep: 'deleting_server_inventory' })
    const deleted = await serverRepository.remove(
      data.organizationId,
      server.id,
    )
    if (!deleted) {
      throw new Error('Server inventory cleanup failed')
    }

    await createLog({
      organizationId: data.organizationId,
      level: 'info',
      category: 'server',
      message: `Vultr mail server "${server.name}" deprovisioned`,
      metadata: {
        serverId: server.id,
        clientId: server.clientId,
        vultrInstanceId: vultrInstance?.id ?? providerInstanceId,
        ipAddress: server.ipAddress,
        hostname: server.hostname,
      },
    })

    const completed = await updateJob({
      status: 'completed',
      currentStep: 'completed',
      completedAt: new Date(),
      result: {
        vultrInstanceId: vultrInstance?.id ?? providerInstanceId ?? null,
        hostname: server.hostname,
        ipAddress: server.ipAddress,
        platformDnsSteps,
        nameserverAutomation,
        warnings,
      },
    })

    return {
      job: completed ? mapProvisioningJob(completed) : mapProvisioningJob(job),
      server: {
        id: server.id,
        name: server.name,
        hostname: server.hostname,
        ipAddress: server.ipAddress,
      },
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
      message: `Vultr mail server deprovisioning failed: ${message}`,
      metadata: {
        clientId: server.clientId,
        serverId: server.id,
        jobId: job.id,
        hostname: server.hostname,
        ipAddress: server.ipAddress,
      },
    })

    return {
      job: failed ? mapProvisioningJob(failed) : mapProvisioningJob(job),
      error: message,
    }
  }
}

type ContaboProvisionSettings = {
  productId: ContaboMailServerProduct
  region: ContaboRegion
  imageId: string
  period: ContaboContractPeriod
  sshKeyIds: Array<string | number>
  provisionPublicKeys: string[]
}

const resolveContaboProvisionSettings = (
  data: {
    productId?: ContaboMailServerProduct
    buildId?: string
    region?: string
    image?: string
    imageId?: string
    period?: ContaboContractPeriod
    sshKeyIds: Array<string | number>
  },
  providerConfig: Record<string, unknown>,
): ContaboProvisionSettings => {
  const configuredProduct = parseString(providerConfig.defaultProductId)
  const productCandidate =
    data.productId ||
    data.buildId ||
    configuredProduct ||
    CONTABO_DEFAULT_PRODUCT

  if (productCandidate !== 'V153' && productCandidate !== 'V159') {
    throw new Error(
      'Automated Contabo mail provisioning only supports V153 and V159',
    )
  }

  const region = normalizeContaboRegion(
    data.region || parseString(providerConfig.defaultRegion),
  )

  const imageId =
    data.imageId ||
    data.image ||
    parseString(providerConfig.defaultImageId) ||
    CONTABO_DEFAULT_IMAGE_NAME

  const period = normalizeContaboPeriod(
    data.period ?? parseNumber(providerConfig.defaultPeriod),
  )

  const sshKeyIds =
    data.sshKeyIds.length > 0
      ? data.sshKeyIds
      : parseStringArray(providerConfig.defaultSshKeyIds)
  const provisionPublicKeys = parseStringArray(
    providerConfig.provisionPublicKeys,
  ).map((key) => String(key))

  return {
    productId: productCandidate,
    region,
    imageId,
    period,
    sshKeyIds,
    provisionPublicKeys,
  }
}

async function resolveContaboProvisionSshKeys(
  credentials: contabo.ContaboCredentials,
  settings: ContaboProvisionSettings,
) {
  if (settings.sshKeyIds.length > 0) {
    return await contabo.getSshKeyPublicKeys(credentials, settings.sshKeyIds)
  }

  const derivedProvisionPublicKey = derivePublicSshKeyFromPrivateKey(
    config.ssh.provisionPrivateKey,
  )
  const fallbackPublicKeys = [
    ...settings.provisionPublicKeys,
    ...config.ssh.provisionPublicKeys,
    ...(derivedProvisionPublicKey ? [derivedProvisionPublicKey] : []),
  ]
    .map((publicKey) => publicKey.trim())
    .filter(Boolean)
  const publicKeys = [...new Set(fallbackPublicKeys)]

  if (publicKeys.length === 0) {
    throw new Error(
      'At least one provisioning SSH public key is required for Contabo mail server provisioning. Add a Contabo SSH secret ID, set CONTABO_PROVISION_PUBLIC_KEYS / SSH_PROVISION_PUBLIC_KEYS, or set SSH_PROVISION_PRIVATE_KEY.',
    )
  }

  return { secretIds: [] as number[], publicKeys }
}

async function assertContaboMailServerPreflight({
  organizationId,
  credentials,
  settings,
  hostname,
}: {
  organizationId: string
  credentials: contabo.ContaboCredentials
  settings: ContaboProvisionSettings
  hostname: string | null
}) {
  const dnsTargets = await resolvePowerDnsTargetsForPlatform(organizationId)
  if (dnsTargets.length === 0) {
    throw new Error(
      'No active PowerDNS target is configured. Set PDNS_TARGETS or add an active DNS target before launching a Contabo mail server.',
    )
  }

  if (hostname) {
    const existingHostname =
      await serverRepository.findByHostnameGlobal(hostname)
    if (existingHostname) {
      throw new Error(`Server hostname ${hostname} is already reserved`)
    }
  }

  const verification = await contabo.verifyCredentials(credentials)
  if (!verification.valid) {
    throw new Error(verification.message)
  }

  const sshKeys = await resolveContaboProvisionSshKeys(credentials, settings)

  const image = await contabo.resolveImageId(credentials, settings.imageId)

  return { ...sshKeys, imageId: image.imageId, imageName: image.name }
}

export const provisionContaboMailServer = async (
  data: ProvisionMailServerRequest,
) => {
  if (data.acknowledgePurchase !== true) {
    return {
      error:
        'Confirm the prepaid Contabo purchase terms before launching this server.',
    }
  }

  const provider = data.providerId
    ? await resolveProviderById(data.organizationId, data.providerId)
    : await resolveActiveProvider(data.organizationId, 'contabo')

  if (!provider) {
    throw new Error('Active Contabo provider not found')
  }
  if (provider.provider !== 'contabo') {
    throw new Error('Selected provider is not Contabo')
  }

  const client = await clientRepository.findById(
    data.organizationId,
    data.clientId,
  )
  if (!client) {
    throw new Error('Client not found')
  }

  const providerConfig = parseRecord(provider.config)
  const settings = resolveContaboProvisionSettings(data, providerConfig)
  const credentials = decryptContaboCredentials(provider)

  let hostname: string
  try {
    hostname = await allocateHostname(
      data.organizationId,
      data.clientId,
      data.hostname,
      data.nameserverLabel,
    )
  } catch (error) {
    if (isMissingInfrastructureTableError(error)) {
      throw new Error(PROVISIONING_SCHEMA_ERROR_MESSAGE)
    }
    throw error
  }

  await assertContaboMailServerPreflight({
    organizationId: data.organizationId,
    credentials,
    settings,
    hostname,
  })

  const serverName = data.name || hostname

  let job: DBProvisioningJob
  try {
    job = await infrastructureRepository.createProvisioningJob({
      organizationId: data.organizationId,
      clientId: data.clientId,
      infrastructureProviderId:
        provider.source === 'settings' ? provider.id : null,
      serverId: null,
      type: 'contabo_mail_server',
      status: 'running',
      currentStep: 'queued',
      input: {
        name: serverName,
        hostname,
        nameserverLabel: data.nameserverLabel,
        providerId: provider.id,
        productId: settings.productId,
        region: settings.region,
        imageId: settings.imageId,
        period: settings.period,
        sshKeyIds: settings.sshKeyIds,
        provisionNameservers: data.provisionNameservers,
        clientId: data.clientId,
      },
      result: {},
      errorMessage: null,
      startedAt: new Date(),
      completedAt: null,
    })
  } catch (error) {
    if (isMissingInfrastructureTableError(error)) {
      throw new Error(PROVISIONING_SCHEMA_ERROR_MESSAGE)
    }
    throw error
  }

  await addContaboMailServerProvision(data.organizationId, job.id)

  return { job: mapProvisioningJob(job), queued: true }
}

export const runContaboMailServerProvisioningJob = async (
  organizationId: string,
  jobId: string,
) => {
  const job = await infrastructureRepository.findProvisioningJob(
    organizationId,
    jobId,
  )
  if (!job) {
    throw new Error(`Provisioning job ${jobId} was not found`)
  }

  const updateJob = (
    patch: Parameters<typeof infrastructureRepository.updateProvisioningJob>[2],
  ) =>
    infrastructureRepository.updateProvisioningJob(organizationId, jobId, patch)

  const input = parseRecord(job.input)
  const hostname = parseString(input.hostname) ?? ''
  const serverName = parseString(input.name) ?? hostname
  const clientId = parseString(input.clientId) ?? job.clientId ?? ''
  const providerId = parseString(input.providerId)
  const provisionNameservers = input.provisionNameservers === true

  let contaboInstanceId: number | null = null
  let inventoryServerId: string | null = null

  try {
    if (!hostname || !clientId) {
      throw new Error('Provisioning job input is missing hostname or client')
    }

    const provider = providerId
      ? await resolveProviderById(organizationId, providerId)
      : await resolveActiveProvider(organizationId, 'contabo')
    if (!provider || provider.provider !== 'contabo') {
      throw new Error('Active Contabo provider not found')
    }

    const credentials = decryptContaboCredentials(provider)
    const settings = resolveContaboProvisionSettings(
      {
        productId: parseString(input.productId) as
          | ContaboMailServerProduct
          | undefined,
        region: parseString(input.region),
        imageId: parseString(input.imageId),
        period: parseNumber(input.period) as ContaboContractPeriod | undefined,
        sshKeyIds: parseStringArray(input.sshKeyIds),
      },
      parseRecord(provider.config),
    )

    await updateJob({ currentStep: 'preflight' })
    const { publicKeys, secretIds, imageId, imageName } =
      await assertContaboMailServerPreflight({
        organizationId,
        credentials,
        settings,
        hostname,
      })

    const namespace = await ensureClientDnsNamespace(organizationId, clientId)
    const cloudInit = buildMailServerCloudInit(hostname, publicKeys)

    const reinstallInstanceId = parseNumber(input.reinstallInstanceId)
    let instance: contabo.ContaboInstance

    if (reinstallInstanceId) {
      await updateJob({
        currentStep: 'creating_contabo_instance',
        result: { ...parseRecord(job.result), reinstallInstanceId },
      })

      const reinstalled = await contabo.reinstallInstance(
        credentials,
        reinstallInstanceId,
        {
          imageId,
          ...(secretIds.length > 0 ? { sshKeys: secretIds } : {}),
          userData: cloudInit,
          defaultUser: 'root',
        },
      )
      instance =
        reinstalled ??
        (await contabo.getInstance(credentials, reinstallInstanceId))!
      if (!instance) {
        throw new Error(
          `Contabo instance ${reinstallInstanceId} could not be reinstalled`,
        )
      }
    } else {
      await updateJob({
        currentStep: 'creating_contabo_instance',
        result: { ...parseRecord(job.result), purchaseAttemptedAt: new Date() },
      })

      instance = await contabo.createInstance(credentials, {
        productId: settings.productId,
        region: settings.region,
        imageId,
        period: settings.period,
        displayName: serverName,
        ...(secretIds.length > 0 ? { sshKeys: secretIds } : {}),
        defaultUser: 'root',
        userData: cloudInit,
      })
    }
    contaboInstanceId = instance.instanceId

    await updateJob({
      currentStep: 'waiting_for_instance',
      result: {
        contaboInstanceId,
        period: settings.period,
        productId: settings.productId,
        region: settings.region,
        imageId,
        imageName,
      },
    })

    const liveInstance = await contabo.waitForInstanceRunning(
      credentials,
      instance.instanceId,
      {
        onProgress: async (status) => {
          await updateJob({
            currentStep: 'waiting_for_instance',
            result: {
              contaboInstanceId,
              instanceStatus: status,
            },
          })
        },
      },
    )

    const publicIp = contabo.getPrimaryIpv4(liveInstance)
    if (!publicIp) {
      throw new Error('Contabo instance has no public IPv4 address')
    }
    const publicIpv6 = contabo.getPrimaryIpv6(liveInstance)

    const warnings: string[] = []
    if (!publicIpv6) {
      warnings.push(
        'Contabo instance has no public IPv6 address; AAAA records and IPv6 PTR were skipped',
      )
    }

    const existingIp = await serverRepository.findByIpAddressGlobal(publicIp)
    if (existingIp) {
      throw new Error(`Server IP ${publicIp} is already assigned in inventory`)
    }

    await updateJob({ currentStep: 'configuring_rdns' })
    const ptrV4 = await contabo.setPtrRecord(credentials, publicIp, hostname)
    let ptrV6: Awaited<ReturnType<typeof contabo.setPtrRecord>> | null = null
    if (publicIpv6) {
      ptrV6 = await contabo.setPtrRecord(credentials, publicIpv6, hostname)
    }

    if (ptrV4.manualRequired || ptrV6?.manualRequired) {
      warnings.push(
        `${contabo.CONTABO_MANUAL_PTR_MESSAGE} Set ${publicIp}${
          publicIpv6 ? ` and ${publicIpv6}` : ''
        } to ${hostname}.`,
      )
    } else {
      if (!ptrV4.success) {
        warnings.push(
          `IPv4 PTR could not be set automatically (${ptrV4.error}). Set it manually before sending.`,
        )
      }
      if (ptrV6 && !ptrV6.success) {
        warnings.push(
          `IPv6 PTR could not be set automatically (${ptrV6.error}).`,
        )
      }
    }

    const mailServerNameservers = provisionNameservers
      ? buildMailServerNameservers(hostname, publicIp, publicIpv6)
      : namespace.nameservers

    let nameserverAutomation: Awaited<
      ReturnType<typeof provisionNameserverAutomation>
    > | null = null
    if (provisionNameservers) {
      await updateJob({ currentStep: 'configuring_nameservers' })
      nameserverAutomation = await provisionNameserverAutomation({
        organizationId,
        hostname,
        publicIp,
        publicIpv6: publicIpv6 ?? undefined,
        nameservers: mailServerNameservers,
      })

      if ('skipped' in nameserverAutomation.cloudflare) {
        warnings.push(nameserverAutomation.cloudflare.reason)
      }
      const porkbunOutcome = nameserverAutomation.porkbun
      if ('failed' in porkbunOutcome && porkbunOutcome.failed) {
        warnings.push(
          porkbunOutcome.error ?? 'Registrar glue records could not be created',
        )
      }
    }

    await updateJob({ currentStep: 'publishing_platform_dns' })
    const platformRrsets: powerdns.PdnsRRSet[] = [
      powerdns.aRecord(normalizeHost(hostname), publicIp),
      ...(publicIpv6
        ? [powerdns.aaaaRecord(normalizeHost(hostname), publicIpv6)]
        : []),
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
      organizationId,
      platformRrsets,
      { conflictMode: 'patch' },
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
      organizationId,
      clientId,
      name: serverName,
      hostname,
      ipAddress: publicIp,
      provider: 'contabo',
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
        providerInstanceId: String(contaboInstanceId),
        productId: settings.productId,
        region: settings.region,
        period: settings.period,
        dnsAuthority: provisionNameservers ? 'local' : 'shared',
        mailboxAddCommand: '/usr/local/bin/dovecot-add-mailbox',
        mailboxRemoveCommand: '/usr/local/bin/dovecot-remove-mailbox',
        nameservers: mailServerNameservers,
      },
      status: 'disconnected',
    })
    inventoryServerId = server.id

    try {
      const ipAddress = await reputationRepository.createIpAddress({
        organizationId,
        serverId: server.id,
        address: publicIp,
      })
      if (ipAddress) {
        await addIpBlacklistCheck(organizationId, ipAddress.id)
      }
    } catch (error) {
      logger.warn(
        { error, serverId: server.id, ipAddress: publicIp },
        'Failed to register newly provisioned Contabo IP for reputation checks',
      )
    }

    await createLog({
      organizationId,
      level: warnings.length > 0 ? 'warn' : 'info',
      category: 'server',
      message: `Contabo mail server "${serverName}" provisioned`,
      metadata: {
        serverId: server.id,
        clientId,
        contaboInstanceId,
        publicIp,
        publicIpv6,
        hostname,
        warnings,
      },
    })

    const completed = await updateJob({
      status: 'completed',
      currentStep: 'completed',
      serverId: server.id,
      completedAt: new Date(),
      result: {
        contaboInstanceId,
        publicIp,
        publicIpv6,
        hostname,
        serverId: server.id,
        ptrV4,
        ptrV6,
        period: settings.period,
        productId: settings.productId,
        region: settings.region,
        nameserverAutomation,
        platformDnsSteps,
        clientDnsNamespace: namespace,
        warnings,
      },
    })

    return {
      job: completed ? mapProvisioningJob(completed) : mapProvisioningJob(job),
      server,
      warnings,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    const recovery =
      contaboInstanceId && !inventoryServerId
        ? `Contabo instance ${contaboInstanceId} was purchased and is still running. Reinstall it to retry; do not launch a replacement because it would be charged again.`
        : null

    const failed = await updateJob({
      status: 'failed',
      errorMessage: recovery ? `${message} - ${recovery}` : message,
      completedAt: new Date(),
      result: {
        ...parseRecord(job.result),
        ...(contaboInstanceId ? { contaboInstanceId } : {}),
        ...(recovery ? { recovery } : {}),
      },
    })

    await createLog({
      organizationId,
      level: 'error',
      category: 'server',
      message: recovery
        ? `Contabo mail server provisioning failed: ${message}. ${recovery}`
        : `Contabo mail server provisioning failed: ${message}`,
      metadata: {
        clientId,
        jobId,
        hostname,
        ...(contaboInstanceId ? { contaboInstanceId } : {}),
      },
    })

    return {
      job: failed ? mapProvisioningJob(failed) : mapProvisioningJob(job),
      error: message,
    }
  }
}

export const deprovisionContaboMailServer = async (
  data: DeprovisionMailServerRequest,
) => {
  if (data.acknowledgeNoRefund !== true) {
    return {
      error:
        'Confirm that Contabo cancellation takes effect at the end of the paid term before deprovisioning.',
    }
  }

  const server = await serverRepository.findById(
    data.organizationId,
    data.serverId,
  )
  if (!server) {
    throw new Error('Server not found')
  }
  if (server.provider !== 'contabo') {
    throw new Error('Only Contabo-managed servers can be deprovisioned here')
  }

  const domains = await domainRepository.findByServerId(
    data.organizationId,
    data.serverId,
  )
  const inboxes = await inboxRepository.findByServerId(
    data.organizationId,
    data.serverId,
  )
  if (domains.length > 0 || inboxes.length > 0) {
    throw new Error(
      'Remove all domains and inboxes before deprovisioning this Contabo server',
    )
  }

  const provider = await resolveActiveProvider(data.organizationId, 'contabo')
  if (!provider) {
    throw new Error('Active Contabo provider not found')
  }

  const sshConfig = parseRecord(server.sshConfig)
  const nameservers = parseNameservers(sshConfig.nameservers)
  const publicIpv6 = parseString(sshConfig.ipv6Address)

  const job = await infrastructureRepository.createProvisioningJob({
    organizationId: data.organizationId,
    clientId: server.clientId,
    serverId: server.id,
    infrastructureProviderId:
      provider.source === 'settings' ? provider.id : null,
    type: 'contabo_mail_server_deprovision',
    status: 'running',
    currentStep: 'cancelling_contabo_instance',
    input: {
      serverId: server.id,
      name: server.name,
      hostname: server.hostname,
      ipAddress: server.ipAddress,
      nameservers,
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
    const credentials = decryptContaboCredentials(provider)
    const warnings: string[] = []
    let contaboInstanceId: number | null = null

    const instance = await contabo.findInstanceByIpv4(
      credentials,
      server.ipAddress,
    )
    if (instance) {
      contaboInstanceId = instance.instanceId
      const { alreadyCancelled } = await contabo.cancelInstance(
        credentials,
        instance.instanceId,
      )
      warnings.push(
        alreadyCancelled
          ? `Contabo instance ${instance.instanceId} was already cancelled; continuing with DNS and inventory cleanup.`
          : `Contabo instance ${instance.instanceId} is cancelled; billing stops at the end of the paid term and no refund is issued.`,
      )
    } else {
      warnings.push(
        `No live Contabo instance was found for IPv4 ${server.ipAddress}; continuing with DNS cleanup`,
      )
    }

    let nameserverAutomation:
      | Awaited<ReturnType<typeof deprovisionNameserverAutomation>>
      | { skipped: true; reason: string } = {
      skipped: true,
      reason: 'No dedicated nameserver hosts were configured on this server',
    }
    if (nameservers.length > 0) {
      await updateJob({ currentStep: 'removing_nameserver_automation' })
      try {
        nameserverAutomation = await deprovisionNameserverAutomation({
          organizationId: data.organizationId,
          hostname: server.hostname,
          nameservers,
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : 'unknown error'
        warnings.push(`Nameserver automation cleanup failed: ${message}`)
        logger.warn(
          {
            organizationId: data.organizationId,
            serverId: server.id,
            hostname: server.hostname,
            error,
          },
          'Contabo nameserver automation cleanup failed during deprovision; continuing with inventory cleanup',
        )
        nameserverAutomation = {
          skipped: true,
          reason: `Nameserver automation cleanup failed: ${message}`,
        }
      }
    }

    await updateJob({ currentStep: 'removing_platform_dns' })
    const platformDnsSteps = await deletePlatformRecords(
      data.organizationId,
      [
        { name: normalizeHost(server.hostname), type: 'A' },
        ...(publicIpv6
          ? [{ name: normalizeHost(server.hostname), type: 'AAAA' as const }]
          : []),
        ...nameservers.flatMap((nameserver) => [
          { name: normalizeHost(nameserver.host), type: 'A' as const },
          ...(nameserver.ipv6
            ? [{ name: normalizeHost(nameserver.host), type: 'AAAA' as const }]
            : []),
        ]),
      ],
      platformZoneForHostname(server.hostname),
    )
    const platformDnsWarning = summarizeFailedSteps(
      'Platform DNS cleanup failed',
      platformDnsSteps,
    )
    if (platformDnsWarning) {
      warnings.push(platformDnsWarning)
      logger.warn(
        {
          organizationId: data.organizationId,
          serverId: server.id,
          hostname: server.hostname,
          platformDnsSteps,
        },
        'Contabo platform DNS cleanup failed during deprovision; continuing with inventory cleanup',
      )
    }

    await updateJob({ currentStep: 'deleting_server_inventory' })
    const deleted = await serverRepository.remove(
      data.organizationId,
      server.id,
    )
    if (!deleted) {
      throw new Error('Server inventory cleanup failed')
    }

    await createLog({
      organizationId: data.organizationId,
      level: 'info',
      category: 'server',
      message: `Contabo mail server "${server.name}" deprovisioned`,
      metadata: {
        serverId: server.id,
        clientId: server.clientId,
        ipAddress: server.ipAddress,
        hostname: server.hostname,
        contaboInstanceId,
        warnings,
      },
    })

    const completed = await updateJob({
      status: 'completed',
      currentStep: 'completed',
      completedAt: new Date(),
      result: {
        contaboInstanceId,
        hostname: server.hostname,
        ipAddress: server.ipAddress,
        platformDnsSteps,
        nameserverAutomation,
        warnings,
      },
    })

    return {
      job: completed ? mapProvisioningJob(completed) : mapProvisioningJob(job),
      server: {
        id: server.id,
        name: server.name,
        hostname: server.hostname,
        ipAddress: server.ipAddress,
      },
      warnings,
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
      message: `Contabo mail server deprovisioning failed: ${message}`,
      metadata: {
        clientId: server.clientId,
        serverId: server.id,
        jobId: job.id,
        hostname: server.hostname,
        ipAddress: server.ipAddress,
      },
    })

    return {
      job: failed ? mapProvisioningJob(failed) : mapProvisioningJob(job),
      error: message,
    }
  }
}

function unsupportedProviderError(providerId: ServerLaunchProviderId) {
  if (providerId === 'rarecloud') {
    return 'RareCloud is not enabled for one-click launch yet: its API can create cloud VMs and firewalls, but it does not expose arbitrary cloud-init user data or reverse DNS/PTR for the zero-touch mail-server workflow.'
  }
  if (providerId === 'ovhcloud') {
    return 'OVHcloud is not enabled for one-click launch yet: REST API credentials and Public Cloud prerequisites can be verified, but the mail stack install script must be delivered through OVH/OpenStack user_data before creating paid nodes.'
  }

  return `${providerId} provisioning is not enabled`
}

export const provisionMailServer = async (data: ProvisionMailServerRequest) => {
  if (data.provider === 'hetzner') {
    return await provisionHetznerMailServer({
      organizationId: data.organizationId,
      clientId: data.clientId,
      providerId: data.providerId,
      name: data.name,
      hostname: data.hostname,
      nameserverLabel: data.nameserverLabel,
      location: data.location as HetznerLocationId | undefined,
      serverType: data.buildId as HetznerMailServerType | undefined,
      budgetTier:
        data.buildId === 'cax11'
          ? 'usd_5'
          : data.buildId === 'cx33'
            ? 'usd_6'
            : undefined,
      image: data.image ?? 'ubuntu-24.04',
      sshKeyIds: data.sshKeyIds,
      createFirewall: data.createFirewall,
      firewallId:
        typeof data.firewallId === 'number' ? data.firewallId : undefined,
      provisionNameservers: data.provisionNameservers,
      startAfterCreate: data.startAfterCreate,
    })
  }

  if (data.provider === 'vultr') {
    return await provisionVultrMailServer(data)
  }

  if (data.provider === 'contabo') {
    return await provisionContaboMailServer(data)
  }

  return {
    error: unsupportedProviderError(data.provider),
  }
}

export const deprovisionMailServer = async (
  data: DeprovisionMailServerRequest,
) => {
  const server = await serverRepository.findById(
    data.organizationId,
    data.serverId,
  )
  if (!server) {
    throw new Error('Server not found')
  }

  if (server.provider === 'hetzner') {
    return await deprovisionHetznerMailServer(data)
  }
  if (server.provider === 'vultr') {
    return await deprovisionVultrMailServer(data)
  }
  if (server.provider === 'contabo') {
    return await deprovisionContaboMailServer(data)
  }
  if (server.provider === 'rarecloud' || server.provider === 'ovhcloud') {
    return {
      error: unsupportedProviderError(server.provider),
    }
  }

  return {
    error: `Server provider "${server.provider ?? 'unknown'}" is not managed by the cloud deprovision pipeline`,
  }
}

export const getProvisioningJob = async (
  organizationId: string,
  jobId: string,
) => {
  let job: DBProvisioningJob | undefined
  try {
    job = await infrastructureRepository.findProvisioningJob(
      organizationId,
      jobId,
    )
  } catch (error) {
    if (isMissingInfrastructureTableError(error)) {
      throw new Error(PROVISIONING_SCHEMA_ERROR_MESSAGE)
    }
    throw error
  }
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
  let jobs: DBProvisioningJob[]
  try {
    jobs = await infrastructureRepository.listProvisioningJobs(
      organizationId,
      filters,
    )
  } catch (error) {
    if (isMissingInfrastructureTableError(error)) {
      return []
    }
    throw error
  }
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

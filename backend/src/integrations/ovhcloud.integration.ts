import { createHash } from 'node:crypto'

const OVHCLOUD_ENDPOINTS = {
  'ovh-us': 'https://api.us.ovhcloud.com/1.0',
  'ovh-ca': 'https://ca.api.ovh.com/1.0',
  'ovh-eu': 'https://eu.api.ovh.com/1.0',
  'ovh-ca-v1': 'https://api.ca.ovhcloud.com/v1',
  'ovh-us-v1': 'https://api.us.ovhcloud.com/v1',
} as const

export type OvhcloudEndpoint = keyof typeof OVHCLOUD_ENDPOINTS

export interface OvhcloudCredentials {
  applicationKey: string
  applicationSecret: string
  consumerKey: string
  endpoint?: string
}

export interface OvhcloudCloudFlavor {
  id?: string
  name?: string
  region?: string
  available?: boolean
  osType?: string
  type?: string
  planCodes?: unknown
  ram?: number
  vcpus?: number
  disk?: number
}

export interface OvhcloudCloudImage {
  id?: string
  name?: string
  region?: string
  status?: string
  type?: string
  visibility?: string
  user?: string
  minDisk?: number
  minRam?: number
}

export interface OvhcloudCloudRegion {
  name?: string
  continentCode?: string
  datacenterLocation?: string
  enabled?: boolean
  status?: string
}

export interface OvhcloudCloudSshKey {
  id?: string
  name?: string
  publicKey?: string
  regions?: string[]
}

export interface OvhcloudCloudInstance {
  id?: string
  name?: string
  flavorId?: string
  imageId?: string
  region?: string
  status?: string
  ipAddresses?: Array<{
    ip?: string
    version?: number
    type?: string
  }>
}

export interface OvhcloudCreateCloudInstanceRequest {
  name: string
  flavorId: string
  imageId: string
  region: string
  sshKeyId: string
  monthlyBilling?: boolean
}

export const OVHCLOUD_MAIL_SERVER_ENDPOINTS = {
  verifyAccount: 'GET /me',
  currentCredential: 'GET /auth/currentCredential',
  listVps: 'GET /vps',
  getVps: 'GET /vps/{serviceName}',
  listVpsImages: 'GET /vps/{serviceName}/images/available',
  rebuildVps: 'POST /vps/{serviceName}/rebuild',
  terminateVps: 'POST /vps/{serviceName}/terminate',
  confirmVpsTermination: 'POST /vps/{serviceName}/confirmTermination',
  listDedicatedServers: 'GET /dedicated/server',
  reinstallDedicatedServer: 'POST /dedicated/server/{serviceName}/reinstall',
  getDedicatedServerTask: 'GET /dedicated/server/{serviceName}/task/{taskId}',
  listCloudProjects: 'GET /cloud/project',
  listCloudFlavors: 'GET /cloud/project/{serviceName}/flavor',
  listCloudImages: 'GET /cloud/project/{serviceName}/image',
  listCloudRegions: 'GET /cloud/project/{serviceName}/region',
  listCloudSshKeys: 'GET /cloud/project/{serviceName}/sshkey',
  createCloudSshKey: 'POST /cloud/project/{serviceName}/sshkey',
  createCloudInstance: 'POST /cloud/project/{serviceName}/instance',
  listCloudInstances: 'GET /cloud/project/{serviceName}/instance',
  deleteCloudInstance:
    'DELETE /cloud/project/{serviceName}/instance/{instanceId}',
  createReverseDns: 'POST /ip/{ip}/reverse',
  getReverseDns: 'GET /ip/{ip}/reverse/{ipReverse}',
  terminateService: 'POST /service/{serviceId}/terminate',
} as const

const normalizeString = (value: unknown) =>
  typeof value === 'string' ? value.trim() : ''

const isActiveRegion = (region: OvhcloudCloudRegion | string) => {
  if (typeof region === 'string') return Boolean(region.trim())
  const status = normalizeString(region.status).toLowerCase()
  return region.enabled !== false && !['down', 'disabled'].includes(status)
}

const regionName = (region: OvhcloudCloudRegion | string) =>
  typeof region === 'string'
    ? normalizeString(region)
    : normalizeString(region.name)

const isFlavorInRegion = (flavor: OvhcloudCloudFlavor, region: string) => {
  const flavorRegion = normalizeString(flavor.region)
  return !flavorRegion || flavorRegion === region
}

const isImageInRegion = (image: OvhcloudCloudImage, region: string) => {
  const imageRegion = normalizeString(image.region)
  return !imageRegion || imageRegion === region
}

const isUsableImage = (image: OvhcloudCloudImage) => {
  const status = normalizeString(image.status).toLowerCase()
  return !status || ['active', 'available'].includes(status)
}

const scoreFlavor = (flavor: OvhcloudCloudFlavor) => {
  const ram = Number.isFinite(flavor.ram) ? (flavor.ram as number) : 999_999
  const vcpus = Number.isFinite(flavor.vcpus)
    ? (flavor.vcpus as number)
    : 999_999
  const disk = Number.isFinite(flavor.disk) ? (flavor.disk as number) : 999_999

  return ram * 100_000 + vcpus * 1_000 + disk
}

const credentialRuleAllows = (
  rule: { method?: string; path?: string },
  required: { method: string; path: string },
) => {
  if ((rule.method ?? '').toUpperCase() !== required.method) return false
  const rulePath = rule.path ?? ''
  if (rulePath === required.path) return true

  const escaped = rulePath
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
  return new RegExp(`^${escaped}$`).test(required.path)
}

const credentialAllows = (
  rules: Array<{ method?: string; path?: string }> | undefined,
  required: { method: string; path: string },
) => Boolean(rules?.some((rule) => credentialRuleAllows(rule, required)))

function resolveEndpoint(endpoint?: string) {
  const normalized = endpoint?.trim() || 'ovh-us'
  if (normalized in OVHCLOUD_ENDPOINTS) {
    return OVHCLOUD_ENDPOINTS[normalized as OvhcloudEndpoint]
  }

  return normalized.replace(/\/+$/, '')
}

async function getTimestamp(baseUrl: string) {
  const response = await fetch(`${baseUrl}/auth/time`)
  if (!response.ok) {
    throw new Error(`OVHcloud API time endpoint failed: ${response.status}`)
  }

  return (await response.text()).trim()
}

function buildSignature({
  applicationSecret,
  consumerKey,
  method,
  url,
  body,
  timestamp,
}: {
  applicationSecret: string
  consumerKey: string
  method: string
  url: string
  body: string
  timestamp: string
}) {
  const payload = [
    applicationSecret,
    consumerKey,
    method.toUpperCase(),
    url,
    body,
    timestamp,
  ].join('+')

  return `$1$${createHash('sha1').update(payload).digest('hex')}`
}

async function apiRequest<T>(
  credentials: OvhcloudCredentials,
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase()
  const baseUrl = resolveEndpoint(credentials.endpoint)
  const url = `${baseUrl}${path}`
  const body = typeof options.body === 'string' ? options.body : ''
  const timestamp = await getTimestamp(baseUrl)
  const signature = buildSignature({
    applicationSecret: credentials.applicationSecret,
    consumerKey: credentials.consumerKey,
    method,
    url,
    body,
    timestamp,
  })

  const response = await fetch(url, {
    ...options,
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Ovh-Application': credentials.applicationKey,
      'X-Ovh-Consumer': credentials.consumerKey,
      'X-Ovh-Signature': signature,
      'X-Ovh-Timestamp': timestamp,
      ...(options.headers || {}),
    },
  })

  if (!response.ok) {
    const message = await response.text().catch(() => '')
    throw new Error(`OVHcloud API error ${response.status}: ${message}`)
  }

  if (response.status === 204) {
    return undefined as T
  }

  return (await response.json()) as T
}

export async function getCurrentCredential(credentials: OvhcloudCredentials) {
  return await apiRequest<{
    credentialId?: number
    status?: string
    rules?: Array<{ method?: string; path?: string }>
    allowedIPs?: string[]
  }>(credentials, '/auth/currentCredential')
}

export async function listVps(credentials: OvhcloudCredentials) {
  return await apiRequest<string[]>(credentials, '/vps')
}

export async function listDedicatedServers(credentials: OvhcloudCredentials) {
  return await apiRequest<string[]>(credentials, '/dedicated/server')
}

export async function listCloudProjects(credentials: OvhcloudCredentials) {
  return await apiRequest<string[]>(credentials, '/cloud/project')
}

export async function listCloudRegions(
  credentials: OvhcloudCredentials,
  serviceName: string,
) {
  return await apiRequest<Array<OvhcloudCloudRegion | string>>(
    credentials,
    `/cloud/project/${encodeURIComponent(serviceName)}/region`,
  )
}

export async function listCloudFlavors(
  credentials: OvhcloudCredentials,
  serviceName: string,
) {
  return await apiRequest<OvhcloudCloudFlavor[]>(
    credentials,
    `/cloud/project/${encodeURIComponent(serviceName)}/flavor`,
  )
}

export async function listCloudImages(
  credentials: OvhcloudCredentials,
  serviceName: string,
) {
  return await apiRequest<OvhcloudCloudImage[]>(
    credentials,
    `/cloud/project/${encodeURIComponent(serviceName)}/image`,
  )
}

export async function listCloudSshKeys(
  credentials: OvhcloudCredentials,
  serviceName: string,
) {
  return await apiRequest<OvhcloudCloudSshKey[]>(
    credentials,
    `/cloud/project/${encodeURIComponent(serviceName)}/sshkey`,
  )
}

export async function createCloudSshKey(
  credentials: OvhcloudCredentials,
  serviceName: string,
  input: { name: string; publicKey: string },
) {
  return await apiRequest<OvhcloudCloudSshKey>(
    credentials,
    `/cloud/project/${encodeURIComponent(serviceName)}/sshkey`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  )
}

export async function createCloudInstance(
  credentials: OvhcloudCredentials,
  serviceName: string,
  input: OvhcloudCreateCloudInstanceRequest,
) {
  return await apiRequest<OvhcloudCloudInstance>(
    credentials,
    `/cloud/project/${encodeURIComponent(serviceName)}/instance`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  )
}

export async function deleteCloudInstance(
  credentials: OvhcloudCredentials,
  serviceName: string,
  instanceId: string,
) {
  await apiRequest<unknown>(
    credentials,
    `/cloud/project/${encodeURIComponent(serviceName)}/instance/${encodeURIComponent(instanceId)}`,
    {
      method: 'DELETE',
    },
  )
}

export async function assessCloudMailServerFeasibility(
  credentials: OvhcloudCredentials,
  options?: {
    projectId?: string
    region?: string
    flavorId?: string
    imageId?: string
    sshKeyId?: string
    hasProvisionPublicKey?: boolean
  },
) {
  const credential = await getCurrentCredential(credentials)
  const projects = await listCloudProjects(credentials)
  const projectId =
    options?.projectId && projects.includes(options.projectId)
      ? options.projectId
      : projects[0]

  if (!projectId) {
    return {
      feasible: false,
      reason: 'No OVH Public Cloud project is available to this consumer key',
      credentialStatus: credential.status,
      projectCount: 0,
    }
  }

  const [regions, flavors, images, sshKeys] = await Promise.all([
    listCloudRegions(credentials, projectId),
    listCloudFlavors(credentials, projectId),
    listCloudImages(credentials, projectId),
    listCloudSshKeys(credentials, projectId),
  ])

  const region =
    options?.region ||
    regions
      .map(regionName)
      .find((name, index) => name && isActiveRegion(regions[index])) ||
    regions.map(regionName).find(Boolean)

  if (!region) {
    return {
      feasible: false,
      reason:
        'No OVH Public Cloud region is available for the selected project',
      credentialStatus: credential.status,
      projectCount: projects.length,
      projectId,
    }
  }

  const regionFlavors = flavors.filter(
    (flavor) => flavor.available !== false && isFlavorInRegion(flavor, region),
  )
  const requestedFlavor = options?.flavorId
    ? regionFlavors.find(
        (flavor) =>
          normalizeString(flavor.id) === options.flavorId ||
          normalizeString(flavor.name) === options.flavorId,
      )
    : undefined
  const d2Flavor = regionFlavors.find(
    (flavor) =>
      normalizeString(flavor.id).toLowerCase() === 'd2-2' ||
      normalizeString(flavor.name).toLowerCase() === 'd2-2',
  )
  const selectedFlavor =
    requestedFlavor ||
    d2Flavor ||
    [...regionFlavors].sort(
      (left, right) => scoreFlavor(left) - scoreFlavor(right),
    )[0]

  const regionImages = images.filter(
    (image) => isUsableImage(image) && isImageInRegion(image, region),
  )
  const requestedImage = options?.imageId
    ? regionImages.find(
        (image) => normalizeString(image.id) === options.imageId,
      )
    : undefined
  const ubuntu2404 = regionImages.find((image) =>
    normalizeString(image.name).toLowerCase().includes('ubuntu 24.04'),
  )
  const selectedImage = requestedImage || ubuntu2404

  const selectedSshKey = options?.sshKeyId
    ? sshKeys.find(
        (sshKey) =>
          normalizeString(sshKey.id) === options.sshKeyId ||
          normalizeString(sshKey.name) === options.sshKeyId,
      )
    : sshKeys[0]

  const requiredWriteRules = [
    { method: 'POST', path: `/cloud/project/${projectId}/sshkey` },
    { method: 'POST', path: `/cloud/project/${projectId}/instance` },
    {
      method: 'DELETE',
      path: `/cloud/project/${projectId}/instance/instance-id`,
    },
    { method: 'POST', path: '/ip/0.0.0.0/reverse' },
  ]
  const missingWriteRules = requiredWriteRules.filter(
    (required) => !credentialAllows(credential.rules, required),
  )
  const hasSshKeyMaterial =
    Boolean(selectedSshKey?.id) || Boolean(options?.hasProvisionPublicKey)
  const blockers = [
    ...(selectedFlavor?.id ? [] : ['No usable OVH Public Cloud flavor found']),
    ...(selectedImage?.id
      ? []
      : ['No Ubuntu 24.04 image found in the selected OVH region']),
    ...(hasSshKeyMaterial
      ? []
      : [
          'No OVH cloud SSH key exists and no local provisioning public key is available to import',
        ]),
    ...missingWriteRules.map(
      (rule) => `Consumer key may be missing ${rule.method} ${rule.path}`,
    ),
  ]

  return {
    feasible: blockers.length === 0,
    reason:
      blockers.length === 0
        ? 'OVH Public Cloud create/delete prerequisites are present; install-script delivery still requires the OpenStack user_data path.'
        : blockers.join('; '),
    credentialStatus: credential.status,
    projectCount: projects.length,
    projectId,
    region,
    flavor: selectedFlavor
      ? {
          id: selectedFlavor.id,
          name: selectedFlavor.name,
          ram: selectedFlavor.ram,
          vcpus: selectedFlavor.vcpus,
          disk: selectedFlavor.disk,
        }
      : null,
    image: selectedImage
      ? {
          id: selectedImage.id,
          name: selectedImage.name,
          status: selectedImage.status,
        }
      : null,
    sshKeyCount: sshKeys.length,
    selectedSshKeyId: selectedSshKey?.id ?? null,
    canImportProvisionKey:
      Boolean(options?.hasProvisionPublicKey) &&
      credentialAllows(credential.rules, {
        method: 'POST',
        path: `/cloud/project/${projectId}/sshkey`,
      }),
    missingWriteRules,
    installScriptPath: 'openstack-user-data-required',
  }
}

export async function verifyCredentials(credentials: OvhcloudCredentials) {
  const credential = await getCurrentCredential(credentials)
  const grantChecks = await Promise.all(
    [
      ['vps', () => listVps(credentials)],
      ['dedicated/server', () => listDedicatedServers(credentials)],
      ['cloud/project', () => listCloudProjects(credentials)],
    ].map(async ([label, probe]) => {
      try {
        await (probe as () => Promise<unknown>)()
        return { label, ok: true }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'failed'
        const status = message.match(/OVHcloud API error (\d+)/)?.[1] ?? 'error'
        return { label, ok: false, status }
      }
    }),
  )
  const readableFamilies = grantChecks
    .filter((check) => check.ok)
    .map((check) => check.label)

  if (readableFamilies.length === 0) {
    return {
      valid: false,
      error: `OVHcloud credentials sign correctly, but the consumer key is not granted for VPS, dedicated server, or Public Cloud project reads (${grantChecks
        .map((check) => `${check.label}=${check.ok ? 'ok' : check.status}`)
        .join(
          ', ',
        )}). Add at least GET /vps, GET /dedicated/server, or GET /cloud/project plus the matching write routes before enabling OVH provisioning.`,
      credentialStatus: credential.status,
    }
  }

  const account = await apiRequest<{
    nichandle?: string
    email?: string
    firstname?: string
    name?: string
  }>(credentials, '/me').catch(() => null)
  return {
    valid: true,
    message: `OVHcloud API credentials verified for ${readableFamilies.join(', ')}`,
    credentialStatus: credential.status,
    accountName:
      account?.nichandle ||
      [account?.firstname, account?.name].filter(Boolean).join(' ') ||
      undefined,
  }
}

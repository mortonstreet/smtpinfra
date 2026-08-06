import { randomUUID } from 'crypto'
import { config } from '@/config'
import logger from '@/lib/logger'

export interface ContaboCredentials {
  clientId: string
  clientSecret: string
  apiUser: string
  apiPassword: string
}

export interface ContaboIpConfig {
  v4?: { ip?: string; netmaskCidr?: number; gateway?: string }
  v6?: { ip?: string; netmaskCidr?: number; gateway?: string }
}

export interface ContaboInstance {
  instanceId: number
  name?: string
  displayName?: string
  region?: string
  productId?: string
  imageId?: string
  status: string
  ipConfig?: ContaboIpConfig
  createdDate?: string
  sshKeys?: number[]
}

export interface ContaboSecret {
  secretId: number
  name: string
  type: string
  value?: string
}

export interface ContaboCreateInstanceRequest {
  productId: string
  region: string
  imageId: string
  period: number
  displayName?: string
  sshKeys?: number[]
  userData?: string
  defaultUser?: 'root' | 'admin' | 'administrator'
  rootPassword?: number
}

export interface ContaboImage {
  imageId?: string
  name?: string
  osType?: string
  version?: string
  standardImage?: boolean
  [key: string]: unknown
}

interface ContaboEnvelope<T> {
  data?: T[]
}

interface ContaboTokenResponse {
  access_token: string
  expires_in?: number
  token_type?: string
}

export const CONTABO_PENDING_STATUSES = new Set([
  'provisioning',
  'installing',
  'manual_provisioning',
  'pending_payment',
  'verification_required',
  'unknown',
  'reset_password',
])

export const CONTABO_TERMINAL_FAILURE_STATUSES = new Set([
  'error',
  'product_not_available',
  'uninstalled',
])

export const CONTABO_MANUAL_PTR_MESSAGE =
  "Contabo's DNS API did not accept the reverse DNS update, so the PTR record must be set manually in the Contabo Customer Control Panel before sending."

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const tokenCache = new Map<string, { token: string; expiresAt: number }>()

const credentialCacheKey = (credentials: ContaboCredentials) =>
  `${credentials.clientId}:${credentials.apiUser}`

export function clearTokenCache(credentials?: ContaboCredentials) {
  if (credentials) {
    tokenCache.delete(credentialCacheKey(credentials))
    return
  }
  tokenCache.clear()
}

export async function getAccessToken(
  credentials: ContaboCredentials,
): Promise<string> {
  const cacheKey = credentialCacheKey(credentials)
  const cached = tokenCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now() + 30_000) {
    return cached.token
  }

  const body = new URLSearchParams({
    grant_type: 'password',
    client_id: credentials.clientId,
    client_secret: credentials.clientSecret,
    username: credentials.apiUser,
    password: credentials.apiPassword,
  })

  const response = await fetch(config.infrastructureProviders.contabo.authUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })

  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(
      `Contabo authentication failed (${response.status}): ${
        detail || response.statusText
      }`,
    )
  }

  const parsed = (await response.json()) as ContaboTokenResponse
  if (!parsed.access_token) {
    throw new Error('Contabo authentication returned no access token')
  }

  tokenCache.set(cacheKey, {
    token: parsed.access_token,
    expiresAt: Date.now() + (parsed.expires_in ?? 300) * 1000,
  })

  return parsed.access_token
}

async function apiRequest<T>(
  credentials: ContaboCredentials,
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = await getAccessToken(credentials)
  const hasBody = options.body !== undefined && options.body !== null

  const response = await fetch(
    `${config.infrastructureProviders.contabo.apiBaseUrl}${path}`,
    {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        'x-request-id': randomUUID(),
        ...(options.headers || {}),
      },
    },
  )

  if (!response.ok) {
    const raw = await response.text().catch(() => '')
    let message = raw
    try {
      const parsed = JSON.parse(raw) as {
        message?: string
        statusMessage?: string
      }
      message = parsed.message || parsed.statusMessage || raw
    } catch {
      // keep raw response
    }
    const error = new Error(
      `Contabo API error ${response.status}: ${message || response.statusText}`,
    ) as Error & { status?: number }
    error.status = response.status
    throw error
  }

  if (response.status === 204) {
    return undefined as T
  }

  return (await response.json()) as T
}

function unwrapFirst<T>(envelope: ContaboEnvelope<T>): T | null {
  return envelope?.data?.[0] ?? null
}

export async function verifyCredentials(
  credentials: ContaboCredentials,
): Promise<{ valid: boolean; message: string }> {
  try {
    await apiRequest<ContaboEnvelope<unknown>>(
      credentials,
      '/v1/compute/instances?size=1',
    )
    return { valid: true, message: 'Contabo API credentials are valid' }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('401') || message.includes('403')) {
      return { valid: false, message: 'Invalid Contabo API credentials' }
    }
    return { valid: false, message: `Contabo verification failed: ${message}` }
  }
}

export async function listImages(
  credentials: ContaboCredentials,
): Promise<ContaboImage[]> {
  const collected: ContaboImage[] = []

  for (const path of [
    '/v1/compute/images?size=100&standardImage=true',
    '/v1/compute/images?size=100',
  ]) {
    try {
      const response = await apiRequest<ContaboEnvelope<ContaboImage>>(
        credentials,
        path,
      )
      for (const image of response.data ?? []) {
        if (!collected.some((item) => item.imageId === image.imageId)) {
          collected.push(image)
        }
      }
    } catch (error) {
      logger.warn({ path, error }, 'Contabo image listing failed')
    }
  }

  return collected
}

const describeImage = (image: ContaboImage) =>
  `${image.name ?? ''} ${image.osType ?? ''} ${image.version ?? ''}`
    .toLowerCase()
    .trim()

export async function resolveImageId(
  credentials: ContaboCredentials,
  requested: string,
): Promise<{ imageId: string; name: string }> {
  const images = await listImages(credentials)
  if (images.length === 0) {
    throw new Error(
      'Could not list Contabo images to validate the requested image',
    )
  }

  const exactId = images.find((image) => image.imageId === requested)
  if (exactId?.imageId) {
    return { imageId: exactId.imageId, name: exactId.name ?? requested }
  }

  const wanted = requested.trim().toLowerCase()
  const exactName = images.find(
    (image) => (image.name ?? '').trim().toLowerCase() === wanted,
  )
  if (exactName?.imageId) {
    return { imageId: exactName.imageId, name: exactName.name ?? requested }
  }

  const needles = wanted.split(/[-\s_]+/).filter(Boolean)
  const fuzzy = images
    .filter((image) => {
      const haystack = describeImage(image)
      return needles.every((needle) => haystack.includes(needle))
    })
    .sort((a, b) => (a.name ?? '').length - (b.name ?? '').length)

  if (fuzzy[0]?.imageId) {
    logger.warn(
      {
        requested,
        chose: fuzzy[0].name,
        alternatives: fuzzy.map((image) => image.name),
      },
      'Contabo image matched by fuzzy name; confirm this is intended',
    )
    return { imageId: fuzzy[0].imageId, name: fuzzy[0].name ?? requested }
  }

  const available = images
    .map((image) => image.name)
    .filter(Boolean)
    .slice(0, 12)
    .join(', ')

  throw new Error(
    `Contabo image "${requested}" was not found. Available images include: ${available}`,
  )
}

export async function listSecrets(
  credentials: ContaboCredentials,
  type: 'ssh' | 'password' = 'ssh',
): Promise<ContaboSecret[]> {
  const response = await apiRequest<ContaboEnvelope<ContaboSecret>>(
    credentials,
    `/v1/secrets?type=${type}&size=100`,
  )
  return response.data ?? []
}

export async function getSecret(
  credentials: ContaboCredentials,
  secretId: number,
): Promise<ContaboSecret | null> {
  const response = await apiRequest<ContaboEnvelope<ContaboSecret>>(
    credentials,
    `/v1/secrets/${secretId}`,
  )
  return unwrapFirst(response)
}

export async function getSshKeyPublicKeys(
  credentials: ContaboCredentials,
  identifiers: Array<string | number>,
): Promise<{ secretIds: number[]; publicKeys: string[] }> {
  const requested = identifiers
    .map((identifier) => String(identifier).trim())
    .filter(Boolean)
  if (requested.length === 0) return { secretIds: [], publicKeys: [] }

  const secrets = await listSecrets(credentials, 'ssh')
  const byId = new Map(
    secrets.map((secret) => [String(secret.secretId), secret]),
  )
  const byName = new Map(secrets.map((secret) => [secret.name, secret]))

  const matched: ContaboSecret[] = []
  const missing: string[] = []

  for (const identifier of requested) {
    const secret = byId.get(identifier) ?? byName.get(identifier)
    if (secret) matched.push(secret)
    else missing.push(identifier)
  }

  if (missing.length > 0) {
    throw new Error(`Contabo SSH secret not found: ${missing.join(', ')}`)
  }

  const publicKeys: string[] = []
  for (const secret of matched) {
    const directValue = secret.value?.trim()
    if (directValue) {
      publicKeys.push(directValue)
      continue
    }

    const detail = await getSecret(credentials, secret.secretId)
    const detailValue = detail?.value?.trim()
    if (!detailValue) {
      throw new Error(
        `Contabo SSH secret ${secret.secretId} (${secret.name}) has no public key value`,
      )
    }
    publicKeys.push(detailValue)
  }

  return {
    secretIds: matched.map((secret) => secret.secretId),
    publicKeys,
  }
}

export function sanitizeInstanceDisplayName(value: string): string {
  return (
    value
      .replace(/[^A-Za-z0-9 -]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^[-\s]+|[-\s]+$/g, '')
      .slice(0, 255) || 'mail-server'
  )
}

export async function createInstance(
  credentials: ContaboCredentials,
  payload: ContaboCreateInstanceRequest,
): Promise<ContaboInstance> {
  const response = await apiRequest<ContaboEnvelope<ContaboInstance>>(
    credentials,
    '/v1/compute/instances',
    {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        ...(payload.displayName
          ? { displayName: sanitizeInstanceDisplayName(payload.displayName) }
          : {}),
      }),
    },
  )

  const instance = unwrapFirst(response)
  if (!instance?.instanceId) {
    throw new Error('Contabo did not return an instance ID')
  }
  return instance
}

export async function getInstance(
  credentials: ContaboCredentials,
  instanceId: number,
): Promise<ContaboInstance | null> {
  const response = await apiRequest<ContaboEnvelope<ContaboInstance>>(
    credentials,
    `/v1/compute/instances/${instanceId}`,
  )
  return unwrapFirst(response)
}

export async function reinstallInstance(
  credentials: ContaboCredentials,
  instanceId: number,
  payload: {
    imageId: string
    sshKeys?: number[]
    userData?: string
    defaultUser?: 'root' | 'admin' | 'administrator'
  },
): Promise<ContaboInstance | null> {
  const response = await apiRequest<ContaboEnvelope<ContaboInstance>>(
    credentials,
    `/v1/compute/instances/${instanceId}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
  )
  return unwrapFirst(response)
}

export async function cancelInstance(
  credentials: ContaboCredentials,
  instanceId: number,
): Promise<{ alreadyCancelled: boolean }> {
  try {
    await apiRequest<unknown>(
      credentials,
      `/v1/compute/instances/${instanceId}/cancel`,
      { method: 'POST' },
    )
    return { alreadyCancelled: false }
  } catch (error) {
    const status = (error as { status?: number }).status
    const message = error instanceof Error ? error.message : ''
    if (status === 422 && /already been cancel/i.test(message)) {
      logger.info(
        { instanceId },
        'Contabo instance was already cancelled; continuing teardown',
      )
      return { alreadyCancelled: true }
    }
    throw error
  }
}

export async function findInstanceByIpv4(
  credentials: ContaboCredentials,
  ipAddress: string,
): Promise<ContaboInstance | null> {
  let page = 1

  while (page <= 20) {
    const response = await apiRequest<ContaboEnvelope<ContaboInstance>>(
      credentials,
      `/v1/compute/instances?size=50&page=${page}`,
    )
    const instances = response.data ?? []
    const match = instances.find(
      (instance) => instance.ipConfig?.v4?.ip === ipAddress,
    )
    if (match) return match
    if (instances.length < 50) return null
    page += 1
  }

  return null
}

export async function setPtrRecord(
  credentials: ContaboCredentials,
  ipAddress: string,
  hostname: string,
): Promise<{
  success: boolean
  manualRequired?: boolean
  method?: 'PUT' | 'POST'
  error?: string
}> {
  const isIpv6 = ipAddress.includes(':')
  const updateAttempt = {
    method: 'PUT' as const,
    path: `/v1/dns/ptrs/${encodeURIComponent(ipAddress)}`,
    body: JSON.stringify({ ptr: hostname }),
  }
  const createAttempt = {
    method: 'POST' as const,
    path: '/v1/dns/ptrs',
    body: JSON.stringify({ ip: ipAddress, ptr: hostname, ttl: 86400 }),
  }
  const attempts = isIpv6 ? [updateAttempt, createAttempt] : [updateAttempt]

  const errors: string[] = []
  let apiUnavailable = false

  for (const attempt of attempts) {
    try {
      await apiRequest<unknown>(credentials, attempt.path, {
        method: attempt.method,
        body: attempt.body,
      })
      return { success: true, method: attempt.method }
    } catch (error) {
      const status = (error as { status?: number }).status
      if (status === 404 || (status !== undefined && status >= 500)) {
        apiUnavailable = true
      }
      errors.push(
        `${attempt.method} ${attempt.path}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      )
    }
  }

  if (apiUnavailable) {
    logger.warn(
      { ipAddress, hostname, errors },
      'Contabo DNS API unavailable for reverse DNS; PTR must be set manually',
    )
    return {
      success: false,
      manualRequired: true,
      error: CONTABO_MANUAL_PTR_MESSAGE,
    }
  }

  logger.warn(
    { ipAddress, hostname, errors },
    'Contabo PTR record could not be set',
  )
  return { success: false, error: errors.join('; ') }
}

export function getPrimaryIpv4(instance: ContaboInstance): string | null {
  return instance.ipConfig?.v4?.ip ?? null
}

export function getPrimaryIpv6(instance: ContaboInstance): string | null {
  return instance.ipConfig?.v6?.ip ?? null
}

export async function waitForInstanceRunning(
  credentials: ContaboCredentials,
  instanceId: number,
  options?: {
    timeoutMs?: number
    pollIntervalMs?: number
    onProgress?: (status: string) => void | Promise<void>
  },
): Promise<ContaboInstance> {
  const timeoutMs = options?.timeoutMs ?? 30 * 60_000
  const pollIntervalMs = options?.pollIntervalMs ?? 10_000
  const deadline = Date.now() + timeoutMs
  let lastStatus = ''

  for (;;) {
    const instance = await getInstance(credentials, instanceId)
    if (!instance) {
      throw new Error(`Contabo instance ${instanceId} was not found`)
    }

    if (instance.status !== lastStatus) {
      lastStatus = instance.status
      await options?.onProgress?.(instance.status)
    }

    if (instance.status === 'running') {
      return instance
    }

    if (CONTABO_TERMINAL_FAILURE_STATUSES.has(instance.status)) {
      throw new Error(
        `Contabo instance ${instanceId} entered terminal status "${instance.status}"`,
      )
    }

    if (Date.now() >= deadline) {
      throw new Error(
        `Timed out waiting for Contabo instance ${instanceId} to become running (last status: ${instance.status})`,
      )
    }

    await sleep(pollIntervalMs)
  }
}

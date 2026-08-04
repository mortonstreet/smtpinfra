import { randomUUID } from 'crypto'
import { config } from '@/config'
import logger from '@/lib/logger'

/**
 * Contabo differs from Hetzner in three ways that shape this client:
 *  - auth is an OAuth2 password grant, not a static bearer token, so tokens are
 *    fetched and cached rather than passed straight through;
 *  - every response is wrapped in a `{ data: [...] }` envelope;
 *  - creating an instance is a prepaid purchase, so there is no free rollback.
 */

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

interface ContaboEnvelope<T> {
  data?: T[]
  _links?: Record<string, string>
}

interface ContaboTokenResponse {
  access_token: string
  expires_in: number
  token_type: string
}

/**
 * Statuses that mean "not ready yet, keep waiting". `manual_provisioning`,
 * `pending_payment` and `verification_required` can persist for hours while
 * Contabo reviews an order, which is why provisioning runs in a worker rather
 * than inside the HTTP request.
 */
export const CONTABO_PENDING_STATUSES = new Set([
  'provisioning',
  'installing',
  'manual_provisioning',
  'pending_payment',
  'verification_required',
  'unknown',
  'reset_password',
])

/** Statuses that will never become `running` without human intervention. */
export const CONTABO_TERMINAL_FAILURE_STATUSES = new Set([
  'error',
  'product_not_available',
  'uninstalled',
])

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
  // Refresh a little early so a token cannot expire mid-request.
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
  const response = await fetch(
    `${config.infrastructureProviders.contabo.apiBaseUrl}${path}`,
    {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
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
      // keep raw body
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

export async function listProducts(credentials: ContaboCredentials) {
  const response = await apiRequest<ContaboEnvelope<Record<string, unknown>>>(
    credentials,
    '/v1/compute/products?size=100',
  )
  return response.data ?? []
}

export async function listImages(credentials: ContaboCredentials) {
  const response = await apiRequest<ContaboEnvelope<Record<string, unknown>>>(
    credentials,
    '/v1/compute/images?size=100',
  )
  return response.data ?? []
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

export async function createSecret(
  credentials: ContaboCredentials,
  name: string,
  value: string,
  type: 'ssh' | 'password' = 'ssh',
): Promise<ContaboSecret | null> {
  const response = await apiRequest<ContaboEnvelope<ContaboSecret>>(
    credentials,
    '/v1/secrets',
    {
      method: 'POST',
      body: JSON.stringify({ name, value, type }),
    },
  )
  return unwrapFirst(response)
}

/**
 * Resolves the requested secret identifiers (numeric IDs or names) to their
 * stored public keys, so the same keys can be baked into cloud-init. Mirrors
 * `hetzner.getSshKeyPublicKeys`.
 */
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
    if (secret) {
      matched.push(secret)
    } else {
      missing.push(identifier)
    }
  }

  if (missing.length > 0) {
    throw new Error(`Contabo SSH secret not found: ${missing.join(', ')}`)
  }

  const publicKeys = matched
    .map((secret) => secret.value?.trim())
    .filter((value): value is string => Boolean(value))

  return {
    secretIds: matched.map((secret) => secret.secretId),
    publicKeys,
  }
}

/**
 * Purchases a new instance. This is billed for `period` months and is NOT
 * refundable — callers must complete every preflight check before calling this.
 */
export async function createInstance(
  credentials: ContaboCredentials,
  payload: ContaboCreateInstanceRequest,
): Promise<ContaboInstance> {
  const response = await apiRequest<ContaboEnvelope<ContaboInstance>>(
    credentials,
    '/v1/compute/instances',
    {
      method: 'POST',
      body: JSON.stringify(payload),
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

/**
 * Reinstalls the OS on an instance already paid for. This is the correct retry
 * path after a failed provision — it costs nothing extra, unlike purchasing a
 * replacement instance.
 */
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

/**
 * Cancels an instance. Billing stops at the END of the paid term — this is not
 * an immediate delete and there is no refund.
 */
export async function cancelInstance(
  credentials: ContaboCredentials,
  instanceId: number,
): Promise<void> {
  await apiRequest<unknown>(
    credentials,
    `/v1/compute/instances/${instanceId}/cancel`,
    { method: 'POST' },
  )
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

/**
 * The exact PTR request body is not published in Contabo's public spec, so this
 * tries the documented edit path first and falls back to create. PTR failures
 * are reported to the caller rather than thrown, because by this point the
 * instance has already been paid for and losing it over a PTR retry would be
 * worse than surfacing a warning.
 */
export async function setPtrRecord(
  credentials: ContaboCredentials,
  ipAddress: string,
  hostname: string,
): Promise<{ success: boolean; method?: 'PUT' | 'POST'; error?: string }> {
  const body = JSON.stringify({ ptr: hostname })
  const path = `/v1/dns/ptr/${encodeURIComponent(ipAddress)}`

  try {
    await apiRequest<unknown>(credentials, path, { method: 'PUT', body })
    return { success: true, method: 'PUT' }
  } catch (putError) {
    const putMessage =
      putError instanceof Error ? putError.message : String(putError)
    try {
      await apiRequest<unknown>(credentials, path, { method: 'POST', body })
      return { success: true, method: 'POST' }
    } catch (postError) {
      const postMessage =
        postError instanceof Error ? postError.message : String(postError)
      logger.warn(
        { ipAddress, hostname, putMessage, postMessage },
        'Contabo PTR record could not be set',
      )
      return {
        success: false,
        error: `PUT failed (${putMessage}); POST failed (${postMessage})`,
      }
    }
  }
}

export function getPrimaryIpv4(instance: ContaboInstance): string | null {
  return instance.ipConfig?.v4?.ip ?? null
}

export function getPrimaryIpv6(instance: ContaboInstance): string | null {
  return instance.ipConfig?.v6?.ip ?? null
}

/**
 * Polls until the instance reports `running`. Tolerates the long-lived pending
 * states; `onProgress` lets the worker surface them in the provisioning job so
 * the UI can explain a slow order rather than looking hung.
 */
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

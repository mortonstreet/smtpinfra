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

  // Declare JSON only when something is actually being sent. Contabo rejects a
  // request that advertises a JSON body and then sends nothing:
  //
  //   400 Body cannot be empty when content-type is set to 'application/json'
  //
  // which is exactly the shape of the bodyless POST to /cancel. Setting the
  // header unconditionally made every cancel fail. The mock never caught it
  // because it matches on path and ignores headers, so this only surfaced
  // against the live API.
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

export interface ContaboImage {
  imageId?: string
  name?: string
  osType?: string
  version?: string
  standardImage?: boolean
  [key: string]: unknown
}

/**
 * Standard (Contabo-provided) images are a different listing from custom
 * images, so both are fetched and merged. Either call failing alone is
 * tolerated — the caller decides whether an empty catalogue is fatal.
 */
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

/**
 * Resolves an image to a concrete ID. Accepts either an explicit ID (validated
 * against the catalogue) or a name fragment such as "ubuntu-24.04". Throws with
 * the available options rather than letting a bad ID reach a paid purchase.
 */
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

  // An exact NAME match must win. Contabo ships variants that all contain the
  // base name — ubuntu-24.04, ubuntu-24.04-cpanel, ubuntu-24.04-plesk,
  // ubuntu-24.04-cuda — so a substring match cheerfully returns the cPanel
  // build, which will not run our mail stack. Verified against the live
  // catalogue: substring matching picked ubuntu-24.04-cpanel over ubuntu-24.04.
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
    // Prefer the plainest candidate (shortest name), so a bare distribution
    // image beats a bundled variant when no exact match exists.
    .sort((a, b) => (a.name ?? '').length - (b.name ?? '').length)

  if (fuzzy[0]?.imageId) {
    logger.warn(
      {
        requested,
        chose: fuzzy[0].name,
        alternatives: fuzzy.map((image) => image.name),
      },
      'Contabo image matched by fuzzy name; confirm this is the intended image',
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

/**
 * Fetches one secret. Required because the LIST endpoint omits `value` — only
 * the detail endpoint returns the public key, and cloud-init needs the key
 * itself, not just its ID. Verified against the live API.
 */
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

  // The list endpoint returns secrets without their `value`, so each match is
  // re-fetched individually to get the actual public key. Without this the key
  // list comes back empty and nothing can be baked into cloud-init.
  const publicKeys: string[] = []
  for (const secret of matched) {
    const value = secret.value?.trim()
    if (value) {
      publicKeys.push(value)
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

/**
 * Contabo restricts `displayName` to letters, numbers, spaces and hyphens, and
 * rejects anything else with 400 "Only numbers, letters, spaces and - allowed."
 *
 * The display name defaults to the server name, which defaults to the generated
 * hostname — and a hostname always contains dots. So every purchase failed
 * validation, and because the display name is purely cosmetic in Contabo's
 * panel, the whole flow was blocked by a label nothing depends on.
 *
 * Dots become hyphens rather than being stripped, so acme10.evilinfra.tech
 * stays readable as acme10-evilinfra-tech.
 */
export function sanitizeInstanceDisplayName(value: string): string {
  return (
    value
      .replace(/[^A-Za-z0-9 -]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^[-\s]+|[-\s]+$/g, '')
      .slice(0, 255) || 'mail-server'
  )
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
      // Sanitised here rather than at the call site so no caller can reintroduce
      // a name that fails validation after the preflight has passed.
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
 * an immediate delete and there is no refund. A cancelled instance keeps
 * running until its term expires and reports a `cancelDate`.
 *
 * Idempotent: cancelling something already cancelled returns 422 "Cannot cancel
 * instance as it has already been canceled", which is reported rather than
 * thrown. The desired state is already true, and treating it as an error made a
 * partially-failed deprovision impossible to retry — the teardown aborts at the
 * first step, so DNS records and the inventory row are stranded forever with no
 * way to finish through the app.
 */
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

/**
 * PTR failures are reported to the caller rather than thrown: by this point the
 * instance has already been paid for, and losing it over a PTR retry would be
 * worse than surfacing a warning.
 */
export const CONTABO_MANUAL_PTR_MESSAGE =
  "Contabo's DNS API did not accept the reverse DNS update, so the PTR record must be set manually in the Contabo Customer Control Panel before sending — mail is rejected without it."

/**
 * Sets reverse DNS. The correct routes are the PLURAL `/v1/dns/ptrs` forms used
 * by Contabo's own client; the singular `/v1/dns/ptr` on api.contabo.com still
 * 404s, as do `/v1/compute/instances/{id}/rdns`, `/v1/reverse-dns` and
 * `/v1/ips`.
 *
 * Contabo's DNS service returned 500 on every plural path for a period, which is
 * why the manual-PTR fallback below exists. It was restored on 2026-08-04 and
 * verified end to end against live instance 203485857: reads 200, IPv4 PUT 204,
 * IPv6 PUT 204, with the change confirmed by re-reading each record.
 *
 * A 404 or 5xx is still reported as `manualRequired` so the caller can surface a
 * clear instruction instead of a confusing error if the service regresses. Never
 * throws — by the time this runs the instance has already been paid for.
 */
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
  // Paths and payloads taken from Contabo's own generated client (contabo/cntb,
  // openapi/docs/DNSApi.md), which is authoritative — the web documentation at
  // api.contabo.com shows the singular "/v1/dns/ptr", and that 404s. The plural
  // form routes.
  //
  //   PUT  /v1/dns/ptrs/{ipAddress}   body { ptr }
  //   POST /v1/dns/ptrs               body { ptr, ip, ttl }
  //
  // The IPv4/IPv6 split, as verified against a live instance:
  //   IPv4 — a PTR always exists already (Contabo pre-populates
  //          vmiXXXXXXX.contaboserver.net), so it can only be EDITED. POST is
  //          rejected with 400 "Please enter a valid IP v6 address".
  //   IPv6 — Contabo's spec says there is no default record, but in practice one
  //          IS pre-populated: POST returns 409 "Entry PTR Record is not unique
  //          by ip" and PUT returns 204. So edit first here too, and keep create
  //          as the fallback for an IP that genuinely has no record yet.
  //
  // Minimum TTL is 14400 per Contabo's panel docs; 86400 keeps clear of it.
  // A successful edit returns 204 No Content, so there is no body to parse.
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

  // IPv6: edit first, falling back to create for an IP with no existing record.
  // Ordered this way because the pre-populated record is the common case, and
  // create-first spent a guaranteed 409 on every launch before succeeding.
  // IPv4: edit only — creating is rejected by the API.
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
      // 404 = route absent, 5xx = route present but failing. Both mean we
      // cannot set PTR programmatically right now.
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

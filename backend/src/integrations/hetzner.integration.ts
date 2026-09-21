import logger from '@/lib/logger'
import { defaultHttpClient, type HttpClient } from '@/lib/http'

const HETZNER_CLOUD_BASE = 'https://api.hetzner.cloud/v1'

type HetznerIp = {
  ip: string
  blocked?: boolean
  dns_ptr?: string
}

export interface HetznerServer {
  id: number
  name: string
  status: string
  public_net?: {
    ipv4?: HetznerIp
    ipv6?: HetznerIp
    /** Firewalls currently attached, as the provider reports them. */
    firewalls?: { id: number; status?: string }[]
  }
  created?: string
}

export interface HetznerAction {
  id: number
  command: string
  status: string
  progress: number
  error?: {
    code: string
    message: string
  } | null
}

export interface HetznerCreateServerRequest {
  name: string
  server_type: string
  image: string
  location?: string
  ssh_keys?: Array<string | number>
  start_after_create?: boolean
  public_net?: {
    enable_ipv4?: boolean
    enable_ipv6?: boolean
  }
  user_data?: string
  labels?: Record<string, string>
}

export interface HetznerCreateServerResponse {
  server: HetznerServer
  action?: HetznerAction
  next_actions?: HetznerAction[]
  root_password?: string
}

export interface HetznerFirewallRule {
  direction: 'in' | 'out'
  protocol: 'tcp' | 'udp' | 'icmp'
  port?: string
  source_ips?: string[]
  destination_ips?: string[]
}

interface HetznerListServersResponse {
  servers: HetznerServer[]
  meta?: {
    pagination?: {
      page?: number
      per_page?: number
      previous_page?: number | null
      next_page?: number | null
      last_page?: number
      total_entries?: number
    }
  }
}

interface HetznerServerResponse {
  server?: HetznerServer
}

interface HetznerActionResponse {
  action?: HetznerAction
}

interface HetznerSshKey {
  id: number
  name: string
  public_key: string
}

interface HetznerListSshKeysResponse {
  ssh_keys: HetznerSshKey[]
  meta?: {
    pagination?: {
      page?: number
      per_page?: number
      previous_page?: number | null
      next_page?: number | null
      last_page?: number
      total_entries?: number
    }
  }
}

interface HetznerApiErrorResponse {
  error?: {
    code?: string
    message?: string
    details?: unknown
  }
}

interface HetznerFirewall {
  id?: number
  name?: string
  rules?: HetznerFirewallRule[]
}

export const MAIL_SERVER_FIREWALL_RULES: HetznerFirewallRule[] = [
  {
    direction: 'in',
    protocol: 'tcp',
    port: '22',
    source_ips: ['0.0.0.0/0', '::/0'],
  },
  {
    direction: 'in',
    protocol: 'tcp',
    port: '25',
    source_ips: ['0.0.0.0/0', '::/0'],
  },
  {
    direction: 'in',
    protocol: 'tcp',
    port: '53',
    source_ips: ['0.0.0.0/0', '::/0'],
  },
  {
    direction: 'in',
    protocol: 'udp',
    port: '53',
    source_ips: ['0.0.0.0/0', '::/0'],
  },
  {
    direction: 'in',
    protocol: 'tcp',
    port: '80',
    source_ips: ['0.0.0.0/0', '::/0'],
  },
  {
    direction: 'in',
    protocol: 'tcp',
    port: '443',
    source_ips: ['0.0.0.0/0', '::/0'],
  },
  {
    direction: 'in',
    protocol: 'tcp',
    port: '465',
    source_ips: ['0.0.0.0/0', '::/0'],
  },
  {
    direction: 'in',
    protocol: 'tcp',
    port: '587',
    source_ips: ['0.0.0.0/0', '::/0'],
  },
  {
    direction: 'in',
    protocol: 'tcp',
    port: '993',
    source_ips: ['0.0.0.0/0', '::/0'],
  },
]

/**
 * Inbound rules for a mail server that does not serve DNS.
 *
 * The full mail ruleset opens 53 because the old topology put the estate's
 * nameservers on the mail box. A server provisioned with
 * `provisionNameservers: false` is authoritative for nothing, so 53 is pure
 * attack surface: PowerDNS is still installed and running from the cloud-init
 * package list, unconfigured, answering REFUSED to the entire internet.
 */
export const MAIL_ONLY_FIREWALL_RULES: HetznerFirewallRule[] =
  MAIL_SERVER_FIREWALL_RULES.filter((rule) => rule.port !== '53')

function normalizeIps(value: string[] | undefined) {
  return [...(value ?? [])].sort()
}

function sameIps(left: string[] | undefined, right: string[] | undefined) {
  const normalizedLeft = normalizeIps(left)
  const normalizedRight = normalizeIps(right)

  return (
    normalizedLeft.length === normalizedRight.length &&
    normalizedLeft.every((ip, index) => ip === normalizedRight[index])
  )
}

function hasFirewallRule(
  rules: HetznerFirewallRule[],
  expected: HetznerFirewallRule,
) {
  return rules.some(
    (rule) =>
      rule.direction === expected.direction &&
      rule.protocol === expected.protocol &&
      (rule.port ?? '') === (expected.port ?? '') &&
      sameIps(rule.source_ips, expected.source_ips) &&
      sameIps(rule.destination_ips, expected.destination_ips),
  )
}

function describeFirewallRule(rule: HetznerFirewallRule) {
  const sources = rule.source_ips?.join(',') || '*'
  const destinations = rule.destination_ips?.join(',') || '*'
  const port = rule.port ? `:${rule.port}` : ''

  return `${rule.direction} ${rule.protocol}${port} from ${sources} to ${destinations}`
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export function isPlacementError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)

  return (
    message.toLowerCase().includes('error during placement') ||
    message.toLowerCase().includes('no matching location') ||
    message.toLowerCase().includes('resource unavailable')
  )
}

export function getMissingMailFirewallRules(rules: HetznerFirewallRule[]) {
  return MAIL_SERVER_FIREWALL_RULES.filter(
    (expected) => !hasFirewallRule(rules, expected),
  ).map(describeFirewallRule)
}

function mergeMailFirewallRules(existingRules: HetznerFirewallRule[]) {
  const merged = [...existingRules]

  for (const requiredRule of MAIL_SERVER_FIREWALL_RULES) {
    if (!hasFirewallRule(merged, requiredRule)) {
      merged.push(requiredRule)
    }
  }

  return merged
}

async function apiRequest<T>(
  apiKey: string,
  path: string,
  options: RequestInit = {},
  http: HttpClient = defaultHttpClient,
): Promise<T> {
  const response = await http(`${HETZNER_CLOUD_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  })

  if (!response.ok) {
    const body = await response.text().catch(() => '')
    let message = body

    try {
      const parsed = JSON.parse(body) as HetznerApiErrorResponse
      message = parsed.error?.message || body
    } catch {
      // Keep raw body.
    }

    throw new Error(`Hetzner API error ${response.status}: ${message}`)
  }

  if (response.status === 204) {
    return undefined as T
  }

  return response.json() as Promise<T>
}

export async function verifyApiKey(
  apiKey: string,
  http: HttpClient = defaultHttpClient,
): Promise<{ valid: boolean; message: string }> {
  try {
    await apiRequest<unknown>(apiKey, '/server_types?per_page=1', {}, http)
    return { valid: true, message: 'Hetzner API key is valid' }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('401') || message.includes('403')) {
      return { valid: false, message: 'Invalid Hetzner API key' }
    }
    return { valid: false, message: `Hetzner verification failed: ${message}` }
  }
}

export async function createServer(
  apiKey: string,
  payload: HetznerCreateServerRequest,
  http: HttpClient = defaultHttpClient,
): Promise<HetznerCreateServerResponse> {
  return apiRequest<HetznerCreateServerResponse>(
    apiKey,
    '/servers',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    http,
  )
}

export async function getSshKeyPublicKeys(
  apiKey: string,
  identifiers: Array<string | number>,
): Promise<string[]> {
  const requested = identifiers
    .map((identifier) => String(identifier).trim())
    .filter(Boolean)
  if (requested.length === 0) return []

  const requestedSet = new Set(requested)
  const matches = new Map<string, string>()
  let page = 1

  while (page <= 20 && matches.size < requestedSet.size) {
    const response = await apiRequest<HetznerListSshKeysResponse>(
      apiKey,
      `/ssh_keys?per_page=50&page=${page}`,
    )

    for (const sshKey of response.ssh_keys) {
      const id = String(sshKey.id)
      if (requestedSet.has(id) && !matches.has(id)) {
        matches.set(id, sshKey.public_key)
      }
      if (requestedSet.has(sshKey.name) && !matches.has(sshKey.name)) {
        matches.set(sshKey.name, sshKey.public_key)
      }
    }

    const nextPage = response.meta?.pagination?.next_page
    if (!nextPage) break
    page = nextPage
  }

  const missing = requested.filter((identifier) => !matches.has(identifier))
  if (missing.length > 0) {
    throw new Error(`Hetzner SSH key not found: ${missing.join(', ')}`)
  }

  return requested
    .map((identifier) => matches.get(identifier))
    .filter((publicKey): publicKey is string => Boolean(publicKey))
}

export async function changeDnsPtr(
  apiKey: string,
  serverId: number,
  ip: string,
  dnsPtr: string,
): Promise<HetznerAction | null> {
  const response = await apiRequest<{ action?: HetznerAction }>(
    apiKey,
    `/servers/${serverId}/actions/change_dns_ptr`,
    {
      method: 'POST',
      body: JSON.stringify({
        ip,
        dns_ptr: dnsPtr,
      }),
    },
  )
  return response.action ?? null
}

export async function getServer(
  apiKey: string,
  serverId: number,
  http: HttpClient = defaultHttpClient,
): Promise<HetznerServer | null> {
  const response = await apiRequest<HetznerServerResponse>(
    apiKey,
    `/servers/${serverId}`,
    {},
    http,
  )

  return response.server ?? null
}

export async function deleteServer(
  apiKey: string,
  serverId: number,
  http: HttpClient = defaultHttpClient,
): Promise<void> {
  await apiRequest<unknown>(
    apiKey,
    `/servers/${serverId}`,
    {
      method: 'DELETE',
    },
    http,
  )
}

export async function getAction(
  apiKey: string,
  actionId: number,
): Promise<HetznerAction | null> {
  const response = await apiRequest<HetznerActionResponse>(
    apiKey,
    `/actions/${actionId}`,
  )

  return response.action ?? null
}

export async function waitForActions(
  apiKey: string,
  actionIds: number[],
  options?: {
    timeoutMs?: number
    pollIntervalMs?: number
  },
): Promise<HetznerAction[]> {
  const pending = [...new Set(actionIds)].filter((id) => Number.isFinite(id))
  if (pending.length === 0) return []

  const timeoutMs = options?.timeoutMs ?? 180_000
  const pollIntervalMs = options?.pollIntervalMs ?? 3_000
  const deadline = Date.now() + timeoutMs
  const completed = new Map<number, HetznerAction>()

  while (pending.length > 0) {
    for (let index = pending.length - 1; index >= 0; index -= 1) {
      const actionId = pending[index]
      const action = await getAction(apiKey, actionId)
      if (!action) {
        throw new Error(`Hetzner action ${actionId} was not found`)
      }

      if (action.status === 'error') {
        throw new Error(
          `Hetzner action ${actionId} failed: ${
            action.error?.message || 'unknown error'
          }`,
        )
      }

      if (action.status === 'success') {
        completed.set(actionId, action)
        pending.splice(index, 1)
      }
    }

    if (pending.length === 0) break

    if (Date.now() >= deadline) {
      throw new Error(
        `Timed out waiting for Hetzner action(s): ${pending.join(', ')}`,
      )
    }

    await sleep(pollIntervalMs)
  }

  return actionIds
    .map((actionId) => completed.get(actionId))
    .filter((action): action is HetznerAction => Boolean(action))
}

export function getPrimaryIpv4(server: HetznerServer): string | null {
  return server.public_net?.ipv4?.ip ?? null
}

export function getPrimaryIpv6Network(server: HetznerServer): string | null {
  return server.public_net?.ipv6?.ip ?? null
}

const firstUsableIpv6Address = (value?: string | null): string | null => {
  const trimmed = value?.trim()
  if (!trimmed) return null

  const [address, cidr] = trimmed.split('/')
  if (!address) return null
  if (!cidr) return address

  if (address.endsWith('::')) {
    return `${address}1`
  }

  const prefixLength = Number(cidr)
  const groups = address.split(':')
  const isExpandedNetwork =
    Number.isFinite(prefixLength) &&
    prefixLength <= 64 &&
    groups.length === 8 &&
    groups.slice(4).every((group) => /^0+$/.test(group || '0'))

  if (isExpandedNetwork) {
    return `${groups.slice(0, 4).join(':')}::1`
  }

  return address
}

export function getPrimaryIpv6(server: HetznerServer): string | null {
  return firstUsableIpv6Address(server.public_net?.ipv6?.ip)
}

export async function findServerByIpv4(
  apiKey: string,
  ipAddress: string,
): Promise<HetznerServer | null> {
  let page = 1

  while (page <= 20) {
    const response = await apiRequest<HetznerListServersResponse>(
      apiKey,
      `/servers?per_page=50&page=${page}`,
    )
    const match = response.servers.find(
      (server) => getPrimaryIpv4(server) === ipAddress,
    )
    if (match) return match

    const nextPage = response.meta?.pagination?.next_page
    if (!nextPage) return null
    page = nextPage
  }

  return null
}

/**
 * Create a firewall with exactly the rules given and attach it to servers.
 *
 * Unlike `createMailFirewall` this opens nothing by default. A DNS host built
 * through the mail helper would briefly carry the mail ruleset — 25, 587, 993
 * open on a machine that does not send — and depend on a follow-up call to
 * narrow it. Passing the final rules up front removes that window.
 */
export async function createFirewall(
  apiKey: string,
  options: {
    name: string
    rules: HetznerFirewallRule[]
    serverIds: number[]
    purpose: string
  },
): Promise<{ id?: number; rules: HetznerFirewallRule[] }> {
  const response = await apiRequest<{
    firewall?: { id?: number; rules?: HetznerFirewallRule[] }
  }>(apiKey, '/firewalls', {
    method: 'POST',
    body: JSON.stringify({
      name: options.name,
      labels: { managed_by: 'smtpinfra', purpose: options.purpose },
      rules: options.rules,
      apply_to: options.serverIds.map((id) => ({
        type: 'server',
        server: { id },
      })),
    }),
  })

  return {
    id: response.firewall?.id,
    rules: response.firewall?.rules ?? options.rules,
  }
}

/**
 * Find a firewall by exact name.
 *
 * Hetzner enforces uniqueness on firewall names, so a leftover from a failed
 * run is not an inert artifact — it is a permanent block on every retry that
 * derives the same name.
 */
export async function findFirewallByName(
  apiKey: string,
  name: string,
): Promise<HetznerFirewall | null> {
  const response = await apiRequest<{ firewalls?: HetznerFirewall[] }>(
    apiKey,
    `/firewalls?name=${encodeURIComponent(name)}`,
  )

  return response.firewalls?.find((firewall) => firewall.name === name) ?? null
}

export async function createMailFirewall(
  apiKey: string,
  name: string,
  serverId: number,
): Promise<{
  id?: number
  rules: HetznerFirewallRule[]
  warning?: string
  missingRules?: string[]
}> {
  try {
    const response = await apiRequest<{
      firewall?: { id?: number; rules?: HetznerFirewallRule[] }
    }>(apiKey, '/firewalls', {
      method: 'POST',
      body: JSON.stringify({
        name,
        labels: {
          managed_by: 'smtpinfra',
          purpose: 'mail-server',
        },
        rules: MAIL_SERVER_FIREWALL_RULES,
        apply_to: [
          {
            type: 'server',
            server: {
              id: serverId,
            },
          },
        ],
      }),
    })
    const returnedRules = response.firewall?.rules
    const missingRules = returnedRules
      ? getMissingMailFirewallRules(returnedRules)
      : []

    return {
      id: response.firewall?.id,
      rules: returnedRules ?? MAIL_SERVER_FIREWALL_RULES,
      ...(missingRules.length > 0 ? { missingRules } : {}),
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Hetzner firewall setup failed'

    // Firewall names are unique per project, and this name is derived from the
    // server name, which a rotation generates deterministically (mail-1,
    // mail-2...). A provisioning failure rolls the *server* back but leaves
    // its firewall, so the next attempt asks for a name that already exists
    // and gets 409 — and every attempt after that does too. Left unhandled,
    // one failed run blocks the plan permanently.
    //
    // Adopting the existing firewall is safe because the rules are then set
    // explicitly rather than assumed: whatever it was left holding, it ends up
    // holding the mail ruleset and attached to this server.
    if (
      message.includes('uniqueness_error') ||
      message.includes('already used')
    ) {
      try {
        const existing = await findFirewallByName(apiKey, name)
        if (existing?.id) {
          await setMailFirewallRules(apiKey, existing.id)
          await applyFirewallToServer(apiKey, existing.id, serverId)

          logger.info(
            { serverId, firewallId: existing.id, name },
            'Adopted an existing Hetzner firewall left by an earlier run',
          )

          return { id: existing.id, rules: MAIL_SERVER_FIREWALL_RULES }
        }
      } catch (adoptError) {
        logger.warn(
          { err: adoptError, serverId, name },
          'Could not adopt the existing Hetzner firewall',
        )
      }
    }

    // `err`, not `error`: pino serializes the former and renders the latter as
    // an empty object, which is how this failure stayed invisible.
    logger.warn({ err: error, serverId, name }, 'Hetzner firewall setup failed')
    return {
      rules: MAIL_SERVER_FIREWALL_RULES,
      warning: message,
    }
  }
}

export async function getFirewall(
  apiKey: string,
  firewallId: number,
): Promise<HetznerFirewall | null> {
  const response = await apiRequest<{ firewall?: HetznerFirewall }>(
    apiKey,
    `/firewalls/${firewallId}`,
  )

  return response.firewall ?? null
}

export async function setMailFirewallRules(
  apiKey: string,
  firewallId: number,
  rules: HetznerFirewallRule[] = MAIL_SERVER_FIREWALL_RULES,
): Promise<HetznerAction[]> {
  const response = await apiRequest<{ actions?: HetznerAction[] }>(
    apiKey,
    `/firewalls/${firewallId}/actions/set_rules`,
    {
      method: 'POST',
      body: JSON.stringify({ rules }),
    },
  )

  return response.actions ?? []
}

export async function applyFirewallToServer(
  apiKey: string,
  firewallId: number,
  serverId: number,
): Promise<HetznerAction[]> {
  try {
    const response = await apiRequest<{ actions?: HetznerAction[] }>(
      apiKey,
      `/firewalls/${firewallId}/actions/apply_to_resources`,
      {
        method: 'POST',
        body: JSON.stringify({
          apply_to: [
            {
              type: 'server',
              server: {
                id: serverId,
              },
            },
          ],
        }),
      },
    )

    return response.actions ?? []
  } catch (error) {
    const message = error instanceof Error ? error.message : ''

    // "already applied to resource" is the state we were asking for.
    //
    // This call is idempotent in intent and was not in behaviour: re-running a
    // bootstrap over a server that already had its firewall raised a 422, which
    // the adopt path caught and reported as "could not adopt", which surfaced
    // as a failed `mail_firewall` step — and then a failed bootstrap — on
    // twelve servers that were in fact configured correctly.
    if (
      message.includes('already been applied') ||
      message.includes('resource_already_applied')
    ) {
      return []
    }

    throw error
  }
}

export async function ensureMailFirewall(
  apiKey: string,
  name: string,
  serverId: number,
  firewallId?: number,
): Promise<{
  id?: number
  rules: HetznerFirewallRule[]
  actions?: HetznerAction[]
  warning?: string
  missingRules?: string[]
}> {
  if (!firewallId) {
    return createMailFirewall(apiKey, name, serverId)
  }

  try {
    const existingFirewall = await getFirewall(apiKey, firewallId)
    const existingRules = existingFirewall?.rules ?? []
    const missingRules = getMissingMailFirewallRules(existingRules)
    const mergedRules =
      missingRules.length > 0
        ? mergeMailFirewallRules(existingRules)
        : existingRules
    const setRulesActions =
      missingRules.length > 0
        ? await setMailFirewallRules(apiKey, firewallId, mergedRules)
        : []
    const applyActions = await applyFirewallToServer(
      apiKey,
      firewallId,
      serverId,
    )

    return {
      id: firewallId,
      rules: mergedRules,
      actions: [...setRulesActions, ...applyActions],
    }
  } catch (error) {
    logger.warn({ error, serverId, firewallId }, 'Hetzner firewall sync failed')
    return {
      id: firewallId,
      rules: MAIL_SERVER_FIREWALL_RULES,
      warning:
        error instanceof Error ? error.message : 'Hetzner firewall sync failed',
    }
  }
}

// ============================================
// Injectable client
// ============================================

/**
 * The provisioning calls a spin-up needs, with key and transport bound once.
 *
 * Same shape and same reason as `createSmartleadClient`: the free functions are
 * untouched for existing callers, and a service that takes this object as a
 * parameter can be run against a fake without a network, without a Hetzner
 * account, and without creating a server that costs money to forget about.
 */
export interface HetznerClient {
  verifyApiKey(): Promise<{ valid: boolean; message: string }>
  createServer(
    payload: HetznerCreateServerRequest,
  ): Promise<HetznerCreateServerResponse>
  getServer(serverId: number): Promise<HetznerServer | null>
  deleteServer(serverId: number): Promise<void>
}

export function createHetznerClient(
  apiKey: string,
  http: HttpClient = defaultHttpClient,
): HetznerClient {
  return {
    verifyApiKey: () => verifyApiKey(apiKey, http),
    createServer: (payload) => createServer(apiKey, payload, http),
    getServer: (serverId) => getServer(apiKey, serverId, http),
    deleteServer: (serverId) => deleteServer(apiKey, serverId, http),
  }
}

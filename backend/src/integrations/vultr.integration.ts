import logger from '@/lib/logger'

const VULTR_API_BASE = 'https://api.vultr.com/v2'

type VultrApiErrorResponse = {
  error?: string
}

const VULTR_UNAUTHORIZED_IP_PATTERN = /Unauthorized IP address:\s*([^\s,]+)/i
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const VULTR_READ_RETRY_DELAYS_MS = [500, 1500, 3000]
const VULTR_FIREWALL_RULE_RETRY_DELAYS_MS = [500, 1500, 3000]

export interface VultrInstance {
  id: string
  os?: string
  ram?: number
  disk?: number
  main_ip?: string
  vcpu_count?: number
  region?: string
  status?: string
  power_status?: string
  server_status?: string
  v6_main_ip?: string
  v6_network?: string
  v6_network_size?: number
  hostname?: string
  label?: string
  plan?: string
  firewall_group_id?: string
  tags?: string[]
}

export interface VultrCreateInstanceRequest {
  region: string
  plan: string
  os_id: number
  label: string
  hostname: string
  enable_ipv6: true
  user_data: string
  activation_email?: false
  sshkey_id?: string[]
  firewall_group_id?: string
  tags?: string[]
}

interface VultrInstanceResponse {
  instance?: VultrInstance
}

interface VultrListInstancesResponse {
  instances?: VultrInstance[]
  meta?: {
    links?: {
      next?: string
      prev?: string
    }
  }
}

interface VultrSshKey {
  id: string
  name?: string
  ssh_key?: string
}

interface VultrPlan {
  id: string
  locations?: string[]
}

interface VultrOperatingSystem {
  id: number
  name?: string
  arch?: string
  family?: string
}

export interface VultrFirewallRule {
  ip_type: 'v4' | 'v6'
  protocol: 'tcp' | 'udp' | 'icmp' | 'gre' | 'esp' | 'ah'
  subnet: string
  subnet_size: number
  port?: string
  notes?: string
}

interface VultrFirewallGroup {
  id: string
  description?: string
  date_created?: string
  date_modified?: string
  instance_count?: number
  rule_count?: number
}

interface VultrIpv6Address {
  ip?: string
  network?: string
  network_size?: number
  type?: string
}

export const VULTR_MAIL_SERVER_ENDPOINTS = {
  verifyAccount: 'GET /account',
  listRegions: 'GET /regions',
  listPlans: 'GET /plans',
  listOperatingSystems: 'GET /os',
  listSshKeys: 'GET /ssh-keys',
  createStartupScript: 'POST /startup-scripts',
  deleteStartupScript: 'DELETE /startup-scripts/{startup-id}',
  createInstance: 'POST /instances',
  getInstance: 'GET /instances/{instance-id}',
  deleteInstance: 'DELETE /instances/{instance-id}',
  listInstanceIpv6: 'GET /instances/{instance-id}/ipv6',
  setIpv4ReverseDns: 'POST /instances/{instance-id}/ipv4/reverse',
  setIpv6ReverseDns: 'POST /instances/{instance-id}/ipv6/reverse',
  createFirewallGroup: 'POST /firewalls',
  createFirewallRule: 'POST /firewalls/{firewall-group-id}/rules',
  deleteFirewallGroup: 'DELETE /firewalls/{firewall-group-id}',
} as const

export const MAIL_SERVER_FIREWALL_RULES: VultrFirewallRule[] = [
  {
    ip_type: 'v4',
    protocol: 'tcp',
    port: '22',
    subnet: '0.0.0.0',
    subnet_size: 0,
    notes: 'SSH',
  },
  {
    ip_type: 'v6',
    protocol: 'tcp',
    port: '22',
    subnet: '::',
    subnet_size: 0,
    notes: 'SSH',
  },
  {
    ip_type: 'v4',
    protocol: 'tcp',
    port: '25',
    subnet: '0.0.0.0',
    subnet_size: 0,
    notes: 'SMTP',
  },
  {
    ip_type: 'v6',
    protocol: 'tcp',
    port: '25',
    subnet: '::',
    subnet_size: 0,
    notes: 'SMTP',
  },
  {
    ip_type: 'v4',
    protocol: 'tcp',
    port: '53',
    subnet: '0.0.0.0',
    subnet_size: 0,
    notes: 'DNS TCP',
  },
  {
    ip_type: 'v6',
    protocol: 'tcp',
    port: '53',
    subnet: '::',
    subnet_size: 0,
    notes: 'DNS TCP',
  },
  {
    ip_type: 'v4',
    protocol: 'udp',
    port: '53',
    subnet: '0.0.0.0',
    subnet_size: 0,
    notes: 'DNS UDP',
  },
  {
    ip_type: 'v6',
    protocol: 'udp',
    port: '53',
    subnet: '::',
    subnet_size: 0,
    notes: 'DNS UDP',
  },
  {
    ip_type: 'v4',
    protocol: 'tcp',
    port: '80',
    subnet: '0.0.0.0',
    subnet_size: 0,
    notes: 'HTTP',
  },
  {
    ip_type: 'v6',
    protocol: 'tcp',
    port: '80',
    subnet: '::',
    subnet_size: 0,
    notes: 'HTTP',
  },
  {
    ip_type: 'v4',
    protocol: 'tcp',
    port: '443',
    subnet: '0.0.0.0',
    subnet_size: 0,
    notes: 'HTTPS',
  },
  {
    ip_type: 'v6',
    protocol: 'tcp',
    port: '443',
    subnet: '::',
    subnet_size: 0,
    notes: 'HTTPS',
  },
  {
    ip_type: 'v4',
    protocol: 'tcp',
    port: '465',
    subnet: '0.0.0.0',
    subnet_size: 0,
    notes: 'SMTPS',
  },
  {
    ip_type: 'v6',
    protocol: 'tcp',
    port: '465',
    subnet: '::',
    subnet_size: 0,
    notes: 'SMTPS',
  },
  {
    ip_type: 'v4',
    protocol: 'tcp',
    port: '587',
    subnet: '0.0.0.0',
    subnet_size: 0,
    notes: 'Submission',
  },
  {
    ip_type: 'v6',
    protocol: 'tcp',
    port: '587',
    subnet: '::',
    subnet_size: 0,
    notes: 'Submission',
  },
  {
    ip_type: 'v4',
    protocol: 'tcp',
    port: '993',
    subnet: '0.0.0.0',
    subnet_size: 0,
    notes: 'IMAPS',
  },
  {
    ip_type: 'v6',
    protocol: 'tcp',
    port: '993',
    subnet: '::',
    subnet_size: 0,
    notes: 'IMAPS',
  },
]

async function apiRequest<T>(
  apiKey: string,
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${VULTR_API_BASE}${path}`, {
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
      const parsed = JSON.parse(body) as VultrApiErrorResponse
      message = parsed.error || body
    } catch {
      // Keep raw body.
    }

    throw new Error(`Vultr API error ${response.status} ${path}: ${message}`)
  }

  if (response.status === 204) {
    return undefined as T
  }

  return (await response.json()) as T
}

function isRetryableVultrApiError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return (
    message.includes(' 429 ') ||
    message.includes(' 500 ') ||
    message.includes(' 502 ') ||
    message.includes(' 503 ') ||
    message.includes(' 504 ')
  )
}

function getUnauthorizedIpAddress(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return message.match(VULTR_UNAUTHORIZED_IP_PATTERN)?.[1] ?? null
}

function isVultrAuthError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return message.includes(' 401 ') || message.includes(' 403 ')
}

function formatVultrAuthError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  const unauthorizedIp = getUnauthorizedIpAddress(error)

  if (unauthorizedIp) {
    return `Vultr API token is IP-restricted. Add ${unauthorizedIp} to the token allowed IP list in Vultr, or remove the token IP restriction, then retry.`
  }

  if (isVultrAuthError(error)) {
    return `Vultr API token is unauthorized for provisioning. Confirm the token is active and has access to instances, firewalls, SSH keys, and reverse DNS.`
  }

  return `Vultr provisioning access check failed: ${message}`
}

async function apiReadWithRetry<T>(
  apiKey: string,
  path: string,
  options: RequestInit = {},
): Promise<T> {
  let lastError: unknown

  for (
    let attempt = 0;
    attempt <= VULTR_READ_RETRY_DELAYS_MS.length;
    attempt += 1
  ) {
    try {
      return await apiRequest<T>(apiKey, path, options)
    } catch (error) {
      lastError = error
      if (!isRetryableVultrApiError(error)) break

      const delay = VULTR_READ_RETRY_DELAYS_MS[attempt]
      if (!delay) break
      await sleep(delay)
    }
  }

  throw lastError
}

export async function verifyApiKey(apiKey: string) {
  try {
    const apiKeys = await apiReadWithRetry<{ api_keys?: unknown[] }>(
      apiKey,
      '/apikeys',
    )

    return {
      valid: true,
      message: 'Vultr API token verified',
      sampledApiKeyCount: apiKeys.api_keys?.length ?? 0,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const unauthorizedIp = getUnauthorizedIpAddress(error)
    if (unauthorizedIp) {
      return {
        valid: false,
        error: `Vultr API token is IP-restricted. Add ${unauthorizedIp} to the token allowed IP list in Vultr, or remove the token IP restriction.`,
      }
    }
    if (message.includes('401') || message.includes('403')) {
      return { valid: false, error: 'Invalid or unauthorized Vultr API token' }
    }
    return { valid: false, error: `Vultr verification failed: ${message}` }
  }
}

export async function assertProvisioningAccess(apiKey: string) {
  try {
    await apiReadWithRetry<unknown>(apiKey, '/account')
    await apiReadWithRetry<unknown>(apiKey, '/firewalls?per_page=1')
    await apiReadWithRetry<unknown>(apiKey, '/instances?per_page=1')
  } catch (error) {
    throw new Error(formatVultrAuthError(error))
  }
}

export async function listPlans(apiKey: string) {
  const response = await apiReadWithRetry<{ plans?: VultrPlan[] }>(
    apiKey,
    '/plans?per_page=500',
  )
  return response.plans ?? []
}

export async function listOperatingSystems(apiKey: string) {
  const response = await apiReadWithRetry<{ os?: VultrOperatingSystem[] }>(
    apiKey,
    '/os?per_page=500',
  )
  return response.os ?? []
}

export async function resolveUbuntu2404OsId(
  apiKey: string,
  configuredOsId?: number,
) {
  if (configuredOsId && Number.isFinite(configuredOsId)) return configuredOsId

  const operatingSystems = await listOperatingSystems(apiKey)
  const ubuntu2404 = operatingSystems.find((os) =>
    `${os.name ?? ''} ${os.family ?? ''}`
      .toLowerCase()
      .includes('ubuntu 24.04'),
  )
  if (!ubuntu2404) {
    throw new Error('Vultr Ubuntu 24.04 x64 image was not found')
  }

  return ubuntu2404.id
}

export async function assertPlanAvailable(
  apiKey: string,
  planId: string,
  region: string,
) {
  const plans = await listPlans(apiKey)
  const plan = plans.find((item) => item.id === planId)
  if (!plan) {
    throw new Error(`Vultr plan ${planId} was not found`)
  }
  if (
    Array.isArray(plan.locations) &&
    plan.locations.length > 0 &&
    !plan.locations.includes(region)
  ) {
    throw new Error(`Vultr plan ${planId} is not available in ${region}`)
  }
}

export async function getSshKeyPublicKeys(
  apiKey: string,
  identifiers: Array<string | number>,
): Promise<string[]> {
  const requested = identifiers
    .map((identifier) => String(identifier).trim())
    .filter(Boolean)
  const response = await apiReadWithRetry<{ ssh_keys?: VultrSshKey[] }>(
    apiKey,
    '/ssh-keys?per_page=500',
  )
  const sshKeys = response.ssh_keys ?? []

  if (requested.length === 0) {
    return sshKeys
      .map((sshKey) => sshKey.ssh_key)
      .filter((publicKey): publicKey is string => Boolean(publicKey?.trim()))
  }

  const requestedSet = new Set(requested)
  const matches = new Map<string, string>()
  for (const sshKey of sshKeys) {
    if (requestedSet.has(sshKey.id) && sshKey.ssh_key) {
      matches.set(sshKey.id, sshKey.ssh_key)
    }
    if (sshKey.name && requestedSet.has(sshKey.name) && sshKey.ssh_key) {
      matches.set(sshKey.name, sshKey.ssh_key)
    }
  }

  const missing = requested.filter((identifier) => !matches.has(identifier))
  if (missing.length > 0) {
    throw new Error(`Vultr SSH key not found: ${missing.join(', ')}`)
  }

  return requested
    .map((identifier) => matches.get(identifier))
    .filter((publicKey): publicKey is string => Boolean(publicKey))
}

export async function createFirewallGroup(apiKey: string, description: string) {
  const response = await apiRequest<{ firewall_group?: VultrFirewallGroup }>(
    apiKey,
    '/firewalls',
    {
      method: 'POST',
      body: JSON.stringify({ description }),
    },
  )
  const firewallGroup = response.firewall_group
  if (!firewallGroup?.id) {
    throw new Error('Vultr firewall group creation returned no id')
  }

  return firewallGroup
}

export async function createFirewallRule(
  apiKey: string,
  firewallGroupId: string,
  rule: VultrFirewallRule,
) {
  return await apiRequest<unknown>(
    apiKey,
    `/firewalls/${firewallGroupId}/rules`,
    {
      method: 'POST',
      body: JSON.stringify(rule),
    },
  )
}

function describeFirewallRule(rule: VultrFirewallRule) {
  const port = rule.port ? `:${rule.port}` : ''
  const notes = rule.notes ? ` (${rule.notes})` : ''
  return `${rule.ip_type} ${rule.protocol}${port} ${rule.subnet}/${rule.subnet_size}${notes}`
}

function isRetryableFirewallRuleError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return (
    message.includes(' 429 ') ||
    message.includes(' 500 ') ||
    message.includes(' 502 ') ||
    message.includes(' 503 ') ||
    message.includes(' 504 ')
  )
}

async function createFirewallRuleWithRetry(
  apiKey: string,
  firewallGroupId: string,
  rule: VultrFirewallRule,
) {
  let lastError: unknown

  for (
    let attempt = 0;
    attempt <= VULTR_FIREWALL_RULE_RETRY_DELAYS_MS.length;
    attempt += 1
  ) {
    try {
      return await createFirewallRule(apiKey, firewallGroupId, rule)
    } catch (error) {
      lastError = error
      if (!isRetryableFirewallRuleError(error)) break

      const delay = VULTR_FIREWALL_RULE_RETRY_DELAYS_MS[attempt]
      if (!delay) break
      await sleep(delay)
    }
  }

  throw lastError
}

export async function createMailFirewall(apiKey: string, description: string) {
  const firewallGroup = await createFirewallGroup(apiKey, description)
  const rules = []

  for (const rule of MAIL_SERVER_FIREWALL_RULES) {
    try {
      await createFirewallRuleWithRetry(apiKey, firewallGroup.id, rule)
      rules.push(rule)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)

      try {
        await deleteFirewallGroup(apiKey, firewallGroup.id)
      } catch (cleanupError) {
        logger.warn(
          { cleanupError, firewallGroupId: firewallGroup.id },
          'Failed to delete partial Vultr firewall group after rule failure',
        )
      }

      throw new Error(
        `Vultr firewall rule ${describeFirewallRule(rule)} failed: ${detail}`,
      )
    }
  }

  return {
    id: firewallGroup.id,
    description: firewallGroup.description,
    rules,
  }
}

export async function deleteFirewallGroup(
  apiKey: string,
  firewallGroupId: string,
) {
  await apiRequest<unknown>(apiKey, `/firewalls/${firewallGroupId}`, {
    method: 'DELETE',
  })
}

export async function createInstance(
  apiKey: string,
  payload: VultrCreateInstanceRequest,
) {
  return await apiRequest<{ instance?: VultrInstance }>(apiKey, '/instances', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function getInstance(apiKey: string, instanceId: string) {
  const response = await apiReadWithRetry<VultrInstanceResponse>(
    apiKey,
    `/instances/${instanceId}`,
  )
  return response.instance ?? null
}

export async function deleteInstance(apiKey: string, instanceId: string) {
  await apiRequest<unknown>(apiKey, `/instances/${instanceId}`, {
    method: 'DELETE',
  })
}

export async function waitForInstance(
  apiKey: string,
  instanceId: string,
  options?: {
    timeoutMs?: number
    pollIntervalMs?: number
  },
) {
  const timeoutMs = options?.timeoutMs ?? 600_000
  const pollIntervalMs = options?.pollIntervalMs ?? 5_000
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    const instance = await getInstance(apiKey, instanceId)
    if (!instance) {
      throw new Error(`Vultr instance ${instanceId} was not found`)
    }
    if (
      instance.status === 'active' &&
      instance.power_status === 'running' &&
      (instance.server_status === 'ok' || instance.server_status === 'none')
    ) {
      return instance
    }

    await sleep(pollIntervalMs)
  }

  throw new Error(`Timed out waiting for Vultr instance ${instanceId}`)
}

export async function listInstanceIpv6(apiKey: string, instanceId: string) {
  const response = await apiReadWithRetry<{ ipv6s?: VultrIpv6Address[] }>(
    apiKey,
    `/instances/${instanceId}/ipv6`,
  )
  return response.ipv6s ?? []
}

export async function getPrimaryIpv6(apiKey: string, instance: VultrInstance) {
  if (instance.v6_main_ip?.trim()) return instance.v6_main_ip.trim()

  const ipv6s = await listInstanceIpv6(apiKey, instance.id)
  const main = ipv6s.find((row) => row.type === 'main_ip') ?? ipv6s[0]
  return main?.ip?.trim() || null
}

function expandIpv6Address(ipAddress: string) {
  const normalized = ipAddress.trim().toLowerCase()
  if (!normalized.includes('::')) {
    return normalized
      .split(':')
      .map((part) => part.padStart(4, '0'))
      .join(':')
  }

  const [left, right] = normalized.split('::')
  const leftParts = left ? left.split(':') : []
  const rightParts = right ? right.split(':') : []
  const missingParts = Math.max(0, 8 - leftParts.length - rightParts.length)
  return [
    ...leftParts,
    ...Array.from({ length: missingParts }, () => '0'),
    ...rightParts,
  ]
    .map((part) => part.padStart(4, '0'))
    .join(':')
}

export async function setIpv4ReverseDns(
  apiKey: string,
  instanceId: string,
  ip: string,
  reverse: string,
) {
  await apiRequest<unknown>(apiKey, `/instances/${instanceId}/ipv4/reverse`, {
    method: 'POST',
    body: JSON.stringify({ ip, reverse }),
  })
}

export async function setIpv6ReverseDns(
  apiKey: string,
  instanceId: string,
  ip: string,
  reverse: string,
) {
  await apiRequest<unknown>(apiKey, `/instances/${instanceId}/ipv6/reverse`, {
    method: 'POST',
    body: JSON.stringify({ ip: expandIpv6Address(ip), reverse }),
  })
}

export async function findInstanceByIpv4(
  apiKey: string,
  ipAddress: string,
): Promise<VultrInstance | null> {
  let cursor: string | undefined

  for (let page = 0; page < 20; page += 1) {
    const path = cursor
      ? `/instances?per_page=100&cursor=${encodeURIComponent(cursor)}`
      : '/instances?per_page=100'
    const response = await apiReadWithRetry<VultrListInstancesResponse>(
      apiKey,
      path,
    )
    const match = (response.instances ?? []).find(
      (instance) => instance.main_ip === ipAddress,
    )
    if (match) return match
    cursor = response.meta?.links?.next || undefined
    if (!cursor) return null
  }

  return null
}

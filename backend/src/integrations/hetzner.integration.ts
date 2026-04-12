import logger from '@/lib/logger'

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
  user_data?: string
  labels?: Record<string, string>
}

export interface HetznerCreateServerResponse {
  server: HetznerServer
  action?: HetznerAction
  next_actions?: HetznerAction[]
  root_password?: string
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

interface HetznerApiErrorResponse {
  error?: {
    code?: string
    message?: string
    details?: unknown
  }
}

async function apiRequest<T>(
  apiKey: string,
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${HETZNER_CLOUD_BASE}${path}`, {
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
): Promise<{ valid: boolean; message: string }> {
  try {
    await apiRequest<unknown>(apiKey, '/server_types?per_page=1')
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
): Promise<HetznerCreateServerResponse> {
  return apiRequest<HetznerCreateServerResponse>(apiKey, '/servers', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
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

export function getPrimaryIpv4(server: HetznerServer): string | null {
  return server.public_net?.ipv4?.ip ?? null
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

export async function createMailFirewall(
  apiKey: string,
  name: string,
  serverId: number,
): Promise<{ id?: number; warning?: string }> {
  try {
    const response = await apiRequest<{ firewall?: { id?: number } }>(
      apiKey,
      '/firewalls',
      {
        method: 'POST',
        body: JSON.stringify({
          name,
          labels: {
            managed_by: 'smtpinfra',
            purpose: 'mail-server',
          },
          rules: [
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
          ],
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
    return { id: response.firewall?.id }
  } catch (error) {
    logger.warn({ error, serverId }, 'Hetzner firewall setup failed')
    return {
      warning:
        error instanceof Error
          ? error.message
          : 'Hetzner firewall setup failed',
    }
  }
}

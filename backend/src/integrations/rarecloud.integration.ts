const RARECLOUD_API_BASE = 'https://api.rarecloud.io/v1'

type RareCloudEnvelope<T> = {
  ok?: boolean
  data?: T
  error?: {
    code?: string
    message?: string
  }
  message?: string
}

export const RARECLOUD_MAIL_SERVER_ENDPOINTS = {
  verifyAccount: 'GET /account',
  listSshKeys: 'GET /account/ssh-keys',
  createSshKey: 'POST /account/ssh-keys',
  listServices: 'GET /services',
  createService: 'POST /services',
  getService: 'GET /services/{id}',
  destroyService: 'DELETE /services/{id}',
  runServiceAction: 'POST /services/{id}/actions/{action}',
  cancelService: 'POST /services/{id}/cancel',
  getOsTemplates: 'GET /services/{id}/os-templates',
  createFirewall: 'POST /firewalls',
  createFirewallRule: 'POST /firewalls/{id}/rules',
  attachFirewall: 'POST /firewalls/{id}/attach',
  detachFirewall: 'POST /firewalls/{id}/detach',
  listReservedIps: 'GET /reserved-ips',
  reserveIp: 'POST /reserved-ips',
  attachReservedIp: 'POST /reserved-ips/{id}/attach',
  detachReservedIp: 'POST /reserved-ips/{id}/detach',
  reverseDns: null,
} as const

async function apiRequest<T>(
  apiToken: string,
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${RARECLOUD_API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  })

  const body = (await response
    .json()
    .catch(() => null)) as RareCloudEnvelope<T> | null

  if (!response.ok || body?.ok === false) {
    const message =
      body?.error?.message ||
      body?.message ||
      `RareCloud API error ${response.status}`
    throw new Error(message)
  }

  return (body?.data ?? body) as T
}

export async function verifyApiToken(apiToken: string) {
  const account = await apiRequest<{
    email?: string
    name?: string
    firstName?: string
    lastName?: string
  }>(apiToken, '/account')

  await apiRequest<unknown[]>(apiToken, '/services')

  return {
    valid: true,
    message: 'RareCloud API token verified',
    accountName:
      account.name ||
      [account.firstName, account.lastName].filter(Boolean).join(' ') ||
      undefined,
  }
}

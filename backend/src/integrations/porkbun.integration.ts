const PORKBUN_API_BASE = 'https://api.porkbun.com/api/json/v3'

interface PorkbunBasicResponse {
  status: 'SUCCESS' | 'ERROR'
  message?: string
  code?: string
}

interface PorkbunPingResponse extends PorkbunBasicResponse {
  yourIp?: string
  credentialsValid?: boolean
}

interface PorkbunGlueResponse extends PorkbunBasicResponse {
  hosts?: Array<
    [
      string,
      {
        v4?: string[]
        v6?: string[]
      },
    ]
  >
}

export interface PorkbunDomain {
  domain: string
  status?: string
  tld?: string
  createDate?: string
  expireDate?: string
  securityLock?: number | string | boolean
  whoisPrivacy?: number | string | boolean
  autoRenew?: number | string | boolean
  apiAccess?: number | string | boolean
  notLocal?: number | string | boolean
  labels?: unknown[]
}

interface PorkbunListDomainsResponse extends PorkbunBasicResponse {
  domains?: PorkbunDomain[]
}

interface PorkbunNameserverResponse extends PorkbunBasicResponse {
  wouldSucceed?: boolean
}

export interface PorkbunCredentials {
  apiKey: string
  secretApiKey: string
}

const authBody = (credentials: PorkbunCredentials) => ({
  apikey: credentials.apiKey,
  secretapikey: credentials.secretApiKey,
})

async function apiRequest<T extends PorkbunBasicResponse>(
  path: string,
  body: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(`${PORKBUN_API_BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })

  const parsed = (await response.json().catch(() => null)) as T | null
  if (!response.ok || !parsed || parsed.status !== 'SUCCESS') {
    const message =
      parsed?.message || parsed?.code || `Porkbun API error ${response.status}`
    throw new Error(message)
  }

  return parsed
}

export async function verifyCredentials(credentials: PorkbunCredentials) {
  const result = await apiRequest<PorkbunPingResponse>(
    '/ping',
    authBody(credentials),
  )

  return {
    valid: result.status === 'SUCCESS',
    message: 'Porkbun API credentials verified',
    ip: result.yourIp,
  }
}

export async function getGlueRecords(
  credentials: PorkbunCredentials,
  domain: string,
) {
  const result = await apiRequest<PorkbunGlueResponse>(
    `/domain/getGlue/${encodeURIComponent(domain)}`,
    authBody(credentials),
  )

  return result.hosts ?? []
}

export async function listDomains(
  credentials: PorkbunCredentials,
  options: {
    search?: string
    limit?: number
  } = {},
) {
  const limit = Math.min(Math.max(options.limit ?? 1000, 1), 1000)
  const domains: PorkbunDomain[] = []
  let start = 0

  while (domains.length < limit) {
    const result = await apiRequest<PorkbunListDomainsResponse>(
      '/domain/listAll',
      {
        ...authBody(credentials),
        start,
        includeLabels: 'yes',
        sortName: 'domain',
        sortDirection: 'asc',
        ...(options.search?.trim()
          ? { nameContains: options.search.trim() }
          : {}),
      },
    )
    const chunk = result.domains ?? []
    domains.push(...chunk)

    if (chunk.length < 1000) break
    start += chunk.length
  }

  return domains.slice(0, limit)
}

function normalizeNameserver(value: string) {
  return value.trim().toLowerCase().replace(/\.+$/, '')
}

export async function updateNameservers(
  credentials: PorkbunCredentials,
  domain: string,
  nameservers: string[],
  options: {
    dryRun?: boolean
  } = {},
) {
  const normalizedDomain = domain.toLowerCase().replace(/\.+$/, '')
  const ns = Array.from(
    new Set(
      nameservers
        .map(normalizeNameserver)
        .filter((nameserver) => nameserver.length > 0),
    ),
  )

  if (ns.length < 2) {
    throw new Error('At least two nameservers are required')
  }

  await apiRequest<PorkbunNameserverResponse>(
    `/domain/updateNs/${encodeURIComponent(normalizedDomain)}`,
    {
      ...authBody(credentials),
      ns,
      ...(options.dryRun ? { dryRun: true } : {}),
    },
  )

  return {
    action: options.dryRun ? ('validated' as const) : ('updated' as const),
    domain: normalizedDomain,
    nameservers: ns,
  }
}

export async function createGlueRecord(
  credentials: PorkbunCredentials,
  domain: string,
  subdomain: string,
  ips: string[],
) {
  await apiRequest<PorkbunBasicResponse>(
    `/domain/createGlue/${encodeURIComponent(domain)}/${encodeURIComponent(
      subdomain,
    )}`,
    {
      ...authBody(credentials),
      ips,
    },
  )

  return { action: 'created' as const, subdomain, ips }
}

export async function updateGlueRecord(
  credentials: PorkbunCredentials,
  domain: string,
  subdomain: string,
  ips: string[],
) {
  await apiRequest<PorkbunBasicResponse>(
    `/domain/updateGlue/${encodeURIComponent(domain)}/${encodeURIComponent(
      subdomain,
    )}`,
    {
      ...authBody(credentials),
      ips,
    },
  )

  return { action: 'updated' as const, subdomain, ips }
}

export async function ensureGlueRecord(
  credentials: PorkbunCredentials,
  domain: string,
  hostname: string,
  ips: string[],
) {
  const normalizedDomain = domain.toLowerCase().replace(/\.+$/, '')
  const normalizedHost = hostname.toLowerCase().replace(/\.+$/, '')
  const suffix = `.${normalizedDomain}`
  const subdomain = normalizedHost.endsWith(suffix)
    ? normalizedHost.slice(0, -suffix.length)
    : normalizedHost
  const existing = await getGlueRecords(credentials, normalizedDomain)
  const existingHost = existing.find(([host]) => {
    const normalized = host.toLowerCase().replace(/\.+$/, '')
    return (
      normalized === normalizedHost ||
      normalized === `${subdomain}.${normalizedDomain}`
    )
  })

  if (existingHost) {
    return await updateGlueRecord(credentials, normalizedDomain, subdomain, ips)
  }

  try {
    return await createGlueRecord(credentials, normalizedDomain, subdomain, ips)
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (!/exist|already/i.test(message)) throw error
    return await updateGlueRecord(credentials, normalizedDomain, subdomain, ips)
  }
}

export async function deleteGlueRecord(
  credentials: PorkbunCredentials,
  domain: string,
  hostname: string,
) {
  const normalizedDomain = domain.toLowerCase().replace(/\.+$/, '')
  const normalizedHost = hostname.toLowerCase().replace(/\.+$/, '')
  const suffix = `.${normalizedDomain}`
  const subdomain = normalizedHost.endsWith(suffix)
    ? normalizedHost.slice(0, -suffix.length)
    : normalizedHost

  await apiRequest<PorkbunBasicResponse>(
    `/domain/deleteGlue/${encodeURIComponent(domain)}/${encodeURIComponent(
      subdomain,
    )}`,
    authBody(credentials),
  )

  return { action: 'deleted' as const, subdomain }
}

export async function deleteGlueRecordIfPresent(
  credentials: PorkbunCredentials,
  domain: string,
  hostname: string,
) {
  const normalizedDomain = domain.toLowerCase().replace(/\.+$/, '')
  const normalizedHost = hostname.toLowerCase().replace(/\.+$/, '')
  const existing = await getGlueRecords(credentials, normalizedDomain)
  const found = existing.find(([host]) => {
    const normalized = host.toLowerCase().replace(/\.+$/, '')
    return normalized === normalizedHost
  })

  if (!found) {
    return { action: 'missing' as const }
  }

  return deleteGlueRecord(credentials, normalizedDomain, normalizedHost)
}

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

interface PorkbunNsResponse extends PorkbunBasicResponse {
  ns?: string[]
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

/**
 * Reads the authoritative nameservers recorded at the registry for a domain.
 *
 * This is the delegation itself, not a glue record. Glue only publishes the
 * ADDRESS of a nameserver host (ns1.example.com -> 1.2.3.4); it does not point
 * any domain at that host. Without the delegation below, a zone provisioned on
 * a mail server's PowerDNS is authoritative for nothing, because no resolver is
 * ever told to ask it.
 */
export async function getNameservers(
  credentials: PorkbunCredentials,
  domain: string,
): Promise<string[]> {
  const result = await apiRequest<PorkbunNsResponse>(
    `/domain/getNs/${encodeURIComponent(domain)}`,
    authBody(credentials),
  )

  return result.ns ?? []
}

/**
 * Points a domain's registry delegation at the given nameservers.
 *
 * `dryRun` validates ownership and permissions and reports what would happen
 * without mutating anything, which makes it safe to call from a preflight. Order
 * is significant, so the array is sent as given.
 */
export async function updateNameservers(
  credentials: PorkbunCredentials,
  domain: string,
  nameservers: string[],
  options?: { dryRun?: boolean },
) {
  const hosts = nameservers
    .map((host) => host.trim().toLowerCase().replace(/\.+$/, ''))
    .filter(Boolean)

  if (hosts.length === 0) {
    throw new Error(
      `Refusing to update nameservers for ${domain} with an empty list — that would remove its delegation entirely`,
    )
  }

  await apiRequest<PorkbunBasicResponse>(
    `/domain/updateNs/${encodeURIComponent(domain)}`,
    {
      ...authBody(credentials),
      ns: hosts,
      ...(options?.dryRun ? { dryRun: true } : {}),
    },
  )

  return {
    action: options?.dryRun ? ('validated' as const) : ('updated' as const),
    domain,
    nameservers: hosts,
  }
}

/**
 * Sets the delegation only when it does not already match, so re-running a
 * provision is a no-op rather than a redundant registry write. Returns what it
 * found either way, and never throws when the domain is simply not in this
 * Porkbun account — that is a normal case worth reporting, not a failure.
 */
export async function ensureNameservers(
  credentials: PorkbunCredentials,
  domain: string,
  nameservers: string[],
): Promise<
  | { action: 'unchanged' | 'updated'; domain: string; nameservers: string[] }
  | { action: 'skipped'; domain: string; reason: string }
> {
  const desired = nameservers
    .map((host) => host.trim().toLowerCase().replace(/\.+$/, ''))
    .filter(Boolean)

  if (desired.length === 0) {
    return {
      action: 'skipped',
      domain,
      reason: 'No nameservers were supplied to delegate to',
    }
  }

  let current: string[]
  try {
    current = await getNameservers(credentials, domain)
  } catch (error) {
    return {
      action: 'skipped',
      domain,
      reason: `Could not read nameservers from Porkbun (${
        error instanceof Error ? error.message : 'unknown error'
      }). The domain is probably registered elsewhere; set its delegation to ${desired.join(
        ', ',
      )} at its own registrar.`,
    }
  }

  const normalizedCurrent = current
    .map((host) => host.trim().toLowerCase().replace(/\.+$/, ''))
    .filter(Boolean)
  const matches =
    normalizedCurrent.length === desired.length &&
    desired.every((host) => normalizedCurrent.includes(host))

  if (matches) {
    return { action: 'unchanged', domain, nameservers: normalizedCurrent }
  }

  await updateNameservers(credentials, domain, desired)
  return { action: 'updated', domain, nameservers: desired }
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

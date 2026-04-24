const CLOUDFLARE_API_BASE = 'https://api.cloudflare.com/client/v4'

interface CloudflareApiResponse<T> {
  success: boolean
  result: T
  errors?: Array<{ code?: number; message?: string }>
  messages?: Array<{ code?: number; message?: string }>
}

export interface CloudflareZone {
  id: string
  name: string
  account?: {
    id: string
    name?: string
  }
}

export interface CloudflareDnsRecord {
  id: string
  zone_id: string
  zone_name: string
  name: string
  type: string
  content: string
  ttl: number
  proxied?: boolean
  comment?: string
}

export interface CloudflareUpsertARecordInput {
  zoneId: string
  name: string
  content: string
  ttl?: number
  proxied?: boolean
  comment?: string
  conflictMode?: 'upsert' | 'error'
}

export interface CloudflareUpsertDnsRecordInput
  extends CloudflareUpsertARecordInput {
  type: 'A' | 'AAAA'
}

const errorMessage = <T>(body: CloudflareApiResponse<T>) =>
  body.errors
    ?.map((error) => error.message || String(error.code || 'Cloudflare error'))
    .filter(Boolean)
    .join('; ') || 'Cloudflare API request failed'

async function apiRequest<T>(
  apiToken: string,
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${CLOUDFLARE_API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  })

  const body = (await response
    .json()
    .catch(() => null)) as CloudflareApiResponse<T> | null

  if (!response.ok || !body?.success) {
    throw new Error(
      body ? errorMessage(body) : `Cloudflare API error ${response.status}`,
    )
  }

  return body.result
}

export async function verifyApiToken(apiToken: string) {
  const result = await apiRequest<{
    id: string
    status: string
  }>(apiToken, '/user/tokens/verify')

  return {
    valid: result.status === 'active',
    message:
      result.status === 'active'
        ? 'Cloudflare API token verified'
        : `Cloudflare API token status is ${result.status}`,
  }
}

export async function getZone(
  apiToken: string,
  input: {
    zoneId?: string
    zoneName?: string
    accountId?: string
  },
): Promise<CloudflareZone> {
  if (input.zoneId) {
    return await apiRequest<CloudflareZone>(apiToken, `/zones/${input.zoneId}`)
  }

  if (!input.zoneName) {
    throw new Error('Cloudflare zone ID or zone name is required')
  }

  const params = new URLSearchParams({
    name: input.zoneName,
    per_page: '1',
  })
  if (input.accountId) params.set('account.id', input.accountId)

  const zones = await apiRequest<CloudflareZone[]>(
    apiToken,
    `/zones?${params.toString()}`,
  )

  const zone = zones[0]
  if (!zone) {
    throw new Error(`Cloudflare zone not found: ${input.zoneName}`)
  }

  return zone
}

export async function findDnsRecord(
  apiToken: string,
  zoneId: string,
  type: string,
  name: string,
) {
  const params = new URLSearchParams({
    type,
    name,
    per_page: '1',
  })

  const records = await apiRequest<CloudflareDnsRecord[]>(
    apiToken,
    `/zones/${zoneId}/dns_records?${params.toString()}`,
  )

  return records[0]
}

export async function upsertDnsRecord(
  apiToken: string,
  input: CloudflareUpsertDnsRecordInput,
) {
  const ttl = input.ttl ?? 300
  const proxied = input.proxied ?? false
  const existing = await findDnsRecord(
    apiToken,
    input.zoneId,
    input.type,
    input.name,
  )
  const payload = {
    type: input.type,
    name: input.name,
    content: input.content,
    ttl,
    proxied,
    comment: input.comment,
  }

  if (existing) {
    const sameContent =
      existing.content === input.content &&
      Boolean(existing.proxied ?? false) === proxied

    if (sameContent) {
      return { record: existing, action: 'unchanged' as const }
    }

    if (input.conflictMode === 'error') {
      throw new Error(
        `Cloudflare DNS ownership conflict for ${input.name} (${input.type})`,
      )
    }

    const record = await apiRequest<CloudflareDnsRecord>(
      apiToken,
      `/zones/${input.zoneId}/dns_records/${existing.id}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    )
    return { record, action: 'updated' as const }
  }

  const record = await apiRequest<CloudflareDnsRecord>(
    apiToken,
    `/zones/${input.zoneId}/dns_records`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )

  return { record, action: 'created' as const }
}

export async function upsertARecord(
  apiToken: string,
  input: CloudflareUpsertARecordInput,
) {
  return upsertDnsRecord(apiToken, { ...input, type: 'A' })
}

export async function upsertAaaaRecord(
  apiToken: string,
  input: CloudflareUpsertARecordInput,
) {
  return upsertDnsRecord(apiToken, { ...input, type: 'AAAA' })
}

export async function deleteDnsRecord(
  apiToken: string,
  zoneId: string,
  recordId: string,
) {
  await apiRequest<{ id: string }>(
    apiToken,
    `/zones/${zoneId}/dns_records/${recordId}`,
    {
      method: 'DELETE',
    },
  )
}

export async function deleteDnsRecordIfPresent(
  apiToken: string,
  zoneId: string,
  type: 'A' | 'AAAA',
  name: string,
) {
  const existing = await findDnsRecord(apiToken, zoneId, type, name)
  if (!existing) {
    return { action: 'missing' as const }
  }

  await deleteDnsRecord(apiToken, zoneId, existing.id)
  return { action: 'deleted' as const, record: existing }
}

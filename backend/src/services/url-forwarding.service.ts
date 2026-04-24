import { db } from '@/lib/db'
import { isLegacyClientSchemaError } from '@/repositories/clientSchemaCompat'

type ForwardingMatch = {
  domainName: string
  primaryDomain: string | null
  dnsRecords: unknown
  dnsStatus: unknown
}

function normalizeHost(value?: string | null): string | null {
  const host = value?.split(':')[0]?.trim().toLowerCase().replace(/\.+$/, '')
  return host || null
}

function normalizeDomain(value?: string | null): string | null {
  const trimmed = value?.trim()
  if (!trimmed) return null

  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`

  try {
    return normalizeHost(new URL(withProtocol).hostname)
  } catch {
    return normalizeHost(
      trimmed.replace(/^https?:\/\//, '').replace(/\/.*$/, ''),
    )
  }
}

function stripWww(host: string) {
  return host.startsWith('www.') ? host.slice(4) : host
}

function parseRecordObject(value: unknown): Record<string, unknown> {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {}
    } catch {
      return {}
    }
  }
  return typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function getStoredForwardingTarget(value: unknown): string | undefined {
  const records = parseRecordObject(value)
  const forwarding = records.urlForwarding
  if (!forwarding || typeof forwarding !== 'object') return undefined

  const target = (forwarding as { target?: unknown }).target
  return typeof target === 'string' && target.trim() ? target.trim() : undefined
}

function safeForwardingPath(originalUrl?: string) {
  if (
    !originalUrl ||
    !originalUrl.startsWith('/') ||
    originalUrl.startsWith('//')
  ) {
    return '/'
  }
  return originalUrl
}

export async function resolveUrlForwarding(
  hostHeader?: string,
  originalUrl?: string,
): Promise<{
  location: string
  domainName: string
  targetDomain: string
} | null> {
  const requestHost = normalizeHost(hostHeader)
  if (!requestHost) return null

  const domainHost = stripWww(requestHost)
  let match: ForwardingMatch | undefined

  try {
    match = await db
      .selectFrom('domain')
      .leftJoin('client', 'domain.clientId', 'client.id')
      .where('domain.name', '=', domainHost)
      .select([
        'domain.name as domainName',
        'domain.dnsRecords as dnsRecords',
        'domain.dnsStatus as dnsStatus',
        'client.primaryDomain as primaryDomain',
      ])
      .executeTakeFirst()
      .then((row) => row as ForwardingMatch | undefined)
  } catch (error) {
    if (!isLegacyClientSchemaError(error)) {
      throw error
    }

    match = await db
      .selectFrom('domain')
      .where('domain.name', '=', domainHost)
      .select([
        'domain.name as domainName',
        'domain.dnsRecords as dnsRecords',
        'domain.dnsStatus as dnsStatus',
      ])
      .executeTakeFirst()
      .then((row) =>
        row ? ({ ...row, primaryDomain: null } as ForwardingMatch) : undefined,
      )
  }

  const targetDomain = normalizeDomain(
    getStoredForwardingTarget(match?.dnsRecords) ??
      getStoredForwardingTarget(match?.dnsStatus) ??
      match?.primaryDomain,
  )
  if (
    !match ||
    !targetDomain ||
    targetDomain === requestHost ||
    targetDomain === domainHost
  ) {
    return null
  }

  return {
    location: `https://${targetDomain}${safeForwardingPath(originalUrl)}`,
    domainName: match.domainName,
    targetDomain,
  }
}

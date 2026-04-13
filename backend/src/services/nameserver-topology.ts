import { config } from '@/config'

type Nameserver = { host: string; ip?: string }

export const DEFAULT_PLATFORM_NAMESERVERS = [
  'ns1.smtpinfra.com',
  'ns2.smtpinfra.com',
] as const

const SMTPINFRA_SERVER_NAMESERVERS: Record<string, readonly string[]> = {
  smtp1: ['ns1.smtpinfra.com', 'ns2.smtpinfra.com'],
  smtp2: ['ns3.smtpinfra.com', 'ns4.smtpinfra.com'],
}

const normalizeHost = (host: string) =>
  host.trim().toLowerCase().replace(/\.+$/, '')

const normalizeNameserverHosts = (
  nameservers?: Array<Nameserver | string> | null,
) =>
  (nameservers ?? [])
    .map((nameserver) =>
      typeof nameserver === 'string' ? nameserver : nameserver.host,
    )
    .map(normalizeHost)
    .filter(Boolean)

const sameNameserverSet = (left: string[], right: readonly string[]) => {
  const normalizedRight = right.map(normalizeHost)
  return (
    left.length === normalizedRight.length &&
    left.every((host) => normalizedRight.includes(host))
  )
}

export function inferPlatformNameserverHosts(hostname: string) {
  const normalizedHostname = normalizeHost(hostname)
  const platformZone = normalizeHost(config.platformDns.zone)

  if (!normalizedHostname.endsWith(`.${platformZone}`)) {
    return undefined
  }

  const serverLabel = normalizedHostname.slice(
    0,
    normalizedHostname.length - platformZone.length - 1,
  )
  const nameservers = SMTPINFRA_SERVER_NAMESERVERS[serverLabel]

  return nameservers ? [...nameservers] : undefined
}

export function resolveMailServerNameserverHosts(
  hostname: string,
  configuredNameservers?: Array<Nameserver | string> | null,
) {
  const configuredHosts = normalizeNameserverHosts(configuredNameservers)
  const inferredHosts = inferPlatformNameserverHosts(hostname)

  if (
    inferredHosts &&
    (configuredHosts.length === 0 ||
      sameNameserverSet(configuredHosts, DEFAULT_PLATFORM_NAMESERVERS))
  ) {
    return inferredHosts
  }

  return configuredHosts.length > 0 ? configuredHosts : undefined
}

export function resolveMailServerNameservers(
  hostname: string,
  ipAddress?: string | null,
  configuredNameservers?: Nameserver[] | null,
) {
  const hosts = resolveMailServerNameserverHosts(
    hostname,
    configuredNameservers,
  )

  return hosts?.map((host) => ({
    host,
    ...(ipAddress ? { ip: ipAddress } : {}),
  }))
}

const normalizeHostPart = (value: string) =>
  value.trim().toLowerCase().replace(/\.+$/, '')

export function buildDedicatedMailServerNameserverHosts(
  hostLabel: string,
  platformZone: string,
) {
  const label = normalizeHostPart(hostLabel) || 'mail'
  const zone = normalizeHostPart(platformZone)

  return [`ns1.${label}.${zone}`, `ns2.${label}.${zone}`] as const
}

export function isDedicatedMailServerNameserverHost(
  host: string,
  platformZone: string,
) {
  const zone = normalizeHostPart(platformZone).replace(
    /[.*+?^${}()|[\]\\]/g,
    '\\$&',
  )
  const normalizedHost = normalizeHostPart(host)
  const legacyDedicatedPattern = new RegExp(
    `^ns-[a-z0-9-]+(?:[ab]|-[12])\\.${zone}$`,
  )
  const hierarchicalDedicatedPattern = new RegExp(
    `^ns[12]\\.[a-z0-9-]+\\.${zone}$`,
  )

  return (
    legacyDedicatedPattern.test(normalizedHost) ||
    hierarchicalDedicatedPattern.test(normalizedHost)
  )
}

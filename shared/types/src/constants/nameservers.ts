const normalizeHostPart = (value: string) =>
  value.trim().toLowerCase().replace(/\.+$/, '')

export function buildDedicatedMailServerNameserverHosts(
  hostLabel: string,
  platformZone: string,
) {
  const label = normalizeHostPart(hostLabel) || 'mail'
  const zone = normalizeHostPart(platformZone)

  return [`ns-${label}a.${zone}`, `ns-${label}b.${zone}`] as const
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
  const dedicatedPattern = new RegExp(
    `^ns-[a-z0-9-]+(?:[ab]|-[12])\\.${zone}$`,
  )

  return dedicatedPattern.test(normalizedHost)
}

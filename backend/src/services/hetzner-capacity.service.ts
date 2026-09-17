import logger from '@/lib/logger'

/**
 * What Hetzner will actually build, as opposed to what it advertises.
 *
 * Two API surfaces look authoritative here and neither is:
 *
 * `/server_types` publishes a `price_monthly` for a type in a location
 * regardless of whether it can be provisioned there. cpx11 is priced in fsn1
 * and nbg1 and is available in neither.
 *
 * A datacenter's `server_types.available` is closer, but it is not
 * account-scoped. It lists every CAX (ARM) type for the EU locations while
 * this account is refused all of them — verified across all three locations,
 * with the ARM image id and the generic name, started and not started, while
 * an x86 type in the same location creates seconds later.
 *
 * Both failures surface identically as `422 unsupported location for server
 * type`, which says nothing about which of the two it was. So availability is
 * treated as necessary but not sufficient, and architecture is filtered
 * explicitly.
 */

/**
 * What a mail server needs to not fall over.
 *
 * The mail cloud-init installs Postfix, Dovecot, OpenDKIM, OpenDMARC, rspamd,
 * PowerDNS and fail2ban. rspamd is the demanding one: it is comfortable in
 * 2 GB at this estate's volume and unhappy below it. Cores matter less —
 * ~1,500 messages a day per host is not CPU-bound — so the floor is set on
 * memory alone rather than forcing a type that costs 70% more for cores the
 * workload will not use.
 */
export const MAIL_SERVER_MINIMUM: MinimumSpec = { minMemory: 2 }

/**
 * Architectures this account can provision.
 *
 * ARM is excluded because it is refused account-wide, and nothing in the API
 * advertises that. If the entitlement is ever granted, adding 'arm' here is
 * the whole change.
 */
const USABLE_ARCHITECTURES = new Set(['x86'])

export interface BuildableServerType {
  name: string
  architecture: string
  cores: number
  memory: number
  disk: number
  /** Gross monthly price at the location asked about, in EUR. */
  monthlyEur: number
}

interface HetznerServerTypeResponse {
  server_types: {
    id: number
    name: string
    architecture: string
    cores: number
    memory: number
    disk: number
    deprecated?: unknown
    prices: { location: string; price_monthly: { gross: string } }[]
  }[]
}

interface HetznerDatacenterResponse {
  datacenters: {
    location: { name: string }
    server_types: { available: number[] }
  }[]
}

const fetchCapacity = async (apiKey: string) => {
  const headers = { Authorization: `Bearer ${apiKey}` }

  const [types, datacenters] = await Promise.all([
    fetch('https://api.hetzner.cloud/v1/server_types?per_page=100', {
      headers,
    }).then((r) => r.json() as Promise<HetznerServerTypeResponse>),
    fetch('https://api.hetzner.cloud/v1/datacenters', { headers }).then(
      (r) => r.json() as Promise<HetznerDatacenterResponse>,
    ),
  ])

  return { types, datacenters }
}

/**
 * Types that can be built in every one of the given locations, cheapest first.
 *
 * Asking for several locations at once is the common case: a redundant pair
 * needs one type that exists in both, and discovering the mismatch at create
 * time means one server exists and the other does not.
 */
export interface MinimumSpec {
  minCores?: number
  /** GB of RAM. */
  minMemory?: number
}

export const listBuildableServerTypes = async (
  apiKey: string,
  locations: string[],
  minimum: MinimumSpec = {},
): Promise<BuildableServerType[]> => {
  const { types, datacenters } = await fetchCapacity(apiKey)

  const availableIn = (location: string) =>
    new Set(
      datacenters.datacenters
        .filter((dc) => dc.location.name === location)
        .flatMap((dc) => dc.server_types.available),
    )

  const perLocation = locations.map(availableIn)

  const monthlyAt = (
    type: HetznerServerTypeResponse['server_types'][number],
    location: string,
  ) => {
    const price = type.prices.find((p) => p.location === location)
    return price
      ? Number(price.price_monthly.gross)
      : Number.POSITIVE_INFINITY
  }

  return types.server_types
    .filter((t) => perLocation.every((set) => set.has(t.id)))
    .filter((t) => USABLE_ARCHITECTURES.has(t.architecture))
    .filter((t) => !t.deprecated)
    .filter((t) => t.cores >= (minimum.minCores ?? 0))
    .filter((t) => t.memory >= (minimum.minMemory ?? 0))
    .map((t) => ({
      name: t.name,
      architecture: t.architecture,
      cores: t.cores,
      memory: t.memory,
      disk: t.disk,
      monthlyEur: monthlyAt(t, locations[0]),
    }))
    .sort((a, b) => a.monthlyEur - b.monthlyEur)
}

/**
 * The cheapest buildable type, or an explicit one if it is actually buildable.
 *
 * A caller naming a type it cannot have gets told what it can have, rather
 * than a 422 that does not distinguish "sold out here" from "not allowed at
 * all".
 */
export const resolveBuildableServerType = async (
  apiKey: string,
  locations: string[],
  preferred?: string,
  minimum: MinimumSpec = {},
): Promise<string> => {
  const candidates = await listBuildableServerTypes(apiKey, locations, minimum)

  if (preferred) {
    const match = candidates.find((t) => t.name === preferred)
    if (!match) {
      throw new Error(
        `Server type ${preferred} cannot be built in all of ${locations.join(', ')} on this account. Buildable there, cheapest first: ${candidates.map((t) => `${t.name} (EUR${t.monthlyEur.toFixed(2)})`).join(', ') || 'none'}`,
      )
    }
    return preferred
  }

  const choice = candidates[0]
  if (!choice) {
    const spec = [
      minimum.minCores ? `${minimum.minCores}+ cores` : null,
      minimum.minMemory ? `${minimum.minMemory}+ GB` : null,
    ]
      .filter(Boolean)
      .join(', ')
    throw new Error(
      `No buildable x86 server type in all of ${locations.join(', ')}${spec ? ` meeting ${spec}` : ''}. Pick different locations, lower the minimum, or check whether this account has an architecture restriction.`,
    )
  }

  logger.info(
    { serverType: choice.name, locations, monthlyEur: choice.monthlyEur },
    'Resolved the cheapest buildable Hetzner server type',
  )

  return choice.name
}

/**
 * Reorder a list of candidate (type, location) pairs so buildable ones go
 * first, and drop pairs that provably cannot be built.
 *
 * Used where a caller already has its own preference order — mail server
 * provisioning has budget presets — and needs that order respected except
 * where it would spend attempts on combinations that cannot succeed.
 */
export const filterBuildablePlacements = async <
  T extends { serverType: string; locationAttempts: string[] },
>(
  apiKey: string,
  attempts: T[],
): Promise<{ viable: T[]; rejected: { serverType: string; reason: string }[] }> => {
  const { types, datacenters } = await fetchCapacity(apiKey)
  const byName = new Map(types.server_types.map((t) => [t.name, t]))

  const availableIn = (location: string) =>
    new Set(
      datacenters.datacenters
        .filter((dc) => dc.location.name === location)
        .flatMap((dc) => dc.server_types.available),
    )

  const viable: T[] = []
  const rejected: { serverType: string; reason: string }[] = []

  for (const attempt of attempts) {
    const type = byName.get(attempt.serverType)

    if (!type) {
      rejected.push({
        serverType: attempt.serverType,
        reason: 'unknown to the Hetzner API',
      })
      continue
    }

    if (!USABLE_ARCHITECTURES.has(type.architecture)) {
      rejected.push({
        serverType: attempt.serverType,
        reason: `${type.architecture} is refused on this account`,
      })
      continue
    }

    const locationAttempts = attempt.locationAttempts.filter((location) =>
      availableIn(location).has(type.id),
    )

    if (locationAttempts.length === 0) {
      rejected.push({
        serverType: attempt.serverType,
        reason: 'not available in any of the allowed locations',
      })
      continue
    }

    viable.push({ ...attempt, locationAttempts })
  }

  return { viable, rejected }
}

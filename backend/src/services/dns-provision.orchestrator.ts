import { db } from '@/lib/db'
import { randomUUID } from 'node:crypto'
import logger from '@/lib/logger'
import * as hetzner from '@/integrations/hetzner.integration'
import * as infrastructureService from '@/services/infrastructure.service'
import { decryptSecret } from '@/lib/secrets'
import {
  buildDnsServerCloudInit,
  DNS_SERVER_FIREWALL_RULES,
} from '@/services/dns-server-bootstrap'

/**
 * Stand up authoritative nameservers that are not mail servers.
 *
 * The whole point: today `ns1` and `ns2` both resolve to the box that sends the
 * mail, so DNS and sending share a failure domain and a reputation. Once
 * nameservers live on their own hosts, rotating a burned mail IP becomes an MX
 * edit — no nameserver moves, no glue changes, no registrar, no outage.
 *
 * Nothing here delegates anything. These hosts serve nobody until their answers
 * have been diffed against the live nameservers and the domains are pointed at
 * them deliberately.
 */

export interface DnsHostPlan {
  /** Fully-qualified nameserver hostname, e.g. `ns1.example.net`. */
  fqdn: string
  /** Hetzner location; the pair should not share one. */
  location: string
  serverType?: string
  /** Without a key the host is unreachable and PowerDNS cannot be managed. */
  sshKeyIds?: Array<string | number>
}

export interface ProvisionedDnsHost {
  serverId: string
  fqdn: string
  ipv4: string
  ipv6: string | null
  location: string
  hetznerServerId: number
}

/**
 * Hetzner rejects every CAX (ARM) type on this account with
 * `422 unsupported location for server type`, in all three EU locations, with
 * either the ARM or the generic image, started or not — while x86 types create
 * fine in the same location seconds later. It is an account entitlement, not
 * availability, and nothing in the API advertises it, so ARM is excluded here
 * rather than discovered at create time.
 */
const USABLE_ARCHITECTURE = 'x86'

/**
 * Pick the cheapest type that can actually be built in every given location.
 *
 * Both of the obvious sources have now been wrong once. `/server_types` lists
 * prices for combinations that cannot be provisioned — cpx11 is priced in fsn1
 * and nbg1 and available in neither. And a datacenter's `available` array is
 * not account-scoped: it lists every CAX type, all of which this account is
 * refused. So availability is treated as necessary but not sufficient, ARM is
 * excluded outright, and the remainder is ordered by real price rather than by
 * a hardcoded guess that goes stale.
 */
const resolveServerTypeForLocations = async (
  apiKey: string,
  locations: string[],
  preferred?: string,
): Promise<string> => {
  const headers = { Authorization: `Bearer ${apiKey}` }

  const [types, datacenters] = await Promise.all([
    fetch('https://api.hetzner.cloud/v1/server_types?per_page=100', {
      headers,
    }).then(
      (r) =>
        r.json() as Promise<{
          server_types: {
            id: number
            name: string
            architecture: string
            deprecated?: unknown
            prices: { location: string; price_monthly: { gross: string } }[]
          }[]
        }>,
    ),
    fetch('https://api.hetzner.cloud/v1/datacenters', { headers }).then(
      (r) =>
        r.json() as Promise<{
          datacenters: {
            location: { name: string }
            server_types: { available: number[] }
          }[]
        }>,
    ),
  ])

  const availableIn = (location: string) =>
    new Set(
      datacenters.datacenters
        .filter((dc) => dc.location.name === location)
        .flatMap((dc) => dc.server_types.available),
    )

  const perLocation = locations.map(availableIn)
  const availableEverywhere = (id: number) =>
    perLocation.every((set) => set.has(id))

  const monthlyAt = (
    type: { prices: { location: string; price_monthly: { gross: string } }[] },
    location: string,
  ) => {
    const price = type.prices.find((p) => p.location === location)
    return price ? Number(price.price_monthly.gross) : Number.POSITIVE_INFINITY
  }

  const candidates = types.server_types
    .filter((t) => availableEverywhere(t.id))
    .filter((t) => t.architecture === USABLE_ARCHITECTURE)
    .filter((t) => !t.deprecated)
    .sort((a, b) => monthlyAt(a, locations[0]) - monthlyAt(b, locations[0]))

  if (preferred) {
    const match = candidates.find((t) => t.name === preferred)
    if (!match) {
      throw new Error(
        `Server type ${preferred} cannot be built in all of ${locations.join(', ')} on this account. Buildable there, cheapest first: ${candidates.map((t) => t.name).join(', ') || 'none'}`,
      )
    }
    return preferred
  }

  const choice = candidates[0]
  if (!choice) {
    throw new Error(
      `No ${USABLE_ARCHITECTURE} server type is available in all of ${locations.join(', ')}. Pick different locations or pass an explicit serverType.`,
    )
  }

  return choice.name
}

/**
 * EU by default, and not for cost alone.
 *
 * An authoritative nameserver is only queried when a resolver's cache expires
 * — once an hour per resolver at a 3600 TTL — so the extra ~80ms on a
 * transatlantic cache miss is invisible to mail delivery. Hetzner charges
 * EUR 20.49/mo for cpx11 in ash/hil against EUR 5.99 in fsn1/nbg1/hel1, which
 * is 3.4x for a machine whose location does not measurably matter.
 */
const DEFAULT_DNS_LOCATIONS: [string, string] = ['fsn1', 'nbg1']

/**
 * Provision one nameserver.
 *
 * Idempotent on `fqdn`: if a server row already exists with that hostname the
 * existing one is returned rather than a second machine being created and
 * billed. That matters because this runs inside a resumable plan.
 */
export const provisionDnsHost = async (
  organizationId: string,
  plan: DnsHostPlan,
  options: { dryRun?: boolean } = {},
): Promise<ProvisionedDnsHost> => {
  const existing = await db
    .selectFrom('server')
    .select(['id', 'hostname', 'ipAddress'])
    .where('organizationId', '=', organizationId)
    .where('hostname', '=', plan.fqdn)
    .executeTakeFirst()

  if (existing) {
    logger.info({ fqdn: plan.fqdn }, 'DNS host already provisioned; reusing')
    return {
      serverId: existing.id,
      fqdn: existing.hostname,
      ipv4: existing.ipAddress,
      ipv6: null,
      location: plan.location,
      hetznerServerId: 0,
    }
  }

  const provider = await infrastructureService.resolveActiveProvider(
    organizationId,
    'hetzner',
  )
  if (!provider) {
    throw new Error(
      'Active Hetzner provider not found. Register it first: cli:register-provider --provider=hetzner',
    )
  }

  const apiKey = decryptSecret(provider.encryptedApiKey)
  const cloudInit = buildDnsServerCloudInit(plan.fqdn)

  if (options.dryRun) {
    logger.info(
      {
        fqdn: plan.fqdn,
        location: plan.location,
        cloudInitBytes: cloudInit.length,
      },
      'DRY RUN: would provision DNS host',
    )
    return {
      serverId: 'dry-run',
      fqdn: plan.fqdn,
      ipv4: '0.0.0.0',
      ipv6: null,
      location: plan.location,
      hetznerServerId: 0,
    }
  }

  // A DNS host with no SSH key is unreachable: PowerDNS is managed over SSH
  // and its API is bound to localhost, so there would be no way in at all.
  const sshKeyIds = plan.sshKeyIds ?? []
  if (sshKeyIds.length === 0) {
    throw new Error(
      `No SSH key for ${plan.fqdn}. A nameserver without one cannot be managed — PowerDNS is reached over SSH and its API listens on 127.0.0.1 only.`,
    )
  }

  const created = await hetzner.createServer(apiKey, {
    name: plan.fqdn.replace(/\./g, '-'),
    server_type: plan.serverType ?? 'cpx12',
    image: 'ubuntu-24.04',
    location: plan.location,
    ssh_keys: sshKeyIds,
    user_data: cloudInit,
    start_after_create: true,
  })

  const hetznerServerId = created.server?.id
  if (!hetznerServerId) {
    throw new Error(`Hetzner did not return a server id for ${plan.fqdn}`)
  }

  try {
    const ipv4 = hetzner.getPrimaryIpv4(created.server)
    const ipv6 = hetzner.getPrimaryIpv6(created.server)

    if (!ipv4) {
      throw new Error(`No IPv4 assigned to ${plan.fqdn}`)
    }

    // Forward-confirmed reverse DNS. A nameserver whose PTR does not match its
    // own name looks misconfigured to everything that checks.
    await hetzner.changeDnsPtr(apiKey, hetznerServerId, ipv4, plan.fqdn)
    if (ipv6) {
      await hetzner.changeDnsPtr(apiKey, hetznerServerId, ipv6, plan.fqdn)
    }

    // 53 and SSH only, set at creation. Going through createMailFirewall would
    // open 25/587/993 on a nameserver first and rely on a second call to close
    // them again — and when that second call failed here, the host was left
    // with no cloud firewall at all.
    await hetzner.createFirewall(apiKey, {
      name: `dns-${plan.fqdn.replace(/\./g, '-')}`,
      rules: DNS_SERVER_FIREWALL_RULES,
      serverIds: [hetznerServerId],
      purpose: 'dns-server',
    })

    const serverId = randomUUID()
    await db
      .insertInto('server')
      .values({
        id: serverId,
        organizationId,
        name: plan.fqdn,
        hostname: plan.fqdn,
        ipAddress: ipv4,
        provider: 'hetzner',
        role: 'dns',
        status: 'provisioning',
        smtpConfig: {},
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .execute()

    logger.info(
      { fqdn: plan.fqdn, ipv4, ipv6, hetznerServerId },
      'Provisioned DNS host',
    )

    return {
      serverId,
      fqdn: plan.fqdn,
      ipv4,
      ipv6,
      location: plan.location,
      hetznerServerId,
    }
  } catch (error) {
    // Roll the machine back rather than leaving an unrecorded server billing.
    await hetzner
      .deleteServer(apiKey, hetznerServerId)
      .catch((cleanupError) => {
        logger.error(
          { cleanupError, hetznerServerId },
          'Failed to roll back DNS host after provisioning error',
        )
      })
    throw error
  }
}

/**
 * Provision a redundant pair.
 *
 * The two hosts go in different locations on purpose. `ns1` and `ns2` currently
 * resolve to the same IP, which is the appearance of redundancy with none of
 * the substance, and several TLD registries check for address diversity.
 */
export const provisionDnsPair = async (
  organizationId: string,
  nsDomain: string,
  options: {
    locations?: [string, string]
    serverType?: string
    sshKeyIds?: Array<string | number>
    dryRun?: boolean
  } = {},
): Promise<ProvisionedDnsHost[]> => {
  const [locationA, locationB] = options.locations ?? DEFAULT_DNS_LOCATIONS

  if (locationA === locationB) {
    throw new Error(
      'Both nameservers would land in the same location. The current pair already shares one IP; repeating that gives the appearance of redundancy with none of the substance.',
    )
  }

  const provider = await infrastructureService.resolveActiveProvider(
    organizationId,
    'hetzner',
  )
  if (!provider) {
    throw new Error('Active Hetzner provider not found')
  }

  const serverType = await resolveServerTypeForLocations(
    decryptSecret(provider.encryptedApiKey),
    [locationA, locationB],
    options.serverType,
  )

  logger.info(
    { serverType, locations: [locationA, locationB] },
    'Resolved the cheapest buildable server type for both locations',
  )

  const shared = {
    serverType,
    sshKeyIds: options.sshKeyIds ?? [],
  }

  const hosts: DnsHostPlan[] = [
    { fqdn: `ns1.${nsDomain}`, location: locationA, ...shared },
    { fqdn: `ns2.${nsDomain}`, location: locationB, ...shared },
  ]

  const provisioned: ProvisionedDnsHost[] = []
  for (const host of hosts) {
    // Sequential, not parallel: a failure on the second must not leave an
    // untracked first, and each result is recorded before the next starts.
    provisioned.push(
      await provisionDnsHost(organizationId, host, { dryRun: options.dryRun }),
    )
  }

  return provisioned
}

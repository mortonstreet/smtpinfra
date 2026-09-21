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
import { resolveBuildableServerType } from '@/services/hetzner-capacity.service'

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
 * Only used when a single host is provisioned directly, bypassing the pair
 * flow that resolves a type from live capacity. Kept in step with what this
 * account can actually build.
 */
const DEFAULT_DNS_SERVER_TYPE = 'cpx12'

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
    server_type: plan.serverType ?? DEFAULT_DNS_SERVER_TYPE,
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
        // The provider's own id, recorded at creation. Without it, retiring a
        // host can only mark the row and leave the machine running and
        // billing — which is how the burned mail server ended up with no id
        // stored anywhere.
        smtpConfig: { hetznerServerId },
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

  const serverType = await resolveBuildableServerType(
    decryptSecret(provider.encryptedApiKey),
    [locationA, locationB],
    options.serverType,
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

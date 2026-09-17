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
}

export interface ProvisionedDnsHost {
  serverId: string
  fqdn: string
  ipv4: string
  ipv6: string | null
  location: string
  hetznerServerId: number
}

/** Smallest Hetzner type that comfortably runs PowerDNS. */
const DNS_SERVER_TYPE = 'cx22'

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

  const created = await hetzner.createServer(apiKey, {
    name: plan.fqdn.replace(/\./g, '-'),
    server_type: DNS_SERVER_TYPE,
    image: 'ubuntu-24.04',
    location: plan.location,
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

    // 53 and SSH only. No mail ports on a machine that does not send.
    // createMailFirewall attaches to the server; the rules are then narrowed
    // from the mail set to the DNS set.
    const firewall = await hetzner.createMailFirewall(
      apiKey,
      `dns-${plan.fqdn.replace(/\./g, '-')}`,
      hetznerServerId,
    )
    if (firewall.id) {
      await hetzner.setMailFirewallRules(
        apiKey,
        firewall.id,
        DNS_SERVER_FIREWALL_RULES,
      )
    }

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
  options: { locations?: [string, string]; dryRun?: boolean } = {},
): Promise<ProvisionedDnsHost[]> => {
  const [locationA, locationB] = options.locations ?? ['ash', 'hil']

  const hosts: DnsHostPlan[] = [
    { fqdn: `ns1.${nsDomain}`, location: locationA },
    { fqdn: `ns2.${nsDomain}`, location: locationB },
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

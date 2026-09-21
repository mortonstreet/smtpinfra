import { db } from '@/lib/db'
import { promises as dns } from 'node:dns'
import { Resolver } from 'node:dns/promises'
import logger from '@/lib/logger'
import * as powerdns from '@/integrations/powerdns.integration'
import type { SshTarget } from '@/integrations/ssh.integration'

/**
 * Copy the live zones onto the new nameservers and prove they answer the same.
 *
 * This is the step that makes the DNS migration safe. The new pair is loaded
 * while the old nameservers are still authoritative and still serving, so the
 * new answers can be compared against production answers *before* a single
 * domain is delegated. If the copy is wrong, nothing has been delegated to it
 * and nothing broke.
 *
 * Deliberately query-based rather than a zone transfer: AXFR is disabled on
 * both the old and new hosts, and the comparison we actually care about is
 * "does a resolver get the same answer from both", which is what this asks.
 */

/**
 * Build connection details for every DNS-only host in the estate.
 *
 * The PowerDNS API key is generated on each host at first boot and bound to
 * 127.0.0.1, so it is read over SSH rather than stored in config — there is no
 * copy of it anywhere else, and that is deliberate.
 */
export const resolveMirrorTargets = async (
  options: { sshUser?: string } = {},
): Promise<{ targets: MirrorTarget[]; advertisedNameservers: string[] }> => {
  const hosts = await db
    .selectFrom('server')
    .select(['id', 'hostname', 'ipAddress'])
    .where('role', '=', 'dns')
    .orderBy('hostname')
    .execute()

  if (hosts.length === 0) {
    throw new Error(
      'No servers with role=dns. Provision the pair first: pnpm cli:provision-dns-pair --apply',
    )
  }

  const username = options.sshUser ?? process.env.SSH_PROVISION_USER ?? 'root'
  const targets: MirrorTarget[] = []

  for (const host of hosts) {
    const target = { host: host.ipAddress, port: 22, username }
    targets.push({
      label: host.hostname,
      target,
      apiKey: await powerdns.getApiKey(target),
      ip: host.ipAddress,
    })
  }

  return {
    targets,
    advertisedNameservers: hosts.map((h) => h.hostname),
  }
}

/** The record types that decide whether mail works. */
const MIRRORED_TYPES = ['MX', 'TXT', 'A', 'AAAA', 'NS'] as const

type RecordType = (typeof MIRRORED_TYPES)[number]

/** A nameserver that is not authoritative for the zone being asked about. */
export class ZoneNotServedError extends Error {
  constructor(
    public readonly nameserverIp: string,
    public readonly domain: string,
  ) {
    super(`${nameserverIp} is not authoritative for ${domain} (REFUSED)`)
    this.name = 'ZoneNotServedError'
  }
}

export interface ZoneDiff {
  domain: string
  matched: boolean
  /** type -> { live, mirrored } for anything that differs. */
  differences: Record<string, { live: string[]; mirrored: string[] }>
  error?: string
}

export interface MirrorTarget {
  label: string
  target: SshTarget
  apiKey: string
  /** The nameserver's own public IP, used to query it directly. */
  ip: string
}

/**
 * Ask one specific nameserver, bypassing the resolver chain.
 *
 * Recursive resolvers would answer from cache, which during a migration is
 * precisely the wrong thing: a cached answer from the old nameservers would
 * make an empty new zone look correct.
 */
const queryAuthoritative = async (
  nameserverIp: string,
  domain: string,
  type: RecordType,
): Promise<string[]> => {
  const resolver = new Resolver()
  resolver.setServers([nameserverIp])

  const normalize = (values: string[]) =>
    [...new Set(values.map((v) => v.trim().replace(/\.$/, '').toLowerCase()))]
      .filter(Boolean)
      .sort()

  try {
    switch (type) {
      case 'MX': {
        const records = await resolver.resolveMx(domain)
        return normalize(records.map((r) => `${r.priority} ${r.exchange}`))
      }
      case 'TXT': {
        const records = await resolver.resolveTxt(domain)
        // Character-strings are concatenated exactly as a resolver would join
        // them, so a correctly chunked long TXT compares equal to the value it
        // was built from rather than differing on chunk boundaries.
        return normalize(records.map((chunks) => chunks.join('')))
      }
      case 'A':
        return normalize(await resolver.resolve4(domain))
      case 'AAAA':
        return normalize(await resolver.resolve6(domain))
      case 'NS':
        return normalize(await resolver.resolveNs(domain))
    }
  } catch (error) {
    const code = (error as { code?: string }).code
    // An absent record set is a legitimate answer, not a failure. Treating
    // NODATA/NXDOMAIN as an error would make every domain without AAAA look
    // like a mirroring fault.
    if (code === 'ENODATA' || code === 'ENOTFOUND') return []
    // REFUSED means this nameserver is not authoritative for the zone at all,
    // which during mirroring is the expected state before a zone is loaded. It
    // is reported as a distinct, readable condition rather than a raw DNS
    // error, because "the mirror has no zone yet" and "the mirror disagrees"
    // are different problems with different fixes.
    if (code === 'EREFUSED' || code === 'REFUSED') {
      throw new ZoneNotServedError(nameserverIp, domain)
    }
    throw error
  }
}

/** Where a domain is authoritative today, so we know who to compare against. */
export const resolveLiveNameserverIp = async (
  domain: string,
): Promise<string | null> => {
  try {
    const nameservers = await dns.resolveNs(domain)
    for (const ns of nameservers) {
      const addresses = await dns.resolve4(ns).catch((): string[] => [])
      if (addresses[0]) return addresses[0]
    }
  } catch {
    return null
  }
  return null
}

/**
 * Compare one domain's answers between its live nameserver and the new pair.
 *
 * Every mirrored nameserver is checked, not just the first. A pair where only
 * one host has the zone resolves correctly about half the time, which is worse
 * than failing outright because it looks like an intermittent delivery problem
 * rather than a DNS one.
 */
export const diffZone = async (
  domain: string,
  liveNameserverIp: string,
  mirrors: MirrorTarget[],
  advertisedNameservers: string[],
): Promise<ZoneDiff> => {
  const differences: ZoneDiff['differences'] = {}

  const expectedNs = [
    ...new Set(
      advertisedNameservers.map((n) =>
        n.trim().replace(/\.$/, '').toLowerCase(),
      ),
    ),
  ].sort()

  try {
    for (const type of MIRRORED_TYPES) {
      const live = await queryAuthoritative(liveNameserverIp, domain, type)

      for (const mirror of mirrors) {
        const mirrored = await queryAuthoritative(mirror.ip, domain, type)

        // NS is the one record set that is *supposed* to differ. The whole
        // point of the migration is that the new pair advertises itself; a
        // mirror still naming the old nameservers would delegate straight back
        // to the box being retired. So it is checked against what the mirror
        // should say, not against what production says.
        const expected = type === 'NS' ? expectedNs : live

        if (JSON.stringify(expected) !== JSON.stringify(mirrored)) {
          differences[`${type}@${mirror.label}`] = {
            live: expected,
            mirrored,
          }
        }
      }
    }
  } catch (error) {
    return {
      domain,
      matched: false,
      differences,
      error:
        error instanceof ZoneNotServedError
          ? error.message
          : String(error).slice(0, 200),
    }
  }

  return {
    domain,
    matched: Object.keys(differences).length === 0,
    differences,
  }
}

/**
 * Load a domain's current records onto every mirror.
 *
 * The records are read from the live nameserver rather than rebuilt from our
 * own tables. Rebuilding would publish what we *think* the zone is; copying
 * publishes what it demonstrably is, which is the only version that can be
 * compared against production and the only one that will not surprise anyone
 * at delegation.
 */
export const mirrorZone = async (
  domain: string,
  liveNameserverIp: string,
  mirrors: MirrorTarget[],
  advertisedNameservers: string[],
): Promise<{ domain: string; published: number; error?: string }> => {
  try {
    const rrsets: powerdns.PdnsRRSet[] = []

    const mx = await queryAuthoritative(liveNameserverIp, domain, 'MX')
    if (mx.length > 0) {
      rrsets.push({
        name: `${domain}.`,
        type: 'MX',
        ttl: 3600,
        changetype: 'REPLACE',
        records: mx.map((value) => ({ content: `${value}.`, disabled: false })),
      })
    }

    const a = await queryAuthoritative(liveNameserverIp, domain, 'A')
    if (a.length > 0) rrsets.push(powerdns.aRecords(domain, a))

    const aaaa = await queryAuthoritative(liveNameserverIp, domain, 'AAAA')
    if (aaaa.length > 0) rrsets.push(powerdns.aaaaRecords(domain, aaaa))

    const txt = await queryAuthoritative(liveNameserverIp, domain, 'TXT')
    for (const value of txt) {
      rrsets.push(powerdns.txtRecord(domain, value))
    }

    // Subdomain TXT records carry DKIM and DMARC and are not returned by a
    // query for the apex, so they are fetched by name.
    for (const sub of ['default._domainkey', '_dmarc']) {
      const subDomain = `${sub}.${domain}`
      const values = await queryAuthoritative(
        liveNameserverIp,
        subDomain,
        'TXT',
      )
      for (const value of values) {
        rrsets.push(powerdns.txtRecord(subDomain, value))
      }
    }

    // The new pair advertises itself, not the old nameservers — otherwise the
    // mirrored zone would delegate straight back to the box being retired.
    rrsets.unshift(
      powerdns.nsRecord(domain, advertisedNameservers),
      powerdns.soaRecord(
        domain,
        advertisedNameservers[0],
        Math.floor(Date.now() / 1000),
      ),
    )

    for (const mirror of mirrors) {
      const exists = await powerdns.zoneExists(
        mirror.target,
        mirror.apiKey,
        domain,
      )
      if (!exists) {
        await powerdns.createZone(
          mirror.target,
          mirror.apiKey,
          domain,
          rrsets,
          advertisedNameservers,
        )
      }
      await powerdns.patchRecords(mirror.target, mirror.apiKey, domain, rrsets)
    }

    return { domain, published: rrsets.length }
  } catch (error) {
    return { domain, published: 0, error: String(error).slice(0, 200) }
  }
}

export interface MirrorReport {
  total: number
  mirrored: number
  matched: number
  failures: { domain: string; error: string }[]
  mismatches: ZoneDiff[]
}

/**
 * Mirror and verify every domain in the estate.
 *
 * Nothing here delegates anything. A domain only starts using the new pair
 * when its registrar's nameserver list is changed, which is a separate,
 * deliberate step taken after this report comes back clean.
 */
export const mirrorAllZones = async (
  organizationId: string,
  mirrors: MirrorTarget[],
  advertisedNameservers: string[],
  options: { verifyOnly?: boolean; limit?: number } = {},
): Promise<MirrorReport> => {
  const domains = await db
    .selectFrom('domain')
    .select(['name'])
    .where('organizationId', '=', organizationId)
    .orderBy('name')
    .$if(Boolean(options.limit), (qb) => qb.limit(options.limit!))
    .execute()

  const report: MirrorReport = {
    total: domains.length,
    mirrored: 0,
    matched: 0,
    failures: [],
    mismatches: [],
  }

  for (const { name } of domains) {
    const liveIp = await resolveLiveNameserverIp(name)
    if (!liveIp) {
      report.failures.push({
        domain: name,
        error: 'could not resolve a live nameserver to copy from',
      })
      continue
    }

    if (!options.verifyOnly) {
      const result = await mirrorZone(
        name,
        liveIp,
        mirrors,
        advertisedNameservers,
      )
      if (result.error) {
        report.failures.push({ domain: name, error: result.error })
        continue
      }
      report.mirrored += 1
    }

    const diff = await diffZone(name, liveIp, mirrors, advertisedNameservers)
    if (diff.matched) {
      report.matched += 1
    } else {
      report.mismatches.push(diff)
    }
  }

  logger.info(
    {
      total: report.total,
      mirrored: report.mirrored,
      matched: report.matched,
      mismatched: report.mismatches.length,
      failed: report.failures.length,
    },
    'Zone mirror pass complete',
  )

  return report
}

/**
 * Production wiring for `domain-audit.service.ts`: real DNS and RDAP.
 */

import { Resolver } from 'node:dns/promises'
import { config } from '@/config'
import logger from '@/lib/logger'
import type { DomainAuditRegistration } from '@shared/types/src'
import type {
  BlocklistFamily,
  DnsAnswer,
  DnsFailure,
  DnsLookup,
  DomainAuditDeps,
} from './domain-audit.service'

const RESOLVER_OPTIONS = { timeout: 4000, tries: 2 }

const failureFor = (error: unknown): DnsFailure => {
  switch ((error as { code?: string })?.code) {
    case 'ENOTFOUND':
      return 'NXDOMAIN'
    case 'ENODATA':
      return 'NODATA'
    case 'ETIMEOUT':
      return 'TIMEOUT'
    case 'ESERVFAIL':
      return 'SERVFAIL'
    case 'EREFUSED':
      return 'REFUSED'
    default:
      return 'ERROR'
  }
}

const answer = async <T>(query: Promise<T>): Promise<DnsAnswer<T>> => {
  try {
    return { ok: true, value: await query }
  } catch (error) {
    return { ok: false, error: failureFor(error) }
  }
}

export const nodeDnsLookup = (servers?: string[]): DnsLookup => {
  const resolver = new Resolver(RESOLVER_OPTIONS)
  if (servers?.length) resolver.setServers(servers)
  return {
    a: (name) => answer(resolver.resolve4(name)),
    ns: (name) => answer(resolver.resolveNs(name)),
    mx: (name) => answer(resolver.resolveMx(name)),
    txt: (name) =>
      // Chunks joined per record, the way a receiver reads them. Comparing
      // chunks separately is what hid 90 truncated DKIM keys on this estate.
      answer(
        resolver
          .resolveTxt(name)
          .then((rs) => rs.map((chunks) => chunks.join(''))),
      ),
    cname: (name) => answer(resolver.resolveCname(name)),
    ptr: (ip) => answer(resolver.reverse(ip)),
  }
}

/**
 * Nameservers to ask directly when the normal resolver is refused.
 *
 * URIBL and SURBL refuse queries relayed by large shared resolvers — public
 * ones, and Railway's — but answer queries sent straight to their own
 * nameservers at audit volumes. `multi.surbl.org`'s delegation is not visible
 * through a recursive NS query, so its servers are named here. If either
 * operator changes its servers, the zone's test entry fails and the audit
 * reports the zone as unavailable: a stale list here can cost coverage, never
 * correctness.
 */
const FALLBACK_NAMESERVER_HOSTS: Partial<
  Record<BlocklistFamily, { nsOf: string[]; hosts: string[] }>
> = {
  uribl: { nsOf: ['uribl.com'], hosts: [] },
  surbl: {
    nsOf: ['multi.surbl.org'],
    hosts: [
      'a.surbl.org',
      'b.surbl.org',
      'c.surbl.org',
      'e.surbl.org',
      'h.surbl.org',
    ],
  },
}

const fallbackResolvers = async (
  family: BlocklistFamily,
): Promise<DnsLookup[]> => {
  const spec = FALLBACK_NAMESERVER_HOSTS[family]
  if (!spec) return []
  const system = new Resolver(RESOLVER_OPTIONS)
  const nsHosts = (
    await Promise.all(
      spec.nsOf.map((zone) => system.resolveNs(zone).catch((): string[] => [])),
    )
  ).flat()
  const hosts = [...new Set([...nsHosts, ...spec.hosts])]
  const ips = (
    await Promise.all(
      hosts.map((h) =>
        system
          .resolve4(h)
          .then((r) => r[0])
          .catch(() => null),
      ),
    )
  ).filter((ip): ip is string => Boolean(ip))
  // One resolver per server: c-ares moves to the next server only on a
  // timeout, not on a refusal, so a shared resolver would keep asking the one
  // that says no.
  return [...new Set(ips)].slice(0, 5).map((ip) => nodeDnsLookup([ip]))
}

// ------------------------------------------------------------------
// RDAP
// ------------------------------------------------------------------

const BOOTSTRAP_URL = 'https://data.iana.org/rdap/dns.json'
const BOOTSTRAP_TTL_MS = 24 * 60 * 60 * 1000
let bootstrap: { fetchedAt: number; byTld: Map<string, string> } | null = null

const fetchJson = async (url: string, timeoutMs: number): Promise<unknown> => {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { accept: 'application/rdap+json, application/json' },
  })
  if (!response.ok)
    throw new Error(`HTTP ${response.status} from ${new URL(url).host}`)
  return response.json()
}

const rdapBaseFor = async (tld: string): Promise<string | null> => {
  if (!bootstrap || Date.now() - bootstrap.fetchedAt > BOOTSTRAP_TTL_MS) {
    const data = (await fetchJson(BOOTSTRAP_URL, 8000)) as {
      services: [string[], string[]][]
    }
    const byTld = new Map<string, string>()
    for (const [tlds, urls] of data.services) {
      const url = urls.find((u) => u.startsWith('https://')) ?? urls[0]
      for (const t of tlds)
        byTld.set(t.toLowerCase(), url.endsWith('/') ? url : `${url}/`)
    }
    bootstrap = { fetchedAt: Date.now(), byTld }
  }
  return bootstrap.byTld.get(tld) ?? null
}

type RdapEntity = {
  roles?: string[]
  vcardArray?: [string, [string, unknown, string, string][]]
}

export const parseRdap = (data: {
  events?: { eventAction?: string; eventDate?: string }[]
  entities?: RdapEntity[]
  status?: string[]
}): DomainAuditRegistration => {
  const event = (action: string) =>
    data.events?.find((e) => e.eventAction === action)?.eventDate ?? null
  const registrar = data.entities
    ?.find((e) => e.roles?.includes('registrar'))
    ?.vcardArray?.[1]?.find((item) => item[0] === 'fn')?.[3]
  return {
    registeredAt: event('registration'),
    expiresAt: event('expiration'),
    registrar: typeof registrar === 'string' ? registrar : null,
    statuses: data.status ?? [],
  }
}

const registration = async (
  domain: string,
): Promise<DomainAuditRegistration | null> => {
  const tld = domain.split('.').pop()!
  // Some registries run RDAP without listing it in IANA's bootstrap file (.us
  // among them), so the conventional host and a public redirector follow.
  const bases = [
    await rdapBaseFor(tld).catch(() => null),
    `https://rdap.nic.${tld}/`,
    'https://rdap.org/',
  ].filter((b, i, all): b is string => Boolean(b) && all.indexOf(b) === i)

  for (const base of bases) {
    try {
      return parseRdap(
        (await fetchJson(`${base}domain/${domain}`, 8000)) as Parameters<
          typeof parseRdap
        >[0],
      )
    } catch (error) {
      logger.debug(
        { domain, base, err: error },
        'RDAP source failed during domain audit',
      )
    }
  }
  // Registration dates are useful context, never worth failing an audit over.
  logger.warn({ domain }, 'No RDAP source answered during domain audit')
  return null
}

export const productionDomainAuditDeps = (): DomainAuditDeps => ({
  dns: nodeDnsLookup(),
  fallbackResolvers,
  registration,
  keys: {
    spamhausDqs: config.reputation.spamhausDqsKey,
    abusix: config.reputation.abusixKey,
  },
  now: () => new Date(),
  concurrency: 12,
})

/**
 * Client domain audit: blocklists, email authentication and registration for
 * an arbitrary list of domains, returned as one report.
 *
 * Built for "a prospect sends us their domains — what shape are they in?". The
 * domains are not in this organization's inventory and nothing is stored: the
 * report is the product, rendered on screen and as the PDF handed to the
 * client.
 *
 * This module never touches a socket. Every DNS answer and registry record
 * arrives through `DomainAuditDeps`, so the judgement below — what counts as
 * listed, what counts as clean, and which answers are neither — is testable
 * against fixed answers. Production wiring is in `domain-audit.deps.ts`.
 *
 * The rule the whole module is organised around: a blocklist answer is only
 * "clean" when the blocklist demonstrably answered us. URIBL and SURBL answer a
 * refused query with 127.0.0.1, which reads as a listing; a dead zone answers
 * NXDOMAIN for everything, which reads as clean (SORBS did this for a year on
 * this estate). So each zone is first asked for its own test entry, and a zone
 * that cannot produce it is reported as unavailable, never as a pass.
 */

import { dkimKeyBits, isParseableDkimKey } from '@/lib/dkim'
import {
  RBL_ZONES_BY_NAME,
  resolveDelistUrl,
  type DomainAuditCheck,
  type DomainAuditDkimKey,
  type DomainAuditDomain,
  type DomainAuditFinding,
  type DomainAuditIp,
  type DomainAuditIpRole,
  type DomainAuditListing,
  type DomainAuditLookupStatus,
  type DomainAuditMailHost,
  type DomainAuditRegistration,
  type DomainAuditReport,
  type DomainAuditZone,
} from '@shared/types/src'

// ------------------------------------------------------------------
// Dependencies
// ------------------------------------------------------------------

export type DnsFailure =
  | 'NXDOMAIN'
  | 'NODATA'
  | 'TIMEOUT'
  | 'SERVFAIL'
  | 'REFUSED'
  | 'ERROR'

export type DnsAnswer<T> =
  | { ok: true; value: T }
  | { ok: false; error: DnsFailure }

/** The record types the audit reads, as a resolver answers them. */
export interface DnsLookup {
  a(name: string): Promise<DnsAnswer<string[]>>
  ns(name: string): Promise<DnsAnswer<string[]>>
  mx(name: string): Promise<DnsAnswer<{ exchange: string; priority: number }[]>>
  /** Character-strings already joined per record, as a resolver joins them. */
  txt(name: string): Promise<DnsAnswer<string[]>>
  cname(name: string): Promise<DnsAnswer<string[]>>
  ptr(ip: string): Promise<DnsAnswer<string[]>>
}

export type BlocklistFamily =
  | 'spamhaus'
  | 'abusix'
  | 'uribl'
  | 'surbl'
  | 'standard'

export interface DomainAuditDeps {
  dns: DnsLookup
  /**
   * Resolvers that query a blocklist family's own nameservers, tried when the
   * normal resolver fails that family's test entry. URIBL refuses the big
   * public resolvers (and Railway's), but answers direct queries.
   */
  fallbackResolvers(family: BlocklistFamily): Promise<DnsLookup[]>
  registration(domain: string): Promise<DomainAuditRegistration | null>
  keys: { spamhausDqs?: string | null; abusix?: string | null }
  now(): Date
  /** Parallel DNS queries in flight. */
  concurrency?: number
  /** Base delay between retries of a transient failure. */
  retryDelayMs?: number
}

// ------------------------------------------------------------------
// Blocklist catalog
// ------------------------------------------------------------------

export interface AuditZoneDef {
  /** Must exist in `RBL_ZONES`; that entry supplies tier and delist URL. */
  name: string
  targetType: 'ip' | 'domain'
  family: BlocklistFamily
  /**
   * Query template. `{q}` is the reversed IP or the domain; `{dqs}` and
   * `{abusix}` are the access keys. Kept identical to `rbl-monitor/checker.py`
   * by `test/domain-audit.test.ts`.
   */
  host: string
  /** The zone's own test entry (RFC 5782), or null when it publishes none. */
  probe: string | null
  description: string
}

/**
 * Every zone `rbl-monitor` checks, less three that cannot answer:
 * - Drone BL: abuse.ch retired it; every query is NODATA.
 * - SURBL JP / SURBL AB: legacy sub-lists that answer 127.0.0.1 (refused) for
 *   everything, including their own test entry. SURBL Multi covers both.
 */
export const AUDIT_ZONES: AuditZoneDef[] = [
  // --- domain lists ---
  {
    name: 'Spamhaus DBL',
    targetType: 'domain',
    family: 'spamhaus',
    host: '{q}.{dqs}.dbl.dq.spamhaus.net',
    probe: 'dbltest.com',
    description: 'Consulted directly by Gmail, Microsoft and Yahoo',
  },
  {
    name: 'Spamhaus ZRD',
    targetType: 'domain',
    family: 'spamhaus',
    host: '{q}.{dqs}.zrd.dq.spamhaus.net',
    probe: 'test',
    description: 'Newly registered, zero-reputation domains',
  },
  {
    name: 'Abusix Domain Black',
    targetType: 'domain',
    family: 'abusix',
    host: '{q}.{abusix}.dblack.mail.abusix.zone',
    probe: 'test',
    description: "Domains seen in spam by Abusix's traps",
  },
  {
    name: 'URIBL Black',
    targetType: 'domain',
    family: 'uribl',
    host: '{q}.black.uribl.com',
    probe: 'test',
    description: 'Domains in unsolicited mail',
  },
  {
    name: 'URIBL Grey',
    targetType: 'domain',
    family: 'uribl',
    host: '{q}.grey.uribl.com',
    probe: 'test',
    description: 'Bulk and grey-area senders',
  },
  {
    name: 'URIBL Red',
    targetType: 'domain',
    family: 'uribl',
    host: '{q}.red.uribl.com',
    probe: 'test',
    description: 'Domains recently seen in spam, under review',
  },
  {
    name: 'URIBL Multi',
    targetType: 'domain',
    family: 'uribl',
    host: '{q}.multi.uribl.com',
    probe: 'test.uribl.com',
    description: 'Combined URIBL zone',
  },
  {
    name: 'SURBL Multi',
    targetType: 'domain',
    family: 'surbl',
    host: '{q}.multi.surbl.org',
    probe: 'test',
    description:
      'Domains seen in spam message bodies; used by corporate filters',
  },
  {
    name: 'SURBL CR',
    targetType: 'domain',
    family: 'surbl',
    host: '{q}.cr.surbl.org',
    probe: null,
    description: 'Cracked and compromised sites',
  },
  {
    name: 'Nordspam DBL',
    targetType: 'domain',
    family: 'standard',
    host: '{q}.dbl.nordspam.com',
    probe: 'test',
    description: 'Domains seen in spam (Nordspam)',
  },
  {
    name: 'SEM FRESH',
    targetType: 'domain',
    family: 'standard',
    host: '{q}.fresh.spameatingmonkey.net',
    probe: null,
    description: 'Very recently registered domains',
  },
  {
    name: 'SEM URI',
    targetType: 'domain',
    family: 'standard',
    host: '{q}.uribl.spameatingmonkey.net',
    probe: null,
    description: 'Domains seen in spam messages',
  },
  {
    name: 'SEM URIRED',
    targetType: 'domain',
    family: 'standard',
    host: '{q}.urired.spameatingmonkey.net',
    probe: null,
    description: 'Domains repeatedly seen in spam messages',
  },
  {
    name: 'Hostkarma Domain',
    targetType: 'domain',
    family: 'standard',
    host: '{q}.b.hostkarma.junkemailfilter.com',
    probe: null,
    description: 'Junk Email Filter domain reputation',
  },
  {
    name: 'SPFBL Domain',
    targetType: 'domain',
    family: 'standard',
    host: '{q}.dnsbl.spfbl.net',
    probe: 'test',
    description: 'SPFBL domain reputation',
  },
  // --- IP lists ---
  {
    name: 'Spamhaus ZEN',
    targetType: 'ip',
    family: 'spamhaus',
    host: '{q}.{dqs}.zen.dq.spamhaus.net',
    probe: '2.0.0.127',
    description:
      'Combined Spamhaus IP list; consulted by the major mailbox providers',
  },
  {
    name: 'Spamhaus SBL',
    targetType: 'ip',
    family: 'spamhaus',
    host: '{q}.{dqs}.sbl.dq.spamhaus.net',
    probe: '2.0.0.127',
    description: 'Known spam sources',
  },
  {
    name: 'Spamhaus XBL',
    targetType: 'ip',
    family: 'spamhaus',
    host: '{q}.{dqs}.xbl.dq.spamhaus.net',
    probe: '2.0.0.127',
    description: 'Hijacked and infected hosts',
  },
  {
    name: 'Spamhaus PBL',
    targetType: 'ip',
    family: 'spamhaus',
    host: '{q}.{dqs}.pbl.dq.spamhaus.net',
    probe: '2.0.0.127',
    description: 'Ranges not meant to send mail directly',
  },
  {
    name: 'Spamhaus AuthBL',
    targetType: 'ip',
    family: 'spamhaus',
    host: '{q}.{dqs}.authbl.dq.spamhaus.net',
    probe: '2.0.0.127',
    description: 'Hosts using stolen SMTP credentials',
  },
  {
    name: 'Abusix Black',
    targetType: 'ip',
    family: 'abusix',
    host: '{q}.{abusix}.black.mail.abusix.zone',
    probe: '2.0.0.127',
    description: "Spam sources seen by Abusix's traps",
  },
  {
    name: 'Abusix Exploit',
    targetType: 'ip',
    family: 'abusix',
    host: '{q}.{abusix}.exploit.mail.abusix.zone',
    probe: '2.0.0.127',
    description: 'Compromised and exploited hosts',
  },
  {
    name: 'Abusix AuthBL',
    targetType: 'ip',
    family: 'abusix',
    host: '{q}.{abusix}.authbl.mail.abusix.zone',
    probe: '2.0.0.127',
    description: 'Hosts abusing SMTP authentication',
  },
  {
    name: 'Barracuda',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.b.barracudacentral.org',
    probe: '2.0.0.127',
    description: 'Used by Barracuda gateways',
  },
  {
    name: 'SpamCop',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.bl.spamcop.net',
    probe: '2.0.0.127',
    description: 'User-reported spam sources',
  },
  {
    name: 'UCEPROTECT L1',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.dnsbl-1.uceprotect.net',
    probe: '2.0.0.127',
    description: 'Individual IPs seen in spam traps',
  },
  {
    name: 'UCEPROTECT L2',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.dnsbl-2.uceprotect.net',
    probe: '2.0.0.127',
    description: 'Networks with many L1 listings',
  },
  {
    name: 'UCEPROTECT L3',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.dnsbl-3.uceprotect.net',
    probe: '2.0.0.127',
    description: 'Whole hosting providers; rarely used by receivers',
  },
  {
    name: 'Backscatterer',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.ips.backscatterer.org',
    probe: '2.0.0.127',
    description: 'Servers sending misdirected bounces',
  },
  {
    name: 'Blocklist.de',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.bl.blocklist.de',
    probe: '2.0.0.127',
    description: 'Hosts attacking mail and other services',
  },
  {
    name: 'Mailspike BL',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.bl.mailspike.net',
    probe: '2.0.0.127',
    description: 'Mailspike reputation blocklist',
  },
  {
    name: 'Mailspike Z',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.z.mailspike.net',
    probe: '2.0.0.127',
    description: 'Mailspike zero-reputation list',
  },
  {
    name: 'PSBL',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.psbl.surriel.com',
    probe: '2.0.0.127',
    description: 'Passive spam trap list',
  },
  {
    name: 'SEM Black',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.bl.spameatingmonkey.net',
    probe: '2.0.0.127',
    description: 'Spam Eating Monkey IP list',
  },
  {
    name: 'SEM Backscatter',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.backscatter.spameatingmonkey.net',
    probe: '2.0.0.127',
    description: 'Backscatter sources',
  },
  {
    name: 'Truncate',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.truncate.gbudb.net',
    probe: '2.0.0.127',
    description: 'GBUdb spam-source list',
  },
  {
    name: 'SPFBL',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.dnsbl.spfbl.net',
    probe: '2.0.0.127',
    description: 'SPFBL IP reputation',
  },
  {
    name: 'Lashback UBL',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.ubl.lashback.com',
    probe: null,
    description: 'Senders ignoring unsubscribe requests',
  },
  {
    name: 'Hostkarma Black',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.b.hostkarma.junkemailfilter.com',
    probe: null,
    description: 'Junk Email Filter IP reputation',
  },
  {
    name: 'Cymru Bogons',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.bogons.cymru.com',
    probe: '2.0.0.127',
    description: 'Unallocated address space',
  },
  {
    name: 'DAN Tor',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.torexit.dan.me.uk',
    probe: '2.0.0.127',
    description: 'Tor exit nodes',
  },
  {
    name: 'ZapBL',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.dnsbl.zapbl.net',
    probe: '2.0.0.127',
    description: 'ZapBL IP list',
  },
  {
    name: 'IBM DNS BL',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.dnsbl.cobion.com',
    probe: null,
    description: 'IBM X-Force IP reputation',
  },
  {
    name: 'Nordspam BL',
    targetType: 'ip',
    family: 'standard',
    host: '{q}.bl.nordspam.com',
    probe: '2.0.0.127',
    description: 'Nordspam IP list',
  },
]

/**
 * Probed for DKIM. There is no way to list a domain's selectors, so "no key
 * found" is always relative to this list, and the report says so.
 */
export const DKIM_SELECTORS = [
  'default',
  'google',
  'selector1',
  'selector2',
  'k1',
  'k2',
  'k3',
  's1',
  's2',
  'mail',
  'dkim',
  'smtp',
  'mx',
  'email',
  'sig1',
  'key1',
  'zoho',
  'zmail',
  'mandrill',
  'sendgrid',
  'smtpapi',
  'mailjet',
  'pm',
  'protonmail',
  'fm1',
  'everlytickey1',
  'mxvault',
  'hs1',
  'hs2',
  'amazonses',
]

/**
 * Organisations whose business is receiving DMARC reports. A `rua` pointing at
 * one of these is a deliberate choice; one pointing anywhere else outside the
 * audited set is someone else reading the client's mail-flow data.
 */
const DMARC_PROCESSORS = [
  'dmarcian.com',
  'dmarc-report.com',
  'valimail.com',
  'vali.email',
  'agari.com',
  'ondmarc.com',
  'redsift.cloud',
  'easydmarc.us',
  'easydmarc.eu',
  'easydmarc.com',
  'uriports.com',
  'postmarkapp.com',
  'dmarcanalyzer.com',
  'powerdmarc.com',
  'dmarc-reports.cloudflare.net',
  'mailhardener.com',
  'fraudmarc.com',
  'sendmarc.com',
  'emaildefense.proofpoint.com',
  'glockapps.com',
  'dmarcly.com',
  'dmarcdigests.com',
  'mimecastdmarc.com',
  'mxtoolbox.com',
  'barracudanetworks.com',
]

const SPF_SENDERS: [RegExp, string][] = [
  [/_spf\.google\.com/i, 'Google'],
  [/spf\.protection\.outlook\.com/i, 'Microsoft 365'],
  [/secureserver\.net/i, 'GoDaddy'],
  [/ppe-hosted\.com|pphosted\.com/i, 'Proofpoint'],
  [/bullhornmail\.com/i, 'Bullhorn'],
  [/sendgrid\.net/i, 'SendGrid'],
  [/mailgun\.org/i, 'Mailgun'],
  [/amazonses\.com/i, 'Amazon SES'],
  [/zoho\.(com|eu)/i, 'Zoho'],
  [/mcsv\.net|mailchimp/i, 'Mailchimp'],
  [/mandrillapp\.com/i, 'Mandrill'],
  [/_spf\.salesforce\.com|exacttarget/i, 'Salesforce'],
  [/hubspotemail\.net|hubspot/i, 'HubSpot'],
  [/sparkpostmail\.com/i, 'SparkPost'],
  [/mimecast/i, 'Mimecast'],
  [/zendesk\.com/i, 'Zendesk'],
  [/mailjet\.com/i, 'Mailjet'],
  [/sendinblue\.com|brevo/i, 'Brevo'],
  [/smartlead|instantly/i, 'Sequencer'],
]

// ------------------------------------------------------------------
// Pure helpers (exported for tests)
// ------------------------------------------------------------------

export const normalizeDomain = (value: string): string | null => {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '')
    .replace(/\.$/, '')
  if (
    !/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
      cleaned,
    )
  ) {
    return null
  }
  return cleaned
}

export const reverseIpv4 = (ip: string) => ip.split('.').reverse().join('.')

const isIpv4 = (value: string) =>
  /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(value)

export const zoneQueryHost = (
  zone: AuditZoneDef,
  query: string,
  keys: DomainAuditDeps['keys'],
) =>
  zone.host
    .replace('{q}', query)
    .replace('{dqs}', keys.spamhausDqs ?? '')
    .replace('{abusix}', keys.abusix ?? '')

/**
 * What one blocklist answer means.
 *
 * - NXDOMAIN / NODATA: not listed.
 * - 127.255.255.x: Spamhaus's error range (bad key, over quota) — no answer.
 * - 127.0.0.1 from a *domain* list: URIBL/SURBL's "query refused". On an IP
 *   list it is an ordinary code, so the rule is scoped to domain zones.
 * - Anything outside 127/8: a wildcarding resolver or hijack — no answer.
 */
export const interpretDnsblAnswer = (
  zone: Pick<AuditZoneDef, 'targetType'>,
  answer: DnsAnswer<string[]>,
): { status: DomainAuditLookupStatus; response: string | null } => {
  if (!answer.ok) {
    return answer.error === 'NXDOMAIN' || answer.error === 'NODATA'
      ? { status: 'clean', response: null }
      : { status: 'unavailable', response: null }
  }
  const addresses = answer.value
  if (addresses.length === 0) return { status: 'clean', response: null }
  if (addresses.some((a) => a.startsWith('127.255.255.'))) {
    return { status: 'unavailable', response: null }
  }
  if (zone.targetType === 'domain' && addresses.includes('127.0.0.1')) {
    return { status: 'unavailable', response: null }
  }
  if (addresses.some((a) => !a.startsWith('127.'))) {
    return { status: 'unavailable', response: null }
  }
  return { status: 'listed', response: [...addresses].sort()[0] }
}

export const detectMailHost = (mxHosts: string[]): DomainAuditMailHost => {
  if (mxHosts.length === 0 || mxHosts.every((h) => h === '' || h === '.')) {
    return 'none'
  }
  const all = mxHosts.join(' ')
  if (/google\.com|googlemail\.com/.test(all)) return 'google'
  if (/mail\.protection\.outlook\.com|outlook\.com/.test(all))
    return 'microsoft'
  if (/ppe-hosted\.com|pphosted\.com/.test(all)) return 'proofpoint'
  if (/mimecast/.test(all)) return 'mimecast'
  if (/zoho\.(com|eu|in)/.test(all)) return 'zoho'
  return 'other'
}

export const parseSpf = (records: string[]) => {
  const spf = records.filter((r) => /^v=spf1(\s|$)/i.test(r.trim()))
  const record = spf.length === 1 ? spf[0] : null
  const all = record?.match(/(^|\s)([+~?-]?)all(\s|$)/i)
  const allQualifier = all
    ? (((all[2] === '' ? '+' : all[2]) + 'all') as
        | '+all'
        | '-all'
        | '~all'
        | '?all')
    : null
  const senders = new Set<string>()
  for (const [pattern, name] of SPF_SENDERS) {
    if (record && pattern.test(record)) senders.add(name)
  }
  const ip4 = [...(record?.matchAll(/ip4:([\d.]+)(\/(\d+))?/gi) ?? [])]
    // A network range cannot be checked as one address; only single hosts are.
    .filter((m) => !m[3] || m[3] === '32')
    .map((m) => m[1])
    .filter(isIpv4)
  return {
    record: record ?? (spf.length > 1 ? spf.join(' | ') : null),
    multiple: spf.length > 1,
    allQualifier,
    senders: [...senders],
    ip4,
  }
}

export const parseDmarcTags = (record: string): Record<string, string> =>
  Object.fromEntries(
    record
      .split(';')
      .map((part) => part.split('='))
      .filter(([k, v]) => k?.trim() && v !== undefined)
      .map(([k, ...v]) => [k.trim().toLowerCase(), v.join('=').trim()]),
  )

const registrableSuffixOf = (domain: string) =>
  domain.split('.').slice(-2).join('.')

export const externalReportDomains = (
  reportAddresses: string[],
  domain: string,
  auditedDomains: Set<string>,
): string[] => {
  const external = new Set<string>()
  for (const address of reportAddresses) {
    const host = address
      .split('@')[1]
      ?.toLowerCase()
      .replace(/[!\s].*$/, '')
    if (!host) continue
    const own =
      host === domain ||
      host.endsWith(`.${domain}`) ||
      auditedDomains.has(host) ||
      auditedDomains.has(registrableSuffixOf(host))
    const processor = DMARC_PROCESSORS.some(
      (p) => host === p || host.endsWith(`.${p}`),
    )
    if (!own && !processor) external.add(host)
  }
  return [...external]
}

const daysBetween = (a: Date, b: Date) =>
  Math.floor((b.getTime() - a.getTime()) / 86_400_000)

// ------------------------------------------------------------------
// Engine
// ------------------------------------------------------------------

const createLimiter = (concurrency: number) => {
  let active = 0
  const queue: (() => void)[] = []
  const next = () => {
    if (active >= concurrency) return
    const run = queue.shift()
    if (run) {
      active += 1
      run()
    }
  }
  return <T>(task: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      queue.push(() =>
        task()
          .then(resolve, reject)
          .finally(() => {
            active -= 1
            next()
          }),
      )
      next()
    })
}

/**
 * Failures that say nothing about the record. A timeout is not "no SPF record",
 * and treating it as one is how an audit run on a busy resolver reported a
 * p=reject domain as having no DMARC at all.
 */
const TRANSIENT: ReadonlySet<DnsFailure> = new Set([
  'TIMEOUT',
  'SERVFAIL',
  'REFUSED',
  'ERROR',
])

export const isTransient = (answer: DnsAnswer<unknown>) =>
  !answer.ok && TRANSIENT.has(answer.error)

type ZoneRuntime = {
  def: AuditZoneDef
  tier: 1 | 2 | 3
  resolver: DnsLookup | null
  availability: DomainAuditZone['availability']
  unavailableReason: string | null
}

type Lookup = { status: DomainAuditLookupStatus; response: string | null }

export async function runDomainAudit(
  input: { domains: string[]; preparedFor?: string | null; preparedBy: string },
  deps: DomainAuditDeps,
): Promise<DomainAuditReport> {
  const startedAt = Date.now()
  const limit = createLimiter(deps.concurrency ?? 16)
  const domains = [
    ...new Set(
      input.domains.map(normalizeDomain).filter((d): d is string => Boolean(d)),
    ),
  ]
  const auditedSet = new Set(domains)

  // Transient failures are retried, releasing the concurrency slot between
  // attempts so one slow zone cannot stall the queue.
  const retryDelayMs = deps.retryDelayMs ?? 400
  const query = async <T>(
    task: () => Promise<DnsAnswer<T>>,
  ): Promise<DnsAnswer<T>> => {
    let answer = await limit(task)
    for (let attempt = 1; attempt <= 2 && isTransient(answer); attempt++) {
      await new Promise((r) => setTimeout(r, retryDelayMs * attempt))
      answer = await limit(task)
    }
    return answer
  }

  // Memoised so shared MX hosts and SPF includes are resolved once per audit.
  const memo = new Map<string, Promise<unknown>>()
  const cached = <T>(
    key: string,
    task: () => Promise<DnsAnswer<T>>,
  ): Promise<DnsAnswer<T>> => {
    if (!memo.has(key)) memo.set(key, query(task))
    return memo.get(key) as Promise<DnsAnswer<T>>
  }
  const dns = {
    a: (n: string) => cached(`a:${n}`, () => deps.dns.a(n)),
    ns: (n: string) => cached(`ns:${n}`, () => deps.dns.ns(n)),
    mx: (n: string) => cached(`mx:${n}`, () => deps.dns.mx(n)),
    txt: (n: string) => cached(`txt:${n}`, () => deps.dns.txt(n)),
    cname: (n: string) => cached(`cname:${n}`, () => deps.dns.cname(n)),
    ptr: (n: string) => cached(`ptr:${n}`, () => deps.dns.ptr(n)),
  }
  const values = <T>(answer: DnsAnswer<T[]>): T[] =>
    answer.ok ? answer.value : []

  // 1. Establish which blocklists can answer us, before asking them anything.
  const zones = await prepareZones(deps, limit)

  // 2. Collect DNS and registration for every domain.
  const collected = await Promise.all(
    domains.map((domain) =>
      collectDomain(domain, dns, values, deps, auditedSet),
    ),
  )

  // 3. The IPs worth checking: web, inbound mail, and single-host SPF entries.
  const ipUsage = new Map<string, DomainAuditIp['usedBy']>()
  const addIp = (ip: string, entry: DomainAuditIp['usedBy'][number]) => {
    if (!isIpv4(ip)) return
    const list = ipUsage.get(ip) ?? []
    if (
      !list.some(
        (e) =>
          e.domain === entry.domain &&
          e.role === entry.role &&
          e.via === entry.via,
      )
    ) {
      list.push(entry)
    }
    ipUsage.set(ip, list)
  }
  for (const c of collected) {
    for (const ip of c.domain.webIps)
      addIp(ip, { domain: c.domain.domain, role: 'web', via: c.domain.domain })
    for (const mx of c.mxIps)
      addIp(mx.ip, { domain: c.domain.domain, role: 'mx', via: mx.host })
    for (const ip of c.spfIps)
      addIp(ip, { domain: c.domain.domain, role: 'spf', via: 'SPF ip4' })
  }

  // 4. Blocklists.
  const check = (zone: ZoneRuntime, target: string): Promise<Lookup> => {
    if (!zone.resolver)
      return Promise.resolve({ status: 'unavailable', response: null })
    const host = zoneQueryHost(zone.def, target, deps.keys)
    const resolver = zone.resolver
    return query(() => resolver.a(host)).then((answer) =>
      interpretDnsblAnswer(zone.def, answer),
    )
  }
  const domainZones = zones.filter((z) => z.def.targetType === 'domain')
  const ipZones = zones.filter((z) => z.def.targetType === 'ip')
  const zoneTally = new Map<
    string,
    { checked: number; listed: number; unavailable: number }
  >(zones.map((z) => [z.def.name, { checked: 0, listed: 0, unavailable: 0 }]))
  const tally = (zone: ZoneRuntime, result: Lookup) => {
    const t = zoneTally.get(zone.def.name)!
    t.checked += 1
    if (result.status === 'listed') t.listed += 1
    if (result.status === 'unavailable') t.unavailable += 1
  }
  const toListing = (
    zone: ZoneRuntime,
    target: string,
    response: string,
  ): DomainAuditListing => ({
    zone: zone.def.name,
    response,
    tier: zone.tier,
    delistUrl: resolveDelistUrl(RBL_ZONES_BY_NAME.get(zone.def.name), target),
  })

  await Promise.all(
    collected.map(async (c) => {
      const results = await Promise.all(
        domainZones.map((z) => check(z, c.domain.domain)),
      )
      results.forEach((result, i) => {
        const zone = domainZones[i]
        tally(zone, result)
        if (result.status === 'listed')
          c.domain.listings.push(
            toListing(zone, c.domain.domain, result.response!),
          )
        if (result.status === 'unavailable')
          c.domain.unavailableZones.push(zone.def.name)
      })
    }),
  )

  const ips: DomainAuditIp[] = await Promise.all(
    [...ipUsage.entries()].map(async ([ip, usedBy]) => {
      const [ptr, results] = await Promise.all([
        dns.ptr(ip),
        Promise.all(ipZones.map((z) => check(z, reverseIpv4(ip)))),
      ])
      const listings: DomainAuditListing[] = []
      const unavailableZones: string[] = []
      results.forEach((result, i) => {
        tally(ipZones[i], result)
        if (result.status === 'listed')
          listings.push(toListing(ipZones[i], ip, result.response!))
        if (result.status === 'unavailable')
          unavailableZones.push(ipZones[i].def.name)
      })
      return {
        ip,
        ptr: values(ptr)[0]?.replace(/\.$/, '').toLowerCase() ?? null,
        roles: [...new Set(usedBy.map((u) => u.role))] as DomainAuditIpRole[],
        usedBy,
        listings,
        unavailableZones,
      }
    }),
  )
  ips.sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true }))

  // 5. Judgement.
  const now = deps.now()
  const findings = buildFindings(
    collected.map((c) => c.domain),
    ips,
    now,
  )
  for (const c of collected) c.domain.status = domainStatus(c.domain, findings)

  const statusOrder = { listed: 0, action: 1, incomplete: 2, healthy: 3 }
  const auditedDomains = collected
    .map((c) => c.domain)
    .sort(
      (a, b) =>
        statusOrder[a.status] - statusOrder[b.status] ||
        a.mailHost.localeCompare(b.mailHost) ||
        a.domain.localeCompare(b.domain),
    )

  const zoneReport: DomainAuditZone[] = zones.map((z) => ({
    name: z.def.name,
    targetType: z.def.targetType,
    tier: z.tier,
    description: z.def.description,
    availability: z.availability,
    unavailableReason: z.unavailableReason,
    ...zoneTally.get(z.def.name)!,
  }))

  return {
    generatedAt: now.toISOString(),
    preparedFor: input.preparedFor?.trim() || null,
    preparedBy: input.preparedBy,
    durationMs: Date.now() - startedAt,
    summary: summarizeAudit(auditedDomains, ips, zoneReport),
    findings,
    domains: auditedDomains,
    ips,
    zones: zoneReport,
    dkimSelectorsChecked: DKIM_SELECTORS.length,
  }
}

/**
 * Decide, per zone, which resolver can answer it — or that none can.
 *
 * A zone with a test entry must list it through the chosen resolver. When the
 * normal resolver fails a family, that family's own nameservers are tried; a
 * family that fails both is unavailable, and every lookup against it is
 * reported as unavailable rather than guessed at.
 */
async function prepareZones(
  deps: DomainAuditDeps,
  limit: <T>(task: () => Promise<T>) => Promise<T>,
): Promise<ZoneRuntime[]> {
  const probeOk = async (resolver: DnsLookup, zone: AuditZoneDef) =>
    zone.probe === null ||
    interpretDnsblAnswer(
      zone,
      await limit(() =>
        resolver.a(zoneQueryHost(zone, zone.probe!, deps.keys)),
      ),
    ).status === 'listed'

  const fallbackCache = new Map<BlocklistFamily, Promise<DnsLookup[]>>()
  const fallbacks = (family: BlocklistFamily) => {
    if (!fallbackCache.has(family)) {
      fallbackCache.set(
        family,
        deps.fallbackResolvers(family).catch(() => []),
      )
    }
    return fallbackCache.get(family)!
  }

  return Promise.all(
    AUDIT_ZONES.map(async (def): Promise<ZoneRuntime> => {
      const tier = (RBL_ZONES_BY_NAME.get(def.name)?.severityTier ?? 3) as
        | 1
        | 2
        | 3
      const base = { def, tier }
      if (def.family === 'spamhaus' && !deps.keys.spamhausDqs) {
        return {
          ...base,
          resolver: null,
          availability: 'unavailable',
          unavailableReason: 'Spamhaus access key not configured',
        }
      }
      if (def.family === 'abusix' && !deps.keys.abusix) {
        return {
          ...base,
          resolver: null,
          availability: 'unavailable',
          unavailableReason: 'Abusix access key not configured',
        }
      }
      if (def.probe === null) {
        return {
          ...base,
          resolver: deps.dns,
          availability: 'unverified',
          unavailableReason: null,
        }
      }
      if (await probeOk(deps.dns, def)) {
        return {
          ...base,
          resolver: deps.dns,
          availability: 'verified',
          unavailableReason: null,
        }
      }
      for (const resolver of await fallbacks(def.family)) {
        if (await probeOk(resolver, def)) {
          return {
            ...base,
            resolver,
            availability: 'verified',
            unavailableReason: null,
          }
        }
      }
      return {
        ...base,
        resolver: null,
        availability: 'unavailable',
        unavailableReason: 'Did not answer its own test entry',
      }
    }),
  )
}

async function collectDomain(
  domain: string,
  dns: {
    a: (n: string) => Promise<DnsAnswer<string[]>>
    ns: (n: string) => Promise<DnsAnswer<string[]>>
    mx: (
      n: string,
    ) => Promise<DnsAnswer<{ exchange: string; priority: number }[]>>
    txt: (n: string) => Promise<DnsAnswer<string[]>>
    cname: (n: string) => Promise<DnsAnswer<string[]>>
  },
  values: <T>(answer: DnsAnswer<T[]>) => T[],
  deps: DomainAuditDeps,
  auditedSet: Set<string>,
) {
  const [
    ns,
    a,
    mx,
    apexTxt,
    dmarcTxt,
    mtaSts,
    tlsRpt,
    bimi,
    registration,
    dkim,
  ] = await Promise.all([
    dns.ns(domain),
    dns.a(domain),
    dns.mx(domain),
    dns.txt(domain),
    dns.txt(`_dmarc.${domain}`),
    dns.txt(`_mta-sts.${domain}`),
    dns.txt(`_smtp._tls.${domain}`),
    dns.txt(`default._bimi.${domain}`),
    deps.registration(domain).catch(() => null),
    Promise.all(DKIM_SELECTORS.map((s) => collectDkim(domain, s, dns))),
  ])

  const dkimKeys = dkim
    .map((d) => d.key)
    .filter((k): k is DomainAuditDkimKey => k !== null)
  const incompleteChecks: DomainAuditCheck[] = []
  if (isTransient(ns)) incompleteChecks.push('nameservers')
  if (isTransient(mx)) incompleteChecks.push('mx')
  if (isTransient(apexTxt)) incompleteChecks.push('spf')
  if (isTransient(dmarcTxt)) incompleteChecks.push('dmarc')
  // A found key settles DKIM regardless of the selectors that timed out.
  if (dkimKeys.length === 0 && dkim.some((d) => d.transient))
    incompleteChecks.push('dkim')

  const resolves = !(
    !ns.ok &&
    ns.error === 'NXDOMAIN' &&
    !a.ok &&
    a.error === 'NXDOMAIN'
  )
  const mxRecords = values(mx)
    .map((r) => ({
      host: r.exchange.replace(/\.$/, '').toLowerCase(),
      priority: r.priority,
    }))
    .sort((x, y) => x.priority - y.priority)
  const mxIps = (
    await Promise.all(
      mxRecords
        .filter((m) => m.host && m.host !== '.')
        .map(async (m) =>
          values(await dns.a(m.host)).map((ip) => ({ ip, host: m.host })),
        ),
    )
  ).flat()

  const spf = parseSpf(values(apexTxt))
  const dmarcRecord =
    values(dmarcTxt).find((r) => /^v=DMARC1/i.test(r.trim())) ?? null
  const tags = dmarcRecord ? parseDmarcTags(dmarcRecord) : {}
  const policy = ['none', 'quarantine', 'reject'].includes(
    tags.p?.toLowerCase(),
  )
    ? (tags.p.toLowerCase() as 'none' | 'quarantine' | 'reject')
    : null
  const reportAddresses = (tags.rua ?? '')
    .split(',')
    .map((s) => s.trim().replace(/^mailto:/i, ''))
    .filter(Boolean)

  const result: DomainAuditDomain = {
    domain,
    resolves,
    nameservers: values(ns)
      .map((n) => n.replace(/\.$/, '').toLowerCase())
      .sort(),
    mailHost: isTransient(mx)
      ? 'unknown'
      : detectMailHost(mxRecords.map((m) => m.host)),
    mx: mxRecords,
    webIps: values(a).filter(isIpv4).sort(),
    spf: {
      record: spf.record,
      multiple: spf.multiple,
      allQualifier: spf.allQualifier,
      senders: spf.senders,
    },
    dmarc: {
      record: dmarcRecord,
      policy,
      subdomainPolicy: tags.sp ?? null,
      pct:
        tags.pct !== undefined && !Number.isNaN(Number(tags.pct))
          ? Number(tags.pct)
          : null,
      reportAddresses,
      externalReportDomains: externalReportDomains(
        reportAddresses,
        domain,
        auditedSet,
      ),
      strayApexRecord: values(apexTxt).some((r) => /^v=DMARC1/i.test(r.trim())),
    },
    dkim: dkimKeys,
    mtaSts: values(mtaSts).some((r) => /v=STSv1/i.test(r)),
    tlsRpt: values(tlsRpt).some((r) => /v=TLSRPTv1/i.test(r)),
    bimi: values(bimi).some((r) => /v=BIMI1/i.test(r)),
    registration,
    listings: [],
    unavailableZones: [],
    incompleteChecks,
    status: 'healthy',
  }

  return { domain: result, mxIps, spfIps: spf.ip4 }
}

/**
 * Microsoft 365 publishes DKIM as CNAMEs at these two selectors, and the
 * CNAME exists before DKIM is switched on. Only here is a CNAME with no key
 * behind it worth reporting; everywhere else the TXT answer is enough.
 */
const CNAME_SELECTORS = new Set(['selector1', 'selector2'])

async function collectDkim(
  domain: string,
  selector: string,
  dns: {
    txt: (n: string) => Promise<DnsAnswer<string[]>>
    cname: (n: string) => Promise<DnsAnswer<string[]>>
  },
): Promise<{ key: DomainAuditDkimKey | null; transient: boolean }> {
  const name = `${selector}._domainkey.${domain}`
  const [txt, cname] = await Promise.all([
    dns.txt(name),
    CNAME_SELECTORS.has(selector) ? dns.cname(name) : Promise.resolve(null),
  ])
  const transient = isTransient(txt)
  const cnameTarget = cname?.ok
    ? (cname.value[0]?.replace(/\.$/, '').toLowerCase() ?? null)
    : null
  const record = (txt.ok ? txt.value : []).find(
    (r) => /(^|;)\s*p=/i.test(r) || /v=DKIM1/i.test(r),
  )

  if (!record) {
    return {
      key: cnameTarget
        ? {
            selector,
            bits: null,
            parseable: false,
            cnameTarget,
            revoked: false,
          }
        : null,
      transient,
    }
  }
  const key =
    record.match(/(?:^|;)\s*p=([A-Za-z0-9+/=\s]*)/i)?.[1]?.replace(/\s/g, '') ??
    ''
  const keyType = record.match(/(?:^|;)\s*k=([a-z0-9]+)/i)?.[1] ?? 'rsa'
  if (!key) {
    return {
      key: {
        selector,
        bits: null,
        parseable: false,
        cnameTarget,
        revoked: true,
      },
      transient,
    }
  }
  const bits = dkimKeyBits(key, keyType)
  return {
    key: {
      selector,
      bits,
      parseable: bits !== null || isParseableDkimKey(key),
      cnameTarget,
      revoked: false,
    },
    transient,
  }
}

const isMailIp = (ip: DomainAuditIp) =>
  ip.roles.includes('mx') || ip.roles.includes('spf')

/**
 * The headline numbers. Each one counts exactly what the findings act on, so a
 * tile can never show a problem the report then never explains: a tier-3
 * listing on a mail server, or a missing DMARC record on a domain with no MX,
 * is reported, but it is not what these tiles count.
 */
export function summarizeAudit(
  domains: DomainAuditDomain[],
  ips: DomainAuditIp[],
  zones: DomainAuditZone[],
): DomainAuditReport['summary'] {
  const dblAnswered =
    zones.some(
      (z) => z.name === 'Spamhaus DBL' && z.availability !== 'unavailable',
    ) && !domains.some((d) => d.unavailableZones.includes('Spamhaus DBL'))
  const mailIps = ips.filter(isMailIp)
  return {
    domains: domains.length,
    domainsListed: domains.filter((d) => d.listings.length > 0).length,
    domainsOnSpamhausDbl: dblAnswered
      ? domains.filter((d) => d.listings.some((l) => l.zone === 'Spamhaus DBL'))
          .length
      : null,
    mailIps: mailIps.length,
    mailIpsListed: mailIps.filter((ip) => ip.listings.some((l) => l.tier <= 2))
      .length,
    ipsChecked: ips.length,
    domainsWithoutDkim: domains.filter(
      (d) =>
        d.resolves &&
        d.mailHost !== 'none' &&
        !hasWorkingDkim(d) &&
        !d.incompleteChecks.includes('dkim'),
    ).length,
    domainsWithoutDmarc: domains.filter(
      (d) =>
        d.resolves &&
        d.mailHost !== 'none' &&
        !d.dmarc.record &&
        !d.incompleteChecks.includes('dmarc'),
    ).length,
    domainZonesChecked: zones.filter(
      (z) => z.targetType === 'domain' && z.availability !== 'unavailable',
    ).length,
    ipZonesChecked: zones.filter(
      (z) => z.targetType === 'ip' && z.availability !== 'unavailable',
    ).length,
  }
}

const hasWorkingDkim = (d: DomainAuditDomain) =>
  d.dkim.some((k) => k.parseable && !k.revoked)

const hasBrokenDkim = (d: DomainAuditDomain) =>
  d.dkim.some((k) => !k.parseable && !k.revoked && !k.cnameTarget)

// ------------------------------------------------------------------
// Findings
// ------------------------------------------------------------------

const MAIL_HOST_LABEL: Record<DomainAuditMailHost, string> = {
  google: 'Google Workspace',
  microsoft: 'Microsoft 365',
  proofpoint: 'Proofpoint',
  mimecast: 'Mimecast',
  zoho: 'Zoho',
  other: 'Other',
  none: 'None',
  unknown: 'Unknown',
}
export const mailHostLabel = (h: DomainAuditMailHost) => MAIL_HOST_LABEL[h]

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`

export function buildFindings(
  domains: DomainAuditDomain[],
  ips: DomainAuditIp[],
  now: Date,
): DomainAuditFinding[] {
  const findings: DomainAuditFinding[] = []
  const live = domains.filter((d) => d.resolves)
  const add = (f: DomainAuditFinding) => {
    if (f.domains.length > 0) findings.push(f)
  }

  // --- domains that are not working at all ---
  add({
    id: 'not-resolving',
    severity: 'critical',
    title: 'Domains that do not resolve',
    detail:
      'These domains return no DNS at all, so any mail sent from them fails and replies cannot be delivered. Check that the domain is registered, paid for, and pointed at working nameservers.',
    domains: domains.filter((d) => !d.resolves).map((d) => d.domain),
  })
  add({
    id: 'registry-hold',
    severity: 'critical',
    title: 'Domains on hold at the registry',
    detail:
      'A hold status removes the domain from DNS entirely. It is usually caused by a failed renewal payment or an unverified registrant email; the registrar can lift it.',
    domains: domains
      .filter((d) => d.registration?.statuses.some((s) => /hold/i.test(s)))
      .map((d) => d.domain),
  })

  // --- blocklist listings, one finding per zone ---
  const byZone = new Map<
    string,
    { listing: DomainAuditListing; domains: string[] }
  >()
  for (const d of domains) {
    for (const l of d.listings) {
      const entry = byZone.get(l.zone) ?? { listing: l, domains: [] }
      entry.domains.push(d.domain)
      byZone.set(l.zone, entry)
    }
  }
  for (const [zone, { listing, domains: listed }] of [...byZone.entries()].sort(
    (a, b) =>
      a[1].listing.tier - b[1].listing.tier ||
      b[1].domains.length - a[1].domains.length,
  )) {
    const tierText =
      listing.tier === 1
        ? 'This list is used directly by major mailbox providers or corporate mail filters, so mail that mentions or comes from these domains is likely being blocked or sent to spam.'
        : listing.tier === 2
          ? 'Some receiving mail filters use this list, so it can push mail from these domains toward spam.'
          : 'This is a minor list that the major mailbox providers do not use, so its impact on delivery is small.'
    add({
      id: `domain-listed-${zone}`,
      severity: listing.tier === 3 ? 'advisory' : 'critical',
      title: `${plural(listed.length, 'domain')} listed on ${zone}`,
      detail: `${tierText} Find and stop whatever is generating the reports before requesting removal: a request filed while the problem continues is usually rejected.${listing.delistUrl ? " Removal is requested through the list operator's website, by a person rather than a script." : ''}`,
      domains: listed.sort(),
    })
  }

  // --- IP listings: mail servers matter, websites do not ---
  const mailIpListings = ips.filter(
    (ip) =>
      (ip.roles.includes('mx') || ip.roles.includes('spf')) &&
      ip.listings.some((l) => l.tier <= 2),
  )
  for (const ip of mailIpListings) {
    const zones = ip.listings.filter((l) => l.tier <= 2).map((l) => l.zone)
    add({
      id: `mail-ip-listed-${ip.ip}`,
      severity: ip.listings.some((l) => l.tier === 1) ? 'critical' : 'warning',
      title: `Mail server ${ip.ip} is listed on ${zones.join(', ')}`,
      detail: `This address handles mail for these domains${ip.ptr ? ` (${ip.ptr})` : ''}. If it is a server you control, find the source of the abuse before requesting removal; if it belongs to your email provider, raise it with them.`,
      domains: [...new Set(ip.usedBy.map((u) => u.domain))].sort(),
    })
  }

  // --- authentication ---
  add({
    id: 'spf-multiple',
    severity: 'critical',
    title: 'More than one SPF record',
    detail:
      'Publishing two SPF records is a permanent error: receivers treat SPF as failed for every message. Merge them into a single record.',
    domains: live.filter((d) => d.spf.multiple).map((d) => d.domain),
  })
  add({
    id: 'spf-permissive',
    severity: 'critical',
    title: 'SPF allows anyone to send',
    detail:
      'An SPF record ending in +all authorises every server on the internet to send as the domain. End it with ~all or -all instead.',
    domains: live
      .filter((d) => d.spf.allQualifier === '+all')
      .map((d) => d.domain),
  })
  add({
    id: 'dmarc-missing',
    severity: 'critical',
    title: 'No DMARC record',
    detail:
      'Gmail and Yahoo require DMARC from bulk senders, and without it anyone can send mail that claims to come from the domain. Publish at least v=DMARC1; p=none with a reporting address, then tighten it.',
    domains: live
      .filter(
        (d) =>
          !d.dmarc.record &&
          d.mailHost !== 'none' &&
          !d.incompleteChecks.includes('dmarc'),
      )
      .map((d) => d.domain),
  })
  add({
    id: 'dkim-broken',
    severity: 'critical',
    title: 'DKIM key published but unusable',
    detail:
      'A DKIM key is published that cannot be parsed, usually because it was cut off when added to DNS. Every signature made with it fails, which receivers read as spoofing. Republish the full key.',
    domains: live.filter(hasBrokenDkim).map((d) => d.domain),
  })
  add({
    id: 'spf-missing',
    severity: 'warning',
    title: 'No SPF record',
    detail:
      'Without SPF, receivers cannot tell which servers may send for the domain. Publish one that lists your mail provider; a domain that sends no mail should publish v=spf1 -all.',
    domains: live
      .filter((d) => !d.spf.record && !d.incompleteChecks.includes('spf'))
      .map((d) => d.domain),
  })
  add({
    id: 'dmarc-external-reports',
    severity: 'warning',
    title: 'DMARC reports go to an outside address',
    detail: `DMARC aggregate reports describe every server sending as the domain. These domains send them to ${[
      ...new Set(live.flatMap((d) => d.dmarc.externalReportDomains)),
    ].join(
      ', ',
    )}, which is not part of this organization or a known reporting service. Point the rua tag at an address you control.`,
    domains: live
      .filter((d) => d.dmarc.externalReportDomains.length > 0)
      .map((d) => d.domain),
  })

  // A domain whose only key is truncated is already reported as broken; that
  // is the more precise diagnosis, so it is not repeated here.
  const noDkim = live.filter(
    (d) =>
      d.mailHost !== 'none' &&
      !hasWorkingDkim(d) &&
      !hasBrokenDkim(d) &&
      !d.incompleteChecks.includes('dkim'),
  )
  const microsoftNoDkim = noDkim.some((d) => d.mailHost === 'microsoft')
  add({
    id: 'dkim-missing',
    severity: 'warning',
    title: 'No DKIM signing key found',
    detail: `We found no working DKIM key on these domains, so DMARC depends on SPF alone and forwarded mail fails authentication.${
      microsoftNoDkim
        ? ' In Microsoft 365, custom-domain DKIM is off by default: until it is enabled Microsoft signs as your onmicrosoft.com tenant. Enable it in the Microsoft Defender portal (Email authentication, DKIM) and publish the two CNAME records it gives you.'
        : ' Enable DKIM signing in your mail provider and publish the key it gives you.'
    }`,
    domains: noDkim.map((d) => d.domain),
  })

  // --- registration ---
  const expiringIn = (d: DomainAuditDomain) =>
    d.registration?.expiresAt
      ? daysBetween(now, new Date(d.registration.expiresAt))
      : null
  // Soonest first, and summarised by date: a client renewing 30 domains needs
  // the deadline, not the same sentence 30 times.
  const expiringWithin = (min: number, max: number) =>
    domains
      .map((d) => ({ d, days: expiringIn(d) }))
      .filter(
        (x): x is { d: DomainAuditDomain; days: number } =>
          x.days !== null && x.days > min && x.days <= max,
      )
      .sort((a, b) => a.days - b.days || a.d.domain.localeCompare(b.d.domain))
  const byDate = (list: { d: DomainAuditDomain; days: number }[]) => {
    const groups = new Map<string, { count: number; days: number }>()
    for (const { d, days } of list) {
      const date = d.registration!.expiresAt!.slice(0, 10)
      const g = groups.get(date) ?? { count: 0, days }
      g.count += 1
      groups.set(date, g)
    }
    return [...groups.entries()]
      .map(([date, g]) =>
        list.length === 1
          ? `${list[0].d.domain} expires on ${date}, in ${plural(g.days, 'day')}.`
          : `${g.count} on ${date} (${g.days <= 0 ? 'already expired' : `in ${plural(g.days, 'day')}`})`,
      )
      .join(', ')
  }

  const urgent = expiringWithin(-Infinity, 30)
  add({
    id: 'expiring-soon',
    severity: 'critical',
    title: `${plural(urgent.length, 'domain')} ${urgent.length === 1 ? 'expires' : 'expire'} within 30 days`,
    detail: `${urgent.length > 1 ? `Expiring: ${byDate(urgent)}. ` : urgent.length === 1 ? `${byDate(urgent)} ` : ''}When a domain lapses, its DNS stops working and all its mail fails. Renew these now and confirm auto-renew has a valid payment method.`,
    domains: urgent.map((x) => x.d.domain),
  })
  const soon = expiringWithin(30, 90)
  add({
    id: 'expiring',
    severity: 'warning',
    title: `Renew ${soon.length === 1 ? soon[0].d.domain : `${soon.length} domains`} within 90 days`,
    detail: soon.length > 1 ? `Expiring: ${byDate(soon)}.` : byDate(soon),
    domains: soon.map((x) => x.d.domain),
  })

  // --- tightening ---
  add({
    id: 'spf-neutral',
    severity: 'advisory',
    title: 'SPF ends in ?all',
    detail:
      '?all tells receivers nothing about unauthorised senders. Use ~all or -all.',
    domains: live
      .filter((d) => d.spf.allQualifier === '?all')
      .map((d) => d.domain),
  })
  add({
    id: 'dmarc-stray-apex',
    severity: 'advisory',
    title: 'DMARC record published in the wrong place',
    detail:
      'A v=DMARC1 record sits at the root of the domain, where receivers ignore it. DMARC is read only from _dmarc.<domain>; delete the stray record so nobody edits the wrong one.',
    domains: live.filter((d) => d.dmarc.strayApexRecord).map((d) => d.domain),
  })
  const pNone = live.filter((d) => d.dmarc.policy === 'none')
  add({
    id: 'dmarc-monitoring-only',
    severity: 'advisory',
    title: 'Move DMARC beyond monitoring',
    detail: `${plural(pNone.length, 'domain')} ${pNone.length === 1 ? 'publishes' : 'publish'} DMARC at p=none, which only monitors and does not protect against spoofing. Once DKIM is signing and the reports look clean, move to p=quarantine and then p=reject.`,
    domains: pNone.map((d) => d.domain),
  })

  // --- informational ---
  const webOnly = ips.filter(
    (ip) => ip.roles.every((r) => r === 'web') && ip.listings.length > 0,
  )
  add({
    id: 'web-ip-listings',
    severity: 'info',
    title: `${plural(webOnly.length, 'website address', 'website addresses')} on a blocklist`,
    detail: `${webOnly.map((ip) => `${ip.ip} (${ip.listings.map((l) => l.zone).join(', ')})`).join('; ')}. These addresses host websites, not mail, so this does not affect delivery.`,
    domains: [
      ...new Set(webOnly.flatMap((ip) => ip.usedBy.map((u) => u.domain))),
    ].sort(),
  })

  const minorMail = ips.filter(
    (ip) =>
      isMailIp(ip) &&
      ip.listings.length > 0 &&
      ip.listings.every((l) => l.tier === 3),
  )
  add({
    id: 'mail-ip-minor-listings',
    severity: 'info',
    title: `${plural(minorMail.length, 'mail server')} on a minor blocklist only`,
    detail: `${minorMail
      .map(
        (ip) =>
          `${ip.ip}${ip.ptr ? ` (${ip.ptr})` : ''} on ${ip.listings.map((l) => l.zone).join(', ')}`,
      )
      .join(
        '; ',
      )}. The major mailbox providers do not use these lists, so no action is needed unless you run the server.`,
    domains: [
      ...new Set(minorMail.flatMap((ip) => ip.usedBy.map((u) => u.domain))),
    ].sort(),
  })

  const order = { critical: 0, warning: 1, advisory: 2, info: 3 }
  return findings.sort((a, b) => order[a.severity] - order[b.severity])
}

export function domainStatus(
  d: DomainAuditDomain,
  findings: DomainAuditFinding[],
): DomainAuditDomain['status'] {
  if (d.listings.some((l) => l.tier <= 2)) return 'listed'
  const actionable = findings.some(
    (f) =>
      (f.severity === 'critical' || f.severity === 'warning') &&
      f.id !== 'web-ip-listings' &&
      f.domains.includes(d.domain),
  )
  if (actionable) return 'action'
  return d.incompleteChecks.length > 0 ? 'incomplete' : 'healthy'
}

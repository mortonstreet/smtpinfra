// ==========================================
// Domain audit
// ==========================================

/**
 * A point-in-time deliverability audit of an arbitrary list of domains —
 * usually a client's, not this organization's inventory.
 *
 * Built to be rendered twice from the same data: on screen, and as the branded
 * PDF handed to the client. Every sentence the PDF prints is derived here or in
 * the findings, so the two can never disagree.
 */

/**
 * `unavailable` is never `clean`. A blocklist that refused the query, timed out,
 * or failed its own test entry did not say the target is unlisted, and a report
 * that counts it as a pass is the failure this whole feature exists to avoid —
 * URIBL answers refused queries with 127.0.0.1, which reads as a listing, and a
 * dead zone answers NXDOMAIN, which reads as clean.
 */
export type DomainAuditLookupStatus = 'listed' | 'clean' | 'unavailable'

export type DomainAuditSeverity = 'critical' | 'warning' | 'advisory' | 'info'

/** `incomplete`: nothing wrong was found, but some checks could not finish. */
export type DomainAuditDomainStatus = 'listed' | 'action' | 'incomplete' | 'healthy'

/** Record lookups that can fail without meaning "absent". */
export type DomainAuditCheck = 'nameservers' | 'mx' | 'spf' | 'dmarc' | 'dkim'

export type DomainAuditMailHost =
  | 'google'
  | 'microsoft'
  | 'proofpoint'
  | 'mimecast'
  | 'zoho'
  | 'other'
  | 'none'
  /** The MX lookup did not answer. */
  | 'unknown'

export interface DomainAuditListing {
  zone: string
  /** The DNSBL answer, e.g. `127.0.0.64`. */
  response: string
  /** 1 = consulted by Gmail/Microsoft/Yahoo, 2 = real signal, 3 = minor. */
  tier: 1 | 2 | 3
  delistUrl: string | null
}

export interface DomainAuditDkimKey {
  selector: string
  /** Modulus length when the key parses; null when it does not. */
  bits: number | null
  /** A published key that cannot be parsed (truncated) fails every signature. */
  parseable: boolean
  /** Delegated by CNAME, e.g. Microsoft 365's `selectorN` records. */
  cnameTarget: string | null
  revoked: boolean
}

export interface DomainAuditRegistration {
  registeredAt: string | null
  expiresAt: string | null
  registrar: string | null
  /** EPP status codes, e.g. `client hold`. */
  statuses: string[]
}

export interface DomainAuditDomain {
  domain: string
  resolves: boolean
  nameservers: string[]
  mailHost: DomainAuditMailHost
  mx: { host: string; priority: number }[]
  webIps: string[]
  spf: {
    record: string | null
    /** Two or more SPF records is a permanent error at every receiver. */
    multiple: boolean
    allQualifier: '+all' | '-all' | '~all' | '?all' | null
    /** Short provider names recognised from the includes. */
    senders: string[]
  }
  dmarc: {
    record: string | null
    policy: 'none' | 'quarantine' | 'reject' | null
    subdomainPolicy: string | null
    pct: number | null
    reportAddresses: string[]
    /** Report addresses outside the audited set and known DMARC processors. */
    externalReportDomains: string[]
    /** A `v=DMARC1` TXT at the apex, where it does nothing. */
    strayApexRecord: boolean
  }
  dkim: DomainAuditDkimKey[]
  mtaSts: boolean
  tlsRpt: boolean
  bimi: boolean
  registration: DomainAuditRegistration | null
  listings: DomainAuditListing[]
  /** Domain blocklists that could not give an answer for this domain. */
  unavailableZones: string[]
  /**
   * Record lookups that timed out or failed even after retries. A check listed
   * here produced no finding either way: a timeout is not a missing record.
   */
  incompleteChecks: DomainAuditCheck[]
  status: DomainAuditDomainStatus
}

export type DomainAuditIpRole = 'web' | 'mx' | 'spf'

export interface DomainAuditIp {
  ip: string
  ptr: string | null
  roles: DomainAuditIpRole[]
  /** Which audited domains this IP belongs to, and how. */
  usedBy: { domain: string; role: DomainAuditIpRole; via: string }[]
  listings: DomainAuditListing[]
  unavailableZones: string[]
}

export interface DomainAuditZone {
  name: string
  targetType: 'ip' | 'domain'
  tier: 1 | 2 | 3
  description: string
  /**
   * `verified` — the zone listed its own test entry, so its clean answers are
   * real. `unverified` — it publishes no test entry, so a clean answer cannot
   * be told apart from a dead zone. `unavailable` — it refused us or failed.
   */
  availability: 'verified' | 'unverified' | 'unavailable'
  unavailableReason: string | null
  checked: number
  listed: number
  unavailable: number
}

export interface DomainAuditFinding {
  id: string
  severity: DomainAuditSeverity
  title: string
  detail: string
  domains: string[]
}

export interface DomainAuditSummary {
  domains: number
  domainsListed: number
  /** Null when the DBL could not be checked, so the tile is not a false zero. */
  domainsOnSpamhausDbl: number | null
  mailIps: number
  mailIpsListed: number
  ipsChecked: number
  domainsWithoutDkim: number
  domainsWithoutDmarc: number
  domainZonesChecked: number
  ipZonesChecked: number
}

export interface DomainAuditReport {
  generatedAt: string
  preparedFor: string | null
  preparedBy: string
  durationMs: number
  summary: DomainAuditSummary
  findings: DomainAuditFinding[]
  domains: DomainAuditDomain[]
  ips: DomainAuditIp[]
  zones: DomainAuditZone[]
  /** Selectors probed for DKIM, printed so "none found" has a denominator. */
  dkimSelectorsChecked: number
}

// ==========================================
// Blacklist Types
// ==========================================

export interface BlacklistStatus {
  provider: string
  /**
   * `null` means the lookup did not answer — not that the target is clean.
   *
   * This was `boolean`, and the error branch returned `false`. An unreachable
   * or rate-limited DNSBL therefore read as "not listed" everywhere
   * downstream, which is the worst possible default: the check most likely to
   * fail is the one against the most heavily queried zone, and a silent
   * `false` there reports a burned IP as healthy.
   *
   * Widening the type is deliberate. It makes the compiler enumerate every
   * consumer rather than leaving the old assumption in place.
   */
  listed: boolean | null
  listType?: string
  listedSince?: Date
  delistUrl?: string
  checkedAt: Date
  dnsbl?: string
  lookupHost?: string
  dnsAnswer?: 'listed' | 'not_listed' | 'error'
  responseAddresses?: string[]
  errorCode?: string
  errorMessage?: string
  queryDurationMs?: number
}

export interface BlacklistProvider {
  name: string
  code: string
  dnsbl: string
  importance: 'critical' | 'high' | 'medium' | 'low'
}

/**
 * SORBS is deliberately absent.
 *
 * Proofpoint shut it down on 2024-06-05 and emptied its DNS zones. A dead zone
 * answers NXDOMAIN for every query, which this code reads as "not listed" — so
 * keeping it meant carrying a source that could only ever contribute a false
 * clean, and a positive contribution to any score built on top of it.
 */
export const BLACKLIST_PROVIDERS: BlacklistProvider[] = [
  {
    name: 'Spamhaus',
    code: 'spamhaus',
    dnsbl: 'zen.spamhaus.org',
    importance: 'critical',
  },
  {
    name: 'Barracuda',
    code: 'barracuda',
    dnsbl: 'b.barracudacentral.org',
    importance: 'high',
  },
  {
    name: 'SpamCop',
    code: 'spamcop',
    dnsbl: 'bl.spamcop.net',
    importance: 'medium',
  },
  {
    name: 'UCEPROTECT',
    code: 'uceprotect',
    dnsbl: 'dnsbl-1.uceprotect.net',
    importance: 'low',
  },
]

// ==========================================
// IP Metrics Types
// ==========================================

export interface IpMetrics {
  totalSent: number
  deliveryRate: number
  bounceRate: number
  complaintRate: number
  avgResponseTime: number
}

// ==========================================
// Authentication Status Types
// ==========================================

export interface AuthenticationStatus {
  spf: {
    valid: boolean
    record?: string
    issues?: string[]
  }
  dkim: {
    valid: boolean
    record?: string
    selector?: string
    issues?: string[]
  }
  dmarc: {
    valid: boolean
    record?: string
    policy?: string
    issues?: string[]
  }
}

export interface DomainMetrics {
  totalSent: number
  deliveryRate: number
  openRate: number
  bounceRate: number
}

// ==========================================
// Response Types
// ==========================================

export interface IpReputationWithDetails {
  id: string
  ipAddressId: string
  address: string
  serverId: string
  serverName: string
  score: number
  status: string
  blacklistStatus: BlacklistStatus[]
  metrics: IpMetrics
  checkedAt: Date
  createdAt: Date
}

export interface DomainHealthWithDetails {
  id: string
  domainId: string
  name: string
  serverId: string
  serverName: string
  authStatus: AuthenticationStatus
  metrics: DomainMetrics
  authScore: number
  checkedAt: Date
  createdAt: Date
}

export interface WarmupStatsWithDetails {
  id: string
  inboxId: string
  email: string
  domainName: string
  date: Date
  sent: number
  inbox: number
  spam: number
  replies: number
  inboxRate: number
  warmupDay: number
  status: string
}

export interface ProviderDeliverabilityStats {
  provider: string
  sent: number
  delivered: number
  bounced: number
  opened: number
  deliveryRate: number
  openRate: number
}

export interface ReputationAlertResponse {
  id: string
  type: 'blacklist_added' | 'score_drop' | 'warmup_issue' | 'auth_failure'
  severity: 'critical' | 'warning' | 'info'
  resourceType: 'ip' | 'domain' | 'inbox'
  resourceId: string
  resourceName: string
  message: string
  details: Record<string, unknown>
  acknowledgedAt?: Date
  createdAt: Date
}

// ==========================================
// Overview Stats Types
// ==========================================

export interface ReputationOverviewStats {
  ipsClean: number
  ipsTotal: number
  domainsValid: number
  domainsTotal: number
  avgInboxRate: number
  activeAlerts: number
}

export interface IpReputationHistoryPoint {
  date: Date
  score: number
  blacklistCount: number
}

export interface DomainHealthHistoryPoint {
  date: Date
  authScore: number
  spfValid: boolean
  dkimValid: boolean
  dmarcValid: boolean
}

export interface WarmupHistoryPoint {
  date: Date
  inboxRate: number
  sent: number
  inbox: number
  spam: number
}

export interface ProviderDeliverabilityHistoryPoint {
  date: Date
  provider: string
  deliveryRate: number
  sent: number
}

// ==========================================
// Alert Types
// ==========================================

export type AlertType =
  | 'blacklist_added'
  | 'score_drop'
  | 'warmup_issue'
  | 'auth_failure'
export type AlertSeverity = 'critical' | 'warning' | 'info'
export type ResourceType = 'ip' | 'domain' | 'inbox'

// ==========================================
// Infrastructure RBL Monitor Types
// ==========================================

export type RblTargetType = 'ip' | 'domain'
export type RblLookupStatus = 'listed' | 'clean' | 'error' | 'unknown'
export type RblEventType = 'listed' | 'delisted'

export interface RblStatusSummary {
  ips_clean: number
  ips_total: number
  ips_listed: number
  domains_clean: number
  domains_total: number
  domains_listed: number
  active_listings: number
  last_checked: string | null
  abusix_enabled: boolean
  rbls_total: number
  ip_rbls_total?: number
  domain_rbls_total?: number
}

export interface RblListing {
  target: string
  type: RblTargetType
  rbl: string
  response?: string | null
  detected_at?: string | null
  delist_url?: string | null
}

export interface RblTargetSummary {
  value: string
  type: RblTargetType
  label?: string | null
  listed_on: string[]
  listed_count: number
  error_count: number
  clean: boolean
  last_checked?: string | null
}

export interface RblMonitorStatus {
  summary: RblStatusSummary
  listings: RblListing[]
  targets: RblTargetSummary[]
  monitor_error?: string | null
}

export interface RblTargetRblStatus {
  rbl: string
  status: RblLookupStatus
  listed: boolean
  response?: string | null
  error?: string | null
  last_checked?: string | null
  response_time_ms?: number | null
  delist_url?: string | null
}

export interface RblTargetStatus {
  target: string
  type: RblTargetType
  label?: string | null
  clean: boolean
  listed_count: number
  error_count: number
  last_checked?: string | null
  rbls: RblTargetRblStatus[]
}

export interface RblEvent {
  id: number
  target: string
  target_type: RblTargetType
  rbl: string
  event: RblEventType
  response?: string | null
  detected_at: string
}

export interface RblTarget {
  id: number
  value: string
  type: RblTargetType
  label?: string | null
  active: boolean
  organization_id?: string | null
  client_id?: string | null
  metadata?: Record<string, unknown>
  created_at: string
}

export interface RblCheckSummary {
  checked_targets: number
  checked_rbls: number
  listed: number
  errors: number
  new_events: number
  events: Array<Record<string, unknown>>
  results: RblCheckResult[]
}

export interface RblCheckResult extends RblTargetRblStatus {
  target: string
  type: RblTargetType
}

export interface RblDiscoverResponse {
  discovered: number
  inserted: number
  targets: Array<{
    value: string
    type: RblTargetType
    label?: string
  }>
}

// ==========================================
// RBL zone catalog
// ==========================================

/**
 * Every blocklist the Python `rbl-monitor` queries, with the judgement needed
 * to act on a listing.
 *
 * `rbl-monitor` checks 47 zones and, until this catalog existed, the results
 * drove nothing — not the IP score, not an alert, not the sending guard. Only
 * the five-zone Node checker wrote `ip_address.status`. Wiring the 47 in
 * without tiering them would have been worse than leaving them disconnected: a
 * UCEPROTECT L3 listing fires when *any* customer of your hosting provider
 * misbehaves, so treating it like a Spamhaus SBL listing would have blocked the
 * whole estate on somebody else's behaviour.
 *
 * `name` must match `rbl-monitor/checker.py` exactly — that string is the join
 * key between the two systems.
 */
export type RblSeverityTier = 1 | 2 | 3

/** How a listing is cleared, when it can be. */
export type DelistMethod =
  /** A self-service form exists, but submission must be done by a human. */
  | 'form'
  /** Expires on its own; submitting anything is pointless. */
  | 'auto_expire'
  /** No process, or one not worth using. */
  | 'none'
  /** Has a paid "express" path that should never be used. */
  | 'never_pay'

export interface RblZone {
  /** Exactly as `rbl-monitor/checker.py` names it. */
  name: string
  targetType: 'ip' | 'domain'
  /**
   * 1 — receivers actually consult it; a listing is an incident and sets
   *     `ip_address.status = 'blacklisted'`.
   * 2 — real signal, worth scoring and showing, but not worth stopping sending.
   * 3 — tracked and displayed, scored at zero weight. Either the major
   *     receivers ignore it, or it lists things that are not abuse.
   */
  severityTier: RblSeverityTier
  delistMethod: DelistMethod
  delistUrl?: string
  /** Hours after which the listing clears by itself, when it does. */
  autoExpiryHours?: number
  /** Why it is tiered this way, where the reason is not obvious. */
  note?: string
}

export const RBL_ZONES: RblZone[] = [
  // --- IP, tier 1: what Gmail, Microsoft and Yahoo actually consult ---
  {
    name: 'Spamhaus ZEN',
    targetType: 'ip',
    severityTier: 1,
    delistMethod: 'form',
    delistUrl: 'https://check.spamhaus.org/listed/?searchterm={target}',
    note: 'Spamhaus blocks and penalises scripted delisting; a human submits.',
  },
  {
    name: 'Spamhaus SBL',
    targetType: 'ip',
    severityTier: 1,
    delistMethod: 'form',
    delistUrl: 'https://check.spamhaus.org/listed/?searchterm={target}',
  },
  {
    name: 'Spamhaus XBL',
    targetType: 'ip',
    severityTier: 1,
    delistMethod: 'form',
    delistUrl: 'https://check.spamhaus.org/listed/?searchterm={target}',
  },
  {
    name: 'Spamhaus AuthBL',
    targetType: 'ip',
    severityTier: 1,
    delistMethod: 'form',
    delistUrl: 'https://check.spamhaus.org/listed/?searchterm={target}',
  },
  {
    name: 'Abusix Black',
    targetType: 'ip',
    severityTier: 1,
    delistMethod: 'form',
    delistUrl: 'https://lookup.abusix.com/search?q={target}',
  },
  {
    name: 'Abusix Exploit',
    targetType: 'ip',
    severityTier: 1,
    delistMethod: 'form',
    delistUrl: 'https://lookup.abusix.com/search?q={target}',
  },
  {
    name: 'Barracuda',
    targetType: 'ip',
    severityTier: 1,
    delistMethod: 'form',
    delistUrl: 'https://www.barracudacentral.org/rbl/removal-request',
  },

  // --- IP, tier 2: real signal, not grounds for stopping ---
  {
    name: 'Spamhaus PBL',
    targetType: 'ip',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://check.spamhaus.org/listed/?searchterm={target}',
    note: 'Policy list for ranges that should not send directly — a hosting configuration signal, not evidence of abuse.',
  },
  {
    name: 'Abusix AuthBL',
    targetType: 'ip',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://lookup.abusix.com/search?q={target}',
  },
  {
    name: 'SpamCop',
    targetType: 'ip',
    severityTier: 2,
    delistMethod: 'auto_expire',
    autoExpiryHours: 24,
    delistUrl: 'https://www.spamcop.net/bl.shtml?{target}',
    note: 'Clears itself 24h after the last report. Submitting anything is pointless.',
  },
  {
    name: 'Blocklist.de',
    targetType: 'ip',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://www.blocklist.de/en/delist.html',
  },
  {
    name: 'Mailspike BL',
    targetType: 'ip',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://mailspike.org/iplookup.html?ip={target}',
  },
  {
    name: 'Mailspike Z',
    targetType: 'ip',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://mailspike.org/iplookup.html?ip={target}',
  },
  {
    name: 'PSBL',
    targetType: 'ip',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://psbl.org/remove?ip={target}',
  },
  {
    name: 'SEM Black',
    targetType: 'ip',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://spameatingmonkey.com/lookup',
  },
  {
    name: 'SEM Backscatter',
    targetType: 'ip',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://spameatingmonkey.com/lookup',
    note: 'Backscatter means we are bouncing to forged senders — fix the MTA, not the listing.',
  },
  {
    name: 'Truncate',
    targetType: 'ip',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://www.gbudb.com/truncate/index.jsp',
  },
  {
    name: 'SPFBL',
    targetType: 'ip',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://matrix.spfbl.net/{target}',
  },
  {
    name: 'Lashback UBL',
    targetType: 'ip',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://blacklist.lashback.com/?address={target}',
  },
  {
    name: 'Hostkarma Black',
    targetType: 'ip',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://ipadmin.junkemailfilter.com/remove.php',
  },
  {
    name: 'Backscatterer',
    targetType: 'ip',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'http://www.backscatterer.org/?target={target}',
  },

  // --- IP, tier 3: tracked, displayed, scored at zero ---
  {
    name: 'UCEPROTECT L1',
    targetType: 'ip',
    severityTier: 3,
    delistMethod: 'auto_expire',
    autoExpiryHours: 168,
    delistUrl: 'https://www.uceprotect.net/en/rblcheck.php?ipr={target}',
    note: 'Gmail, Microsoft and Yahoo do not consult UCEPROTECT. Expires in 7 days on its own.',
  },
  {
    name: 'UCEPROTECT L2',
    targetType: 'ip',
    severityTier: 3,
    delistMethod: 'never_pay',
    delistUrl: 'https://www.uceprotect.net/en/rblcheck.php?ipr={target}',
    note: "Lists an entire netblock for one neighbour's behaviour, and sells express removal. Never pay; never chase.",
  },
  {
    name: 'UCEPROTECT L3',
    targetType: 'ip',
    severityTier: 3,
    delistMethod: 'never_pay',
    delistUrl: 'https://www.uceprotect.net/en/rblcheck.php?ipr={target}',
    note: 'Lists an entire autonomous system. Nothing we do to our own sending can clear it.',
  },
  {
    name: 'Cymru Bogons',
    targetType: 'ip',
    severityTier: 3,
    delistMethod: 'none',
    note: 'Unallocated address space. A listing here means the IP should not exist, which would be a provider fault.',
  },
  {
    name: 'Drone BL',
    targetType: 'ip',
    severityTier: 3,
    delistMethod: 'form',
    delistUrl: 'https://dronebl.org/lookup?ip={target}',
  },
  {
    name: 'DAN Tor',
    targetType: 'ip',
    severityTier: 3,
    delistMethod: 'none',
    note: 'Tor exit nodes. Listing a mail server here is a false positive by construction.',
  },
  {
    name: 'ZapBL',
    targetType: 'ip',
    severityTier: 3,
    delistMethod: 'form',
    delistUrl: 'https://zapbl.net/lookup/?q={target}',
  },
  {
    name: 'IBM DNS BL',
    targetType: 'ip',
    severityTier: 3,
    delistMethod: 'none',
  },
  {
    name: 'Nordspam BL',
    targetType: 'ip',
    severityTier: 3,
    delistMethod: 'form',
    delistUrl: 'https://www.nordspam.com/removal/',
  },

  // --- Domain, tier 1 ---
  {
    name: 'Spamhaus DBL',
    targetType: 'domain',
    severityTier: 1,
    delistMethod: 'form',
    delistUrl: 'https://check.spamhaus.org/listed/?searchterm={target}',
  },
  {
    name: 'Spamhaus ZRD',
    targetType: 'domain',
    severityTier: 2,
    delistMethod: 'auto_expire',
    autoExpiryHours: 24,
    note: 'Zero Reputation Domain: fires on newly registered domains and ages out. Expected for a fresh sending domain, not a fault.',
  },
  {
    name: 'Abusix Domain Black',
    targetType: 'domain',
    severityTier: 1,
    delistMethod: 'form',
    delistUrl: 'https://lookup.abusix.com/search?q={target}',
  },
  {
    name: 'URIBL Black',
    targetType: 'domain',
    severityTier: 1,
    delistMethod: 'form',
    delistUrl: 'https://admin.uribl.com/?section=lookup&domain={target}',
  },
  {
    name: 'SURBL Multi',
    targetType: 'domain',
    severityTier: 1,
    delistMethod: 'form',
    delistUrl: 'https://www.surbl.org/surbl-analysis?d={target}',
  },

  // --- Domain, tier 2 ---
  {
    name: 'URIBL Grey',
    targetType: 'domain',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://admin.uribl.com/?section=lookup&domain={target}',
  },
  {
    name: 'URIBL Red',
    targetType: 'domain',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://admin.uribl.com/?section=lookup&domain={target}',
  },
  {
    name: 'URIBL Multi',
    targetType: 'domain',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://admin.uribl.com/?section=lookup&domain={target}',
  },
  {
    name: 'SURBL JP',
    targetType: 'domain',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://www.surbl.org/surbl-analysis?d={target}',
  },
  {
    name: 'SURBL AB',
    targetType: 'domain',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://www.surbl.org/surbl-analysis?d={target}',
  },
  {
    name: 'SURBL CR',
    targetType: 'domain',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://www.surbl.org/surbl-analysis?d={target}',
  },
  {
    name: 'Nordspam DBL',
    targetType: 'domain',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://www.nordspam.com/removal/',
  },
  {
    name: 'SEM FRESH',
    targetType: 'domain',
    severityTier: 3,
    delistMethod: 'auto_expire',
    autoExpiryHours: 48,
    note: 'Lists domains registered in the last few days. Every new sending domain trips it; it is not a reputation signal.',
  },
  {
    name: 'SEM URI',
    targetType: 'domain',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://spameatingmonkey.com/lookup',
  },
  {
    name: 'SEM URIRED',
    targetType: 'domain',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://spameatingmonkey.com/lookup',
  },
  {
    name: 'Hostkarma Domain',
    targetType: 'domain',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://ipadmin.junkemailfilter.com/remove.php',
  },
  {
    name: 'SPFBL Domain',
    targetType: 'domain',
    severityTier: 2,
    delistMethod: 'form',
    delistUrl: 'https://matrix.spfbl.net/{target}',
  },
]

export const RBL_ZONES_BY_NAME: Map<string, RblZone> = new Map(
  RBL_ZONES.map((z) => [z.name, z]),
)

/**
 * A zone the monitor reports but this catalog does not know is treated as tier
 * 3 rather than dropped. Silently discarding an unrecognised listing is how a
 * new blocklist becomes invisible; tier 3 keeps it on screen without letting it
 * block anything.
 */
export const UNKNOWN_ZONE_TIER: RblSeverityTier = 3

export function resolveDelistUrl(
  zone: RblZone | undefined,
  target: string,
): string | null {
  if (!zone?.delistUrl) return null
  return zone.delistUrl.replace('{target}', encodeURIComponent(target))
}

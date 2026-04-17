// ==========================================
// Blacklist Types
// ==========================================

export interface BlacklistStatus {
  provider: string
  listed: boolean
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
    name: 'SORBS',
    code: 'sorbs',
    dnsbl: 'dnsbl.sorbs.net',
    importance: 'medium',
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

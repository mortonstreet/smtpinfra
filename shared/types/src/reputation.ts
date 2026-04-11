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

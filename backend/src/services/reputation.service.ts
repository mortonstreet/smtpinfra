import * as reputationRepository from '@/repositories/reputation.repository'
import * as blacklistService from './blacklist.service'
import * as scoreService from './reputation-score.service'
import { verifyDomainDns } from './server.service'
import {
  IpReputationWithDetails,
  DomainHealthWithDetails,
  WarmupStatsWithDetails,
  ProviderDeliverabilityStats,
  ReputationAlertResponse,
  ReputationOverviewStats,
  IpReputationHistoryPoint,
  DomainHealthHistoryPoint,
  WarmupHistoryPoint,
  BlacklistStatus,
  IpMetrics,
  AuthenticationStatus,
} from '@shared/types/src'

// ==========================================
// IP Reputation Service
// ==========================================

const parseBlacklistStatus = (value: unknown): BlacklistStatus[] => {
  if (Array.isArray(value)) {
    return value as BlacklistStatus[]
  }

  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return Array.isArray(parsed) ? (parsed as BlacklistStatus[]) : []
    } catch {
      return []
    }
  }

  return []
}

const getIpStatus = (
  storedStatus: string,
  blacklistStatus: BlacklistStatus[],
): string => {
  if (blacklistStatus.length === 0) {
    return storedStatus
  }

  return blacklistStatus.some((status) => status.listed === true)
    ? 'blacklisted'
    : 'active'
}

type DomainDnsAuthRecordStatus = {
  verified?: boolean
  record?: string
  error?: string
  selector?: string
  policy?: string
}

type DomainDnsStatus = {
  spf?: DomainDnsAuthRecordStatus
  dkim?: DomainDnsAuthRecordStatus
  dmarc?: DomainDnsAuthRecordStatus
}

function parseDnsStatus(value: unknown): DomainDnsStatus {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as DomainDnsStatus)
        : {}
    } catch {
      return {}
    }
  }
  return typeof value === 'object' && !Array.isArray(value)
    ? (value as DomainDnsStatus)
    : {}
}

function authIssue(
  status: DomainDnsAuthRecordStatus | undefined,
  fallback: string,
) {
  return status?.verified ? [] : [status?.error ?? fallback]
}

function buildAuthenticationStatusFromDnsStatus(
  value: unknown,
): AuthenticationStatus {
  const dnsStatus = parseDnsStatus(value)

  return {
    spf: {
      valid: dnsStatus?.spf?.verified ?? false,
      record: dnsStatus?.spf?.record,
      issues: authIssue(dnsStatus?.spf, 'SPF record not found or invalid'),
    },
    dkim: {
      valid: dnsStatus?.dkim?.verified ?? false,
      record: dnsStatus?.dkim?.record,
      selector: dnsStatus?.dkim?.selector,
      issues: authIssue(dnsStatus?.dkim, 'DKIM record not found or invalid'),
    },
    dmarc: {
      valid: dnsStatus?.dmarc?.verified ?? false,
      record: dnsStatus?.dmarc?.record,
      policy: dnsStatus?.dmarc?.policy,
      issues: authIssue(dnsStatus?.dmarc, 'DMARC record not found or invalid'),
    },
  }
}

export const recordDomainHealthFromDnsStatus = async (
  organizationId: string,
  domainId: string,
  dnsStatus: unknown,
) => {
  const domain = await reputationRepository.findDomainById(
    organizationId,
    domainId,
  )
  if (!domain) return null

  const authStatus = buildAuthenticationStatusFromDnsStatus(dnsStatus)

  await reputationRepository.createDomainHealth({
    domainId,
    authStatus,
    metrics: {},
    checkedAt: new Date(),
  })

  const authScore = scoreService.calculateDomainAuthScore(authStatus)
  if (authScore < 100) {
    const existing = await reputationRepository.findActiveAlertByResource(
      organizationId,
      'auth_failure',
      domainId,
    )
    if (!existing) {
      await reputationRepository.createAlert({
        organizationId,
        type: 'auth_failure',
        severity: authScore === 0 ? 'critical' : 'warning',
        resourceType: 'domain',
        resourceId: domainId,
        message: `Domain ${domain.name} has authentication issues (${authScore}% valid)`,
        details: { authStatus },
      })
    }
  }

  return authStatus
}

export const getIpReputations = async (
  organizationId: string,
): Promise<IpReputationWithDetails[]> => {
  const results =
    await reputationRepository.findIpReputationsByOrganization(organizationId)

  return results.map((row) => {
    const blacklistStatus = parseBlacklistStatus(row.blacklistStatus)

    return {
      id: row.reputationId || '',
      ipAddressId: row.ipAddressId,
      address: row.address,
      serverId: row.serverId,
      serverName: row.serverName,
      score: row.score ?? row.reputationScore ?? 100,
      status: getIpStatus(row.status, blacklistStatus),
      blacklistStatus,
      metrics:
        (row.metrics as IpMetrics) || scoreService.getUnmeasuredIpMetrics(),
      checkedAt: row.checkedAt || new Date(),
      createdAt: row.createdAt || new Date(),
    }
  })
}

export const getIpReputation = async (
  organizationId: string,
  ipId: string,
): Promise<IpReputationWithDetails | null> => {
  const result = await reputationRepository.findIpReputationById(
    organizationId,
    ipId,
  )

  if (!result) return null

  const blacklistStatus = parseBlacklistStatus(result.blacklistStatus)

  return {
    id: result.reputationId || '',
    ipAddressId: result.ipAddressId,
    address: result.address,
    serverId: result.serverId,
    serverName: result.serverName,
    score: result.score ?? result.reputationScore ?? 100,
    status: getIpStatus(result.status, blacklistStatus),
    blacklistStatus,
    metrics:
      (result.metrics as IpMetrics) || scoreService.getUnmeasuredIpMetrics(),
    checkedAt: result.checkedAt || new Date(),
    createdAt: result.createdAt || new Date(),
  }
}

export const getIpReputationHistory = async (
  organizationId: string,
  ipId: string,
  days: number,
): Promise<IpReputationHistoryPoint[]> => {
  // Verify IP belongs to organization
  const ip = await reputationRepository.findIpAddressById(organizationId, ipId)
  if (!ip) return []

  const history = await reputationRepository.findIpReputationHistory(ipId, days)

  return history.map((row) => ({
    date: row.checkedAt,
    score: row.score,
    blacklistCount: blacklistService.countBlacklistings(
      row.blacklistStatus as BlacklistStatus[],
    ),
  }))
}

export const triggerBlacklistCheck = async (
  organizationId: string,
  ipId: string,
): Promise<IpReputationWithDetails | null> => {
  const ip = await reputationRepository.findIpAddressById(organizationId, ipId)
  if (!ip) return null

  // Check all blacklists
  const blacklistStatus = await blacklistService.checkAllBlacklists(ip.address)

  // Get current metrics (would come from email send logs in production)
  const metrics: IpMetrics = scoreService.getUnmeasuredIpMetrics()

  // Calculate new score
  const score = scoreService.calculateIpReputationScore(
    blacklistStatus,
    metrics,
  )

  // Store the result
  await reputationRepository.createIpReputation({
    ipAddressId: ipId,
    score,
    blacklistStatus,
    metrics,
    checkedAt: new Date(),
  })

  // Update ip_address status and score so dashboard stats reflect reality
  const isBlacklisted = blacklistStatus.some((b) => b.listed === true)
  await reputationRepository.updateIpAddressStatus(
    ipId,
    isBlacklisted ? 'blacklisted' : 'active',
    score,
  )

  // Only create a new alert if no unacknowledged one already exists for this IP
  const severity = blacklistService.getBlacklistSeverity(blacklistStatus)
  if (severity !== 'none') {
    const existing = await reputationRepository.findActiveAlertByResource(
      organizationId,
      'blacklist_added',
      ipId,
    )
    if (!existing) {
      const listedProviders = blacklistStatus
        .filter((b) => b.listed === true)
        .map((b) => b.provider)
        .join(', ')

      await reputationRepository.createAlert({
        organizationId,
        type: 'blacklist_added',
        severity,
        resourceType: 'ip',
        resourceId: ipId,
        message: `IP ${ip.address} is listed on: ${listedProviders}`,
        details: { blacklistStatus },
      })
    }
  }

  return getIpReputation(organizationId, ipId)
}

// ==========================================
// Domain Health Service
// ==========================================

export const getDomainHealths = async (
  organizationId: string,
): Promise<DomainHealthWithDetails[]> => {
  const results =
    await reputationRepository.findDomainHealthsByOrganization(organizationId)

  return results.map((row) => {
    const authStatus =
      (row.authStatus as AuthenticationStatus) ||
      scoreService.getDefaultAuthStatus()
    const rawMetrics = (row.metrics as Record<string, unknown>) || {}
    return {
      id: row.healthId || '',
      domainId: row.domainId,
      name: row.name,
      serverId: row.serverId,
      serverName: row.serverName,
      authStatus,
      metrics: {
        totalSent: Number(rawMetrics.totalSent ?? 0),
        deliveryRate: Number(rawMetrics.deliveryRate ?? 0),
        openRate: Number(rawMetrics.openRate ?? 0),
        bounceRate: Number(rawMetrics.bounceRate ?? 0),
      },
      authScore: scoreService.calculateDomainAuthScore(authStatus),
      checkedAt: row.checkedAt || new Date(),
      createdAt: row.createdAt || new Date(),
    }
  })
}

export const getDomainHealth = async (
  organizationId: string,
  domainId: string,
): Promise<DomainHealthWithDetails | null> => {
  const result = await reputationRepository.findDomainHealthById(
    organizationId,
    domainId,
  )

  if (!result) return null

  const authStatus =
    (result.authStatus as AuthenticationStatus) ||
    scoreService.getDefaultAuthStatus()
  const rawMetrics = (result.metrics as Record<string, unknown>) || {}
  return {
    id: result.healthId || '',
    domainId: result.domainId,
    name: result.name,
    serverId: result.serverId,
    serverName: result.serverName,
    authStatus,
    metrics: {
      totalSent: Number(rawMetrics.totalSent ?? 0),
      deliveryRate: Number(rawMetrics.deliveryRate ?? 0),
      openRate: Number(rawMetrics.openRate ?? 0),
      bounceRate: Number(rawMetrics.bounceRate ?? 0),
    },
    authScore: scoreService.calculateDomainAuthScore(authStatus),
    checkedAt: result.checkedAt || new Date(),
    createdAt: result.createdAt || new Date(),
  }
}

export const getDomainHealthHistory = async (
  organizationId: string,
  domainId: string,
  days: number,
): Promise<DomainHealthHistoryPoint[]> => {
  const domain = await reputationRepository.findDomainById(
    organizationId,
    domainId,
  )
  if (!domain) return []

  const history = await reputationRepository.findDomainHealthHistory(
    domainId,
    days,
  )

  return history.map((row) => {
    const authStatus = row.authStatus as AuthenticationStatus
    return {
      date: row.checkedAt,
      authScore: scoreService.calculateDomainAuthScore(authStatus),
      spfValid: authStatus?.spf?.valid ?? false,
      dkimValid: authStatus?.dkim?.valid ?? false,
      dmarcValid: authStatus?.dmarc?.valid ?? false,
    }
  })
}

export const triggerDnsCheck = async (
  organizationId: string,
  domainId: string,
): Promise<DomainHealthWithDetails | null> => {
  // Run real DNS lookups and persist updated dnsStatus to domain row
  const updatedDomain = await verifyDomainDns(organizationId, domainId)
  if (!updatedDomain) return null

  await recordDomainHealthFromDnsStatus(
    organizationId,
    domainId,
    updatedDomain.dnsStatus,
  )

  return getDomainHealth(organizationId, domainId)
}

// ==========================================
// Warmup Stats Service
// ==========================================

export const getWarmupOverview = async (
  organizationId: string,
): Promise<WarmupStatsWithDetails[]> => {
  const results =
    await reputationRepository.findWarmupOverviewByOrganization(organizationId)

  return results.map((row) => {
    const inboxCreated = new Date(row.inboxCreatedAt)
    const daysPassed = Math.floor(
      (Date.now() - inboxCreated.getTime()) / (1000 * 60 * 60 * 24),
    )

    return {
      id: row.statsId || '',
      inboxId: row.inboxId,
      email: row.email,
      domainName: row.domainName,
      date: row.date || new Date(),
      sent: row.sent || 0,
      inbox: row.inbox || 0,
      spam: row.spam || 0,
      replies: row.replies || 0,
      inboxRate: row.inboxRate || 0,
      warmupDay: daysPassed,
      status: row.status,
    }
  })
}

export const getWarmupStats = async (
  organizationId: string,
  inboxId: string,
): Promise<WarmupStatsWithDetails | null> => {
  const result = await reputationRepository.findWarmupStatsByInbox(
    organizationId,
    inboxId,
  )

  if (!result) return null

  const inboxCreated = new Date(result.inboxCreatedAt)
  const daysPassed = Math.floor(
    (Date.now() - inboxCreated.getTime()) / (1000 * 60 * 60 * 24),
  )

  return {
    id: result.statsId || '',
    inboxId: result.inboxId,
    email: result.email,
    domainName: result.domainName,
    date: result.date || new Date(),
    sent: result.sent || 0,
    inbox: result.inbox || 0,
    spam: result.spam || 0,
    replies: result.replies || 0,
    inboxRate: result.inboxRate || 0,
    warmupDay: daysPassed,
    status: result.status,
  }
}

export const getWarmupHistory = async (
  organizationId: string,
  inboxId: string,
  days: number,
): Promise<WarmupHistoryPoint[]> => {
  // Verify inbox belongs to organization
  const stats = await reputationRepository.findWarmupStatsByInbox(
    organizationId,
    inboxId,
  )
  if (!stats) return []

  const history = await reputationRepository.findWarmupHistory(inboxId, days)

  return history.map((row) => ({
    date: row.date,
    inboxRate: row.inboxRate,
    sent: row.sent,
    inbox: row.inbox,
    spam: row.spam,
  }))
}

// ==========================================
// Deliverability Service
// ==========================================

export const getDeliverability = async (
  organizationId: string,
  days: number,
): Promise<ProviderDeliverabilityStats[]> => {
  const results = await reputationRepository.findDeliverabilityByOrganization(
    organizationId,
    days,
  )

  return results.map((row) => {
    const sent = Number(row.sent)
    const delivered = Number(row.delivered)
    const opened = Number(row.opened)

    return {
      provider: row.provider,
      sent,
      delivered,
      bounced: Number(row.bounced),
      opened,
      deliveryRate: sent > 0 ? Math.round((delivered / sent) * 100) : 0,
      openRate: delivered > 0 ? Math.round((opened / delivered) * 100) : 0,
    }
  })
}

export const getProviderDeliverability = async (
  organizationId: string,
  provider: string,
  days: number,
) => {
  return reputationRepository.findProviderDeliverabilityHistory(
    organizationId,
    provider,
    days,
  )
}

// ==========================================
// Alerts Service
// ==========================================

export const getAlerts = async (
  organizationId: string,
  filters: { severity?: string; acknowledged?: boolean },
): Promise<ReputationAlertResponse[]> => {
  const results = await reputationRepository.findAlertsByOrganization(
    organizationId,
    filters,
  )

  return results.map((row) => ({
    id: row.id,
    type: row.type as ReputationAlertResponse['type'],
    severity: row.severity as ReputationAlertResponse['severity'],
    resourceType: row.resourceType as ReputationAlertResponse['resourceType'],
    resourceId: row.resourceId,
    resourceName: row.resourceId, // Would be enriched with actual name in production
    message: row.message,
    details: row.details as Record<string, unknown>,
    acknowledgedAt: row.acknowledgedAt || undefined,
    createdAt: row.createdAt,
  }))
}

export const acknowledgeAlert = async (
  organizationId: string,
  alertId: string,
): Promise<ReputationAlertResponse | null> => {
  const alert = await reputationRepository.findAlertById(
    organizationId,
    alertId,
  )
  if (!alert) return null

  const updated = await reputationRepository.acknowledgeAlert(
    organizationId,
    alertId,
  )

  return {
    id: updated.id,
    type: updated.type as ReputationAlertResponse['type'],
    severity: updated.severity as ReputationAlertResponse['severity'],
    resourceType:
      updated.resourceType as ReputationAlertResponse['resourceType'],
    resourceId: updated.resourceId,
    resourceName: updated.resourceId,
    message: updated.message,
    details: updated.details as Record<string, unknown>,
    acknowledgedAt: updated.acknowledgedAt || undefined,
    createdAt: updated.createdAt,
  }
}

export const dismissAlert = async (
  organizationId: string,
  alertId: string,
): Promise<boolean> => {
  const alert = await reputationRepository.findAlertById(
    organizationId,
    alertId,
  )
  if (!alert) return false

  await reputationRepository.deleteAlert(organizationId, alertId)
  return true
}

// ==========================================
// Overview Service
// ==========================================

export const getOverviewStats = async (
  organizationId: string,
): Promise<ReputationOverviewStats> => {
  return reputationRepository.getOverviewStats(organizationId)
}

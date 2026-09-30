import { AuthRequestHandler } from '@/types/handlers'
import * as reputationService from '@/services/reputation.service'
import * as domainBurnService from '@/services/domain-burn.service'
import * as deliverabilityAuditService from '@/services/deliverability-audit.service'
import * as infrastructureAlertService from '@/services/infrastructure-alert.service'
import * as bounceAttributionService from '@/services/bounce-attribution.service'
import * as rotationService from '@/services/rotation.service'
import { runDomainAudit } from '@/services/domain-audit.service'
import { productionDomainAuditDeps } from '@/services/domain-audit.deps'
import {
  ListIpReputationsRequest,
  GetIpReputationRequest,
  GetIpReputationHistoryRequest,
  TriggerBlacklistCheckRequest,
  ListDomainHealthRequest,
  GetDomainBurnRequest,
  GetDomainHealthRequest,
  GetDomainHealthHistoryRequest,
  TriggerDnsCheckRequest,
  ListWarmupOverviewRequest,
  GetWarmupStatsRequest,
  GetWarmupHistoryRequest,
  ListDeliverabilityRequest,
  GetProviderDeliverabilityRequest,
  ListAlertsRequest,
  AcknowledgeAlertRequest,
  DismissAlertRequest,
  DomainAuditRequest,
} from '@shared/types/src'

// ==========================================
// IP Reputation Controllers
// ==========================================

export const listIpReputations: AuthRequestHandler<
  ListIpReputationsRequest
> = async (req, res) => {
  const { organizationId } = req.validated
  const result = await reputationService.getIpReputations(organizationId)
  return res.json({ data: result })
}

export const getIpReputation: AuthRequestHandler<
  GetIpReputationRequest
> = async (req, res) => {
  const { organizationId, ipId } = req.validated
  const result = await reputationService.getIpReputation(organizationId, ipId)

  if (!result) {
    return res.status(404).json({ error: 'IP not found' })
  }

  return res.json({ data: result })
}

export const getIpReputationHistory: AuthRequestHandler<
  GetIpReputationHistoryRequest
> = async (req, res) => {
  const { organizationId, ipId, days } = req.validated
  const result = await reputationService.getIpReputationHistory(
    organizationId,
    ipId,
    days,
  )
  return res.json({ data: result })
}

export const triggerBlacklistCheck: AuthRequestHandler<
  TriggerBlacklistCheckRequest
> = async (req, res) => {
  const { organizationId, ipId } = req.validated
  const result = await reputationService.triggerBlacklistCheck(
    organizationId,
    ipId,
  )

  if (!result) {
    return res.status(404).json({ error: 'IP not found' })
  }

  return res.json({ data: result })
}

// ==========================================
// Domain Health Controllers
// ==========================================

export const listDomainHealths: AuthRequestHandler<
  ListDomainHealthRequest
> = async (req, res) => {
  const { organizationId } = req.validated
  const result = await reputationService.getDomainHealths(organizationId)
  return res.json({ data: result })
}

/**
 * Alerts shown on login. Kept cheap and window-scoped so it can run on every
 * dashboard load without adding meaningful latency.
 */
export const getInfrastructureAlerts: AuthRequestHandler<
  ListDomainHealthRequest
> = async (req, res) => {
  const { organizationId } = req.validated
  const result =
    await infrastructureAlertService.getInfrastructureAlerts(organizationId)
  return res.json({ data: result })
}

/** Daily bounce rate by receiving provider, for the trend chart. */
/**
 * Drill-down behind a provider tile: which IPs, domains and mailboxes are
 * producing the rejections, the real messages, and whether the fault is the
 * IP or a specific domain.
 */
/** Should we rotate, and what would it take? Read-only. */
export const getRotationProposal: AuthRequestHandler<
  ListDomainHealthRequest
> = async (req, res) => {
  const { organizationId } = req.validated
  const proposal = await rotationService.proposeRotation(organizationId)
  return res.json({ data: proposal })
}

/** Create a plan from the current proposal. Creates nothing in the world. */
export const createRotationPlan: AuthRequestHandler<
  ListDomainHealthRequest
> = async (req, res) => {
  const { organizationId } = req.validated
  const proposal = await rotationService.proposeRotation(organizationId)

  if (!proposal.shouldRotate) {
    return res.status(400).json({ error: proposal.reason })
  }

  const planId = await rotationService.createRotationPlan(
    organizationId,
    proposal,
  )
  const plan = await rotationService.getRotationPlan(planId)
  return res.status(201).json({ data: plan })
}

export const getRotationPlan: AuthRequestHandler<
  ListDomainHealthRequest
> = async (req, res) => {
  const plan = await rotationService.getRotationPlan(
    (req.params as { planId: string }).planId,
  )
  if (!plan) return res.status(404).json({ error: 'Rotation plan not found' })
  return res.json({ data: plan })
}

/**
 * Advance a plan.
 *
 * `maxStep` defaults to `preflight` — the furthest point that leaves the old
 * server serving DNS and mail. Going past it has to be asked for explicitly,
 * because that is where a rotation stops being abandonable.
 */
export const runRotationPlan: AuthRequestHandler<
  ListDomainHealthRequest
> = async (req, res) => {
  const { planId } = req.params as { planId: string }
  const body = (req.body ?? {}) as {
    maxStep?: rotationService.RotationStepName
    approveSteps?: rotationService.RotationStepName[]
  }

  const plan = await rotationService.runRotationPlan(planId, {
    maxStep: body.maxStep ?? 'preflight',
    approveSteps: body.approveSteps ?? [],
  })
  return res.json({ data: plan })
}

export const getBounceAttribution: AuthRequestHandler<
  ListDomainHealthRequest
> = async (req, res) => {
  const { organizationId } = req.validated
  const query = req.query as { receiver?: string; hours?: string }
  const result = await bounceAttributionService.getBounceAttribution(
    organizationId,
    {
      receiver: query.receiver || null,
      windowHours: Math.min(Math.max(Number(query.hours) || 168, 24), 24 * 90),
    },
  )
  return res.json({ data: result })
}

export const getDeliverabilityTimeseries: AuthRequestHandler<
  ListDomainHealthRequest
> = async (req, res) => {
  const { organizationId } = req.validated
  const days = Number((req.query as { days?: string })?.days) || 45
  const result = await infrastructureAlertService.getDeliverabilityTimeseries(
    organizationId,
    Math.min(Math.max(days, 7), 180),
  )
  return res.json({ data: result })
}

export const getDeliverabilityAudit: AuthRequestHandler<
  ListDomainHealthRequest
> = async (req, res) => {
  const { organizationId } = req.validated
  const result =
    await deliverabilityAuditService.runDeliverabilityAudit(organizationId)
  return res.json({ data: result })
}

// One-off audit of arbitrary (usually a client's) domains. Nothing is stored:
// the response is the report, which the app renders and turns into the PDF.
export const runClientDomainAudit: AuthRequestHandler<
  DomainAuditRequest
> = async (req, res) => {
  const { domains, preparedFor, preparedBy } = req.validated
  const result = await runDomainAudit(
    { domains, preparedFor, preparedBy: preparedBy || 'Deliverability audit' },
    productionDomainAuditDeps(),
  )
  return res.json({ data: result })
}

export const getDomainBurn: AuthRequestHandler<GetDomainBurnRequest> = async (
  req,
  res,
) => {
  const { organizationId, lookbackDays } = req.validated
  const result = await domainBurnService.getDomainBurnReport(
    organizationId,
    lookbackDays,
  )
  return res.json({ data: result })
}

export const getDomainHealth: AuthRequestHandler<
  GetDomainHealthRequest
> = async (req, res) => {
  const { organizationId, domainId } = req.validated
  const result = await reputationService.getDomainHealth(
    organizationId,
    domainId,
  )

  if (!result) {
    return res.status(404).json({ error: 'Domain not found' })
  }

  return res.json({ data: result })
}

export const getDomainHealthHistory: AuthRequestHandler<
  GetDomainHealthHistoryRequest
> = async (req, res) => {
  const { organizationId, domainId, days } = req.validated
  const result = await reputationService.getDomainHealthHistory(
    organizationId,
    domainId,
    days,
  )
  return res.json({ data: result })
}

export const triggerDnsCheck: AuthRequestHandler<
  TriggerDnsCheckRequest
> = async (req, res) => {
  const { organizationId, domainId } = req.validated
  const result = await reputationService.triggerDnsCheck(
    organizationId,
    domainId,
  )

  if (!result) {
    return res.status(404).json({ error: 'Domain not found' })
  }

  return res.json({ data: result })
}

// ==========================================
// Warmup Stats Controllers
// ==========================================

export const listWarmupOverview: AuthRequestHandler<
  ListWarmupOverviewRequest
> = async (req, res) => {
  const { organizationId } = req.validated
  const result = await reputationService.getWarmupOverview(organizationId)
  return res.json({ data: result })
}

export const getWarmupStats: AuthRequestHandler<GetWarmupStatsRequest> = async (
  req,
  res,
) => {
  const { organizationId, inboxId } = req.validated
  const result = await reputationService.getWarmupStats(organizationId, inboxId)

  if (!result) {
    return res.status(404).json({ error: 'Inbox not found' })
  }

  return res.json({ data: result })
}

export const getWarmupHistory: AuthRequestHandler<
  GetWarmupHistoryRequest
> = async (req, res) => {
  const { organizationId, inboxId, days } = req.validated
  const result = await reputationService.getWarmupHistory(
    organizationId,
    inboxId,
    days,
  )
  return res.json({ data: result })
}

// ==========================================
// Deliverability Controllers
// ==========================================

export const listDeliverability: AuthRequestHandler<
  ListDeliverabilityRequest
> = async (req, res) => {
  const { organizationId, days } = req.validated
  const result = await reputationService.getDeliverability(organizationId, days)
  return res.json({ data: result })
}

export const getProviderDeliverability: AuthRequestHandler<
  GetProviderDeliverabilityRequest
> = async (req, res) => {
  const { organizationId, provider, days } = req.validated
  const result = await reputationService.getProviderDeliverability(
    organizationId,
    provider,
    days,
  )
  return res.json({ data: result })
}

// ==========================================
// Alerts Controllers
// ==========================================

export const listAlerts: AuthRequestHandler<ListAlertsRequest> = async (
  req,
  res,
) => {
  const { organizationId, severity, acknowledged } = req.validated
  const result = await reputationService.getAlerts(organizationId, {
    severity,
    acknowledged:
      acknowledged === 'true'
        ? true
        : acknowledged === 'false'
          ? false
          : undefined,
  })
  return res.json({ data: result })
}

export const acknowledgeAlert: AuthRequestHandler<
  AcknowledgeAlertRequest
> = async (req, res) => {
  const { organizationId, alertId } = req.validated
  const result = await reputationService.acknowledgeAlert(
    organizationId,
    alertId,
  )

  if (!result) {
    return res.status(404).json({ error: 'Alert not found' })
  }

  return res.json({ data: result })
}

export const dismissAlert: AuthRequestHandler<DismissAlertRequest> = async (
  req,
  res,
) => {
  const { organizationId, alertId } = req.validated
  const success = await reputationService.dismissAlert(organizationId, alertId)

  if (!success) {
    return res.status(404).json({ error: 'Alert not found' })
  }

  return res.json({ success: true })
}

// ==========================================
// Overview Controller
// ==========================================

export const getOverviewStats: AuthRequestHandler<
  ListIpReputationsRequest
> = async (req, res) => {
  const { organizationId } = req.validated
  const result = await reputationService.getOverviewStats(organizationId)
  return res.json({ data: result })
}

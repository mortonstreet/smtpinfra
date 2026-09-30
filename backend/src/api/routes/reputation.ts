import { Router } from 'express'
import { validateAndMerge } from '../middlewares/validationMiddleware'
import { authenticatedRoute } from './utils'
import {
  withBetterAuth,
  validateMemberOfOrganization,
} from '../middlewares/auth'
import {
  ListIpReputationsRequestSchema,
  GetIpReputationRequestSchema,
  GetIpReputationHistoryRequestSchema,
  TriggerBlacklistCheckRequestSchema,
  ListDomainHealthRequestSchema,
  GetDomainBurnRequestSchema,
  GetDomainHealthRequestSchema,
  GetDomainHealthHistoryRequestSchema,
  TriggerDnsCheckRequestSchema,
  ListWarmupOverviewRequestSchema,
  GetWarmupStatsRequestSchema,
  GetWarmupHistoryRequestSchema,
  ListDeliverabilityRequestSchema,
  GetProviderDeliverabilityRequestSchema,
  ListAlertsRequestSchema,
  AcknowledgeAlertRequestSchema,
  DismissAlertRequestSchema,
  RblDelistRequestSchema,
  RblDiscoverRequestSchema,
  RblEventsRequestSchema,
  RblInfrastructureCheckRequestSchema,
  RblOrganizationRequestSchema,
  RblRunCheckRequestSchema,
  RblTargetCreateRequestSchema,
  RblTargetRequestSchema,
  DomainAuditRequestSchema,
} from '@shared/types/src'
import * as reputationController from '@/api/controllers/reputation.controller'
import * as rblMonitorController from '@/api/controllers/rbl-monitor.controller'

const router = Router()

// ==========================================
// Overview
// ==========================================

router.get(
  '/:organizationId/overview',
  withBetterAuth,
  validateAndMerge(ListIpReputationsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getOverviewStats),
)

// ==========================================
// Infrastructure RBL Monitor Routes
// ==========================================

router.get(
  '/:organizationId/infra/status',
  withBetterAuth,
  validateAndMerge(RblOrganizationRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.getStatus),
)

router.get(
  '/:organizationId/infra/status/:target',
  withBetterAuth,
  validateAndMerge(RblTargetRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.getTargetStatus),
)

router.get(
  '/:organizationId/infra/events',
  withBetterAuth,
  validateAndMerge(RblEventsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.getEvents),
)

router.get(
  '/:organizationId/infra/targets',
  withBetterAuth,
  validateAndMerge(RblOrganizationRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.getTargets),
)

router.post(
  '/:organizationId/infra/targets',
  withBetterAuth,
  validateAndMerge(RblTargetCreateRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.addTarget),
)

router.delete(
  '/:organizationId/infra/targets/:target',
  withBetterAuth,
  validateAndMerge(RblTargetRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.removeTarget),
)

router.post(
  '/:organizationId/infra/discover',
  withBetterAuth,
  validateAndMerge(RblDiscoverRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.discover),
)

router.post(
  '/:organizationId/infra/check',
  withBetterAuth,
  validateAndMerge(RblRunCheckRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.runCheck),
)

router.post(
  '/:organizationId/infra/check/infrastructure',
  withBetterAuth,
  validateAndMerge(RblInfrastructureCheckRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.checkInfrastructure),
)

router.get(
  '/:organizationId/infra/delist/:target/:rbl',
  withBetterAuth,
  validateAndMerge(RblDelistRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.getDelistUrl),
)

// ==========================================
// IP Reputation Routes
// ==========================================

router.get(
  '/:organizationId/ips',
  withBetterAuth,
  validateAndMerge(ListIpReputationsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.listIpReputations),
)

router.get(
  '/:organizationId/ips/:ipId',
  withBetterAuth,
  validateAndMerge(GetIpReputationRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getIpReputation),
)

router.get(
  '/:organizationId/ips/:ipId/history',
  withBetterAuth,
  validateAndMerge(GetIpReputationHistoryRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getIpReputationHistory),
)

router.post(
  '/:organizationId/ips/:ipId/check',
  withBetterAuth,
  validateAndMerge(TriggerBlacklistCheckRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.triggerBlacklistCheck),
)

// ==========================================
// Domain Health Routes
// ==========================================

router.get(
  '/:organizationId/domains',
  withBetterAuth,
  validateAndMerge(ListDomainHealthRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.listDomainHealths),
)

// Infrastructure alerts for the login modal: provider rejection spikes,
// bounce rate, broken domain auth, blacklisted IPs.
router.get(
  '/:organizationId/infrastructure-alerts',
  withBetterAuth,
  validateAndMerge(ListDomainHealthRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getInfrastructureAlerts),
)

// IP rotation. Proposing and planning create nothing; running is capped at
// preflight unless a caller explicitly asks to go further.
router.get(
  '/:organizationId/rotation/proposal',
  withBetterAuth,
  validateAndMerge(ListDomainHealthRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getRotationProposal),
)

router.post(
  '/:organizationId/rotation/plans',
  withBetterAuth,
  validateAndMerge(ListDomainHealthRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.createRotationPlan),
)

router.get(
  '/:organizationId/rotation/plans/:planId',
  withBetterAuth,
  validateAndMerge(ListDomainHealthRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getRotationPlan),
)

router.post(
  '/:organizationId/rotation/plans/:planId/run',
  withBetterAuth,
  validateAndMerge(ListDomainHealthRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.runRotationPlan),
)

// Which IPs, domains and mailboxes are producing the rejections, plus the
// actual messages and a verdict on whether the fault is the IP or a domain.
router.get(
  '/:organizationId/bounce-attribution',
  withBetterAuth,
  validateAndMerge(ListDomainHealthRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getBounceAttribution),
)

// Daily bounce rate per receiving provider - the dataset the sequencer cannot
// produce, because it never sees the delivery notices these are counted from.
router.get(
  '/:organizationId/deliverability-timeseries',
  withBetterAuth,
  validateAndMerge(ListDomainHealthRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getDeliverabilityTimeseries),
)

// Standing audit of everything that decides inbox placement: PTR, SPF, DKIM
// key validity, DMARC, Postmaster Tools, IP density, warmup, unsubscribe and
// tracking domains - checked against live DNS and live sending data.
router.get(
  '/:organizationId/deliverability-audit',
  withBetterAuth,
  validateAndMerge(ListDomainHealthRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getDeliverabilityAudit),
)

// Audit a pasted list of domains that need not be in this organization's
// inventory - blocklists, SPF/DKIM/DMARC and registration - for a client report.
router.post(
  '/:organizationId/domain-audit',
  withBetterAuth,
  validateAndMerge(DomainAuditRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.runClientDomainAudit),
)

// Which domains are burned, and whether the cause is the domain or the IP
// it shares with every other domain on the server.
router.get(
  '/:organizationId/domains/burn',
  withBetterAuth,
  validateAndMerge(GetDomainBurnRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getDomainBurn),
)

router.get(
  '/:organizationId/domains/:domainId',
  withBetterAuth,
  validateAndMerge(GetDomainHealthRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getDomainHealth),
)

router.get(
  '/:organizationId/domains/:domainId/history',
  withBetterAuth,
  validateAndMerge(GetDomainHealthHistoryRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getDomainHealthHistory),
)

router.post(
  '/:organizationId/domains/:domainId/check',
  withBetterAuth,
  validateAndMerge(TriggerDnsCheckRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.triggerDnsCheck),
)

// ==========================================
// Warmup Stats Routes
// ==========================================

router.get(
  '/:organizationId/warmup',
  withBetterAuth,
  validateAndMerge(ListWarmupOverviewRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.listWarmupOverview),
)

router.get(
  '/:organizationId/warmup/:inboxId',
  withBetterAuth,
  validateAndMerge(GetWarmupStatsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getWarmupStats),
)

router.get(
  '/:organizationId/warmup/:inboxId/history',
  withBetterAuth,
  validateAndMerge(GetWarmupHistoryRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getWarmupHistory),
)

// ==========================================
// Deliverability Routes
// ==========================================

router.get(
  '/:organizationId/deliverability',
  withBetterAuth,
  validateAndMerge(ListDeliverabilityRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.listDeliverability),
)

router.get(
  '/:organizationId/deliverability/:provider',
  withBetterAuth,
  validateAndMerge(GetProviderDeliverabilityRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getProviderDeliverability),
)

// ==========================================
// Alerts Routes
// ==========================================

router.get(
  '/:organizationId/alerts',
  withBetterAuth,
  validateAndMerge(ListAlertsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.listAlerts),
)

router.post(
  '/:organizationId/alerts/:alertId/acknowledge',
  withBetterAuth,
  validateAndMerge(AcknowledgeAlertRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.acknowledgeAlert),
)

router.delete(
  '/:organizationId/alerts/:alertId',
  withBetterAuth,
  validateAndMerge(DismissAlertRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.dismissAlert),
)

export default router

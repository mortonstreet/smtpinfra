import { Router } from 'express'
import { validateAndMerge } from '../middlewares/validationMiddleware'
import { authenticatedRoute } from './utils'
import {
  withClerkAuth,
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
} from '@shared/types/src'
import * as reputationController from '@/api/controllers/reputation.controller'
import * as rblMonitorController from '@/api/controllers/rbl-monitor.controller'

const router = Router()

// ==========================================
// Overview
// ==========================================

router.get(
  '/:organizationId/overview',
  withClerkAuth,
  validateAndMerge(ListIpReputationsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getOverviewStats),
)

// ==========================================
// Infrastructure RBL Monitor Routes
// ==========================================

router.get(
  '/:organizationId/infra/status',
  withClerkAuth,
  validateAndMerge(RblOrganizationRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.getStatus),
)

router.get(
  '/:organizationId/infra/status/:target',
  withClerkAuth,
  validateAndMerge(RblTargetRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.getTargetStatus),
)

router.get(
  '/:organizationId/infra/events',
  withClerkAuth,
  validateAndMerge(RblEventsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.getEvents),
)

router.get(
  '/:organizationId/infra/targets',
  withClerkAuth,
  validateAndMerge(RblOrganizationRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.getTargets),
)

router.post(
  '/:organizationId/infra/targets',
  withClerkAuth,
  validateAndMerge(RblTargetCreateRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.addTarget),
)

router.delete(
  '/:organizationId/infra/targets/:target',
  withClerkAuth,
  validateAndMerge(RblTargetRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.removeTarget),
)

router.post(
  '/:organizationId/infra/discover',
  withClerkAuth,
  validateAndMerge(RblDiscoverRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.discover),
)

router.post(
  '/:organizationId/infra/check',
  withClerkAuth,
  validateAndMerge(RblRunCheckRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.runCheck),
)

router.post(
  '/:organizationId/infra/check/infrastructure',
  withClerkAuth,
  validateAndMerge(RblInfrastructureCheckRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.checkInfrastructure),
)

router.get(
  '/:organizationId/infra/delist/:target/:rbl',
  withClerkAuth,
  validateAndMerge(RblDelistRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(rblMonitorController.getDelistUrl),
)

// ==========================================
// IP Reputation Routes
// ==========================================

router.get(
  '/:organizationId/ips',
  withClerkAuth,
  validateAndMerge(ListIpReputationsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.listIpReputations),
)

router.get(
  '/:organizationId/ips/:ipId',
  withClerkAuth,
  validateAndMerge(GetIpReputationRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getIpReputation),
)

router.get(
  '/:organizationId/ips/:ipId/history',
  withClerkAuth,
  validateAndMerge(GetIpReputationHistoryRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getIpReputationHistory),
)

router.post(
  '/:organizationId/ips/:ipId/check',
  withClerkAuth,
  validateAndMerge(TriggerBlacklistCheckRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.triggerBlacklistCheck),
)

// ==========================================
// Domain Health Routes
// ==========================================

router.get(
  '/:organizationId/domains',
  withClerkAuth,
  validateAndMerge(ListDomainHealthRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.listDomainHealths),
)

// Infrastructure alerts for the login modal: provider rejection spikes,
// bounce rate, broken domain auth, blacklisted IPs.
router.get(
  '/:organizationId/infrastructure-alerts',
  withClerkAuth,
  validateAndMerge(ListDomainHealthRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getInfrastructureAlerts),
)

// Daily bounce rate per receiving provider - the dataset the sequencer cannot
// produce, because it never sees the delivery notices these are counted from.
router.get(
  '/:organizationId/deliverability-timeseries',
  withClerkAuth,
  validateAndMerge(ListDomainHealthRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getDeliverabilityTimeseries),
)

// Standing audit of everything that decides inbox placement: PTR, SPF, DKIM
// key validity, DMARC, Postmaster Tools, IP density, warmup, unsubscribe and
// tracking domains - checked against live DNS and live sending data.
router.get(
  '/:organizationId/deliverability-audit',
  withClerkAuth,
  validateAndMerge(ListDomainHealthRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getDeliverabilityAudit),
)

// Which domains are burned, and whether the cause is the domain or the IP
// it shares with every other domain on the server.
router.get(
  '/:organizationId/domains/burn',
  withClerkAuth,
  validateAndMerge(GetDomainBurnRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getDomainBurn),
)

router.get(
  '/:organizationId/domains/:domainId',
  withClerkAuth,
  validateAndMerge(GetDomainHealthRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getDomainHealth),
)

router.get(
  '/:organizationId/domains/:domainId/history',
  withClerkAuth,
  validateAndMerge(GetDomainHealthHistoryRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getDomainHealthHistory),
)

router.post(
  '/:organizationId/domains/:domainId/check',
  withClerkAuth,
  validateAndMerge(TriggerDnsCheckRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.triggerDnsCheck),
)

// ==========================================
// Warmup Stats Routes
// ==========================================

router.get(
  '/:organizationId/warmup',
  withClerkAuth,
  validateAndMerge(ListWarmupOverviewRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.listWarmupOverview),
)

router.get(
  '/:organizationId/warmup/:inboxId',
  withClerkAuth,
  validateAndMerge(GetWarmupStatsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getWarmupStats),
)

router.get(
  '/:organizationId/warmup/:inboxId/history',
  withClerkAuth,
  validateAndMerge(GetWarmupHistoryRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getWarmupHistory),
)

// ==========================================
// Deliverability Routes
// ==========================================

router.get(
  '/:organizationId/deliverability',
  withClerkAuth,
  validateAndMerge(ListDeliverabilityRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.listDeliverability),
)

router.get(
  '/:organizationId/deliverability/:provider',
  withClerkAuth,
  validateAndMerge(GetProviderDeliverabilityRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.getProviderDeliverability),
)

// ==========================================
// Alerts Routes
// ==========================================

router.get(
  '/:organizationId/alerts',
  withClerkAuth,
  validateAndMerge(ListAlertsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.listAlerts),
)

router.post(
  '/:organizationId/alerts/:alertId/acknowledge',
  withClerkAuth,
  validateAndMerge(AcknowledgeAlertRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.acknowledgeAlert),
)

router.delete(
  '/:organizationId/alerts/:alertId',
  withClerkAuth,
  validateAndMerge(DismissAlertRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reputationController.dismissAlert),
)

export default router

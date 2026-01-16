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
} from '@shared/types/src'
import * as reputationController from '@/api/controllers/reputation.controller'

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

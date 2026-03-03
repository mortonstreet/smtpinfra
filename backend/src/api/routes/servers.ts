import { Router } from 'express'
import { validateAndMerge } from '../middlewares/validationMiddleware'
import { authenticatedRoute } from './utils'
import {
  withBetterAuth,
  validateMemberOfOrganization,
} from '../middlewares/auth'
import {
  GetServersRequestSchema,
  GetServerRequestSchema,
  CreateServerRequestSchema,
  UpdateServerRequestSchema,
  DeleteServerRequestSchema,
  TestServerConnectionRequestSchema,
  GetDomainsRequestSchema,
  GetDomainRequestSchema,
  CreateDomainRequestSchema,
  UpdateDomainRequestSchema,
  DeleteDomainRequestSchema,
  VerifyDomainDnsRequestSchema,
  GetInboxesRequestSchema,
  GetInboxRequestSchema,
  CreateInboxRequestSchema,
  UpdateInboxRequestSchema,
  DeleteInboxRequestSchema,
  ConfigureWarmupRequestSchema,
  ToggleWarmupRequestSchema,
  GetInboxWarmupStatsRequestSchema,
  GetDailyStatsRequestSchema,
  GetInboxIssuesRequestSchema,
  TestInboxConnectionRequestSchema,
  BulkInboxOperationRequestSchema,
  GetMailboxesRequestSchema,
  GetMailboxesStatsRequestSchema,
  SendInboxEmailRequestSchema,
} from '@shared/types/src/requests/servers'
import {
  getServersController,
  getServerController,
  createServerController,
  updateServerController,
  deleteServerController,
  testServerConnectionController,
  getDomainsController,
  getDomainController,
  createDomainController,
  updateDomainController,
  deleteDomainController,
  verifyDomainDnsController,
  getInboxesController,
  getInboxController,
  createInboxController,
  updateInboxController,
  deleteInboxController,
  configureWarmupController,
  toggleWarmupController,
  getWarmupStatsController,
  getDailyStatsController,
  getInboxIssuesController,
  testInboxConnectionController,
  bulkInboxOperationController,
  getMailboxesController,
  getMailboxesStatsController,
  sendInboxEmailController,
} from '../controllers/server.controller'

const router = Router()

// Server routes
router.get(
  '/:organizationId/servers',
  withBetterAuth,
  validateAndMerge(GetServersRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getServersController),
)

router.get(
  '/:organizationId/servers/:serverId',
  withBetterAuth,
  validateAndMerge(GetServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getServerController),
)

router.post(
  '/:organizationId/servers',
  withBetterAuth,
  validateAndMerge(CreateServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(createServerController),
)

router.patch(
  '/:organizationId/servers/:serverId',
  withBetterAuth,
  validateAndMerge(UpdateServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(updateServerController),
)

router.delete(
  '/:organizationId/servers/:serverId',
  withBetterAuth,
  validateAndMerge(DeleteServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(deleteServerController),
)

router.post(
  '/:organizationId/servers/:serverId/test',
  withBetterAuth,
  validateAndMerge(TestServerConnectionRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(testServerConnectionController),
)

// Domain routes
router.get(
  '/:organizationId/domains',
  withBetterAuth,
  validateAndMerge(GetDomainsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getDomainsController),
)

router.get(
  '/:organizationId/domains/:domainId',
  withBetterAuth,
  validateAndMerge(GetDomainRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getDomainController),
)

router.post(
  '/:organizationId/domains',
  withBetterAuth,
  validateAndMerge(CreateDomainRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(createDomainController),
)

router.patch(
  '/:organizationId/domains/:domainId',
  withBetterAuth,
  validateAndMerge(UpdateDomainRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(updateDomainController),
)

router.delete(
  '/:organizationId/domains/:domainId',
  withBetterAuth,
  validateAndMerge(DeleteDomainRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(deleteDomainController),
)

router.post(
  '/:organizationId/domains/:domainId/verify',
  withBetterAuth,
  validateAndMerge(VerifyDomainDnsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(verifyDomainDnsController),
)

// Inbox routes
router.get(
  '/:organizationId/inboxes',
  withBetterAuth,
  validateAndMerge(GetInboxesRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getInboxesController),
)

router.get(
  '/:organizationId/inboxes/:inboxId',
  withBetterAuth,
  validateAndMerge(GetInboxRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getInboxController),
)

router.post(
  '/:organizationId/inboxes',
  withBetterAuth,
  validateAndMerge(CreateInboxRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(createInboxController),
)

router.patch(
  '/:organizationId/inboxes/:inboxId',
  withBetterAuth,
  validateAndMerge(UpdateInboxRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(updateInboxController),
)

router.delete(
  '/:organizationId/inboxes/:inboxId',
  withBetterAuth,
  validateAndMerge(DeleteInboxRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(deleteInboxController),
)

// Warmup management routes
router.patch(
  '/:organizationId/inboxes/:inboxId/warmup',
  withBetterAuth,
  validateAndMerge(ConfigureWarmupRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(configureWarmupController),
)

router.post(
  '/:organizationId/inboxes/:inboxId/warmup/toggle',
  withBetterAuth,
  validateAndMerge(ToggleWarmupRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(toggleWarmupController),
)

router.get(
  '/:organizationId/inboxes/:inboxId/warmup-stats',
  withBetterAuth,
  validateAndMerge(GetInboxWarmupStatsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getWarmupStatsController),
)

router.get(
  '/:organizationId/inboxes/:inboxId/daily-stats',
  withBetterAuth,
  validateAndMerge(GetDailyStatsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getDailyStatsController),
)

router.get(
  '/:organizationId/inboxes/:inboxId/issues',
  withBetterAuth,
  validateAndMerge(GetInboxIssuesRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getInboxIssuesController),
)

router.post(
  '/:organizationId/inboxes/:inboxId/test',
  withBetterAuth,
  validateAndMerge(TestInboxConnectionRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(testInboxConnectionController),
)

router.post(
  '/:organizationId/inboxes/bulk',
  withBetterAuth,
  validateAndMerge(BulkInboxOperationRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(bulkInboxOperationController),
)

// Mailboxes aggregated view routes
router.get(
  '/:organizationId/mailboxes',
  withBetterAuth,
  validateAndMerge(GetMailboxesRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getMailboxesController),
)

router.get(
  '/:organizationId/mailboxes/stats',
  withBetterAuth,
  validateAndMerge(GetMailboxesStatsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getMailboxesStatsController),
)

router.post(
  '/:organizationId/inboxes/:inboxId/send',
  withBetterAuth,
  validateAndMerge(SendInboxEmailRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(sendInboxEmailController),
)

export default router

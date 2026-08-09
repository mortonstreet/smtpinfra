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
  TestServerProvisioningRequestSchema,
  GetServerMailHealthRequestSchema,
  BootstrapExistingServerRequestSchema,
  GetDomainsRequestSchema,
  GetDomainRequestSchema,
  CreateDomainRequestSchema,
  UpdateDomainRequestSchema,
  DeleteDomainRequestSchema,
  VerifyDomainDnsRequestSchema,
  BulkDomainOperationRequestSchema,
  BulkImportDomainsRequestSchema,
  GetInboxesRequestSchema,
  GetInboxRequestSchema,
  CreateInboxRequestSchema,
  UpdateInboxRequestSchema,
  DeleteInboxRequestSchema,
  BulkImportInboxesRequestSchema,
  GetBulkImportInboxesJobRequestSchema,
  ConfigureWarmupRequestSchema,
  ToggleWarmupRequestSchema,
  GetInboxWarmupStatsRequestSchema,
  GetDailyStatsRequestSchema,
  GetInboxIssuesRequestSchema,
  TestInboxConnectionRequestSchema,
  BulkInboxOperationRequestSchema,
  BulkRegisterSmartleadRequestSchema,
  ExportSmartleadCsvRequestSchema,
  GetMailboxesRequestSchema,
  GetMailboxesStatsRequestSchema,
  RefreshMailboxesSmartleadRequestSchema,
  SendInboxEmailRequestSchema,
} from '@shared/types/src/requests/servers'
import {
  getServersController,
  getServerController,
  createServerController,
  updateServerController,
  deleteServerController,
  testServerConnectionController,
  testServerProvisioningController,
  getServerMailHealthController,
  bootstrapExistingServerController,
  getDomainsController,
  getDomainController,
  createDomainController,
  updateDomainController,
  deleteDomainController,
  verifyDomainDnsController,
  reprovisionDomainDnsController,
  bulkDomainOperationController,
  bulkImportDomainsController,
  getInboxesController,
  getInboxController,
  createInboxController,
  updateInboxController,
  deleteInboxController,
  bulkImportInboxesController,
  startBulkImportInboxesJobController,
  getBulkImportInboxesJobController,
  configureWarmupController,
  toggleWarmupController,
  getWarmupStatsController,
  getDailyStatsController,
  getInboxIssuesController,
  testInboxConnectionController,
  bulkInboxOperationController,
  bulkRegisterSmartleadController,
  exportSmartleadCsvController,
  getMailboxesController,
  getMailboxesStatsController,
  refreshMailboxesSmartleadController,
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

router.post(
  '/:organizationId/servers/:serverId/provisioning-test',
  withBetterAuth,
  validateAndMerge(TestServerProvisioningRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(testServerProvisioningController),
)

router.get(
  '/:organizationId/servers/:serverId/mail-health',
  withBetterAuth,
  validateAndMerge(GetServerMailHealthRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getServerMailHealthController),
)

router.post(
  '/:organizationId/servers/:serverId/bootstrap',
  withBetterAuth,
  validateAndMerge(BootstrapExistingServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(bootstrapExistingServerController),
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

router.post(
  '/:organizationId/domains/import',
  withBetterAuth,
  validateAndMerge(BulkImportDomainsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(bulkImportDomainsController),
)

router.post(
  '/:organizationId/domains/bulk',
  withBetterAuth,
  validateAndMerge(BulkDomainOperationRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(bulkDomainOperationController),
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
  '/:organizationId/domains/:domainId/provision',
  withBetterAuth,
  validateAndMerge(VerifyDomainDnsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reprovisionDomainDnsController),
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

router.post(
  '/:organizationId/inboxes/import-jobs',
  withBetterAuth,
  validateAndMerge(BulkImportInboxesRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(startBulkImportInboxesJobController),
)

router.get(
  '/:organizationId/inboxes/import-jobs/:jobId',
  withBetterAuth,
  validateAndMerge(GetBulkImportInboxesJobRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getBulkImportInboxesJobController),
)

router.post(
  '/:organizationId/inboxes/import',
  withBetterAuth,
  validateAndMerge(BulkImportInboxesRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(bulkImportInboxesController),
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

router.post(
  '/:organizationId/inboxes/smartlead/register',
  withBetterAuth,
  validateAndMerge(BulkRegisterSmartleadRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(bulkRegisterSmartleadController),
)

router.post(
  '/:organizationId/inboxes/smartlead/export',
  withBetterAuth,
  validateAndMerge(ExportSmartleadCsvRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(exportSmartleadCsvController),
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
  '/:organizationId/mailboxes/smartlead/refresh',
  withBetterAuth,
  validateAndMerge(RefreshMailboxesSmartleadRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(refreshMailboxesSmartleadController),
)

router.post(
  '/:organizationId/inboxes/:inboxId/send',
  withBetterAuth,
  validateAndMerge(SendInboxEmailRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(sendInboxEmailController),
)

export default router

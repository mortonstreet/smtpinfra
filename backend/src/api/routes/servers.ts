import { Router } from 'express'
import { validateAndMerge } from '../middlewares/validationMiddleware'
import { authenticatedRoute } from './utils'
import {
  withClerkAuth,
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
  withClerkAuth,
  validateAndMerge(GetServersRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getServersController),
)

router.get(
  '/:organizationId/servers/:serverId',
  withClerkAuth,
  validateAndMerge(GetServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getServerController),
)

router.post(
  '/:organizationId/servers',
  withClerkAuth,
  validateAndMerge(CreateServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(createServerController),
)

router.patch(
  '/:organizationId/servers/:serverId',
  withClerkAuth,
  validateAndMerge(UpdateServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(updateServerController),
)

router.delete(
  '/:organizationId/servers/:serverId',
  withClerkAuth,
  validateAndMerge(DeleteServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(deleteServerController),
)

router.post(
  '/:organizationId/servers/:serverId/test',
  withClerkAuth,
  validateAndMerge(TestServerConnectionRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(testServerConnectionController),
)

router.post(
  '/:organizationId/servers/:serverId/provisioning-test',
  withClerkAuth,
  validateAndMerge(TestServerProvisioningRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(testServerProvisioningController),
)

router.get(
  '/:organizationId/servers/:serverId/mail-health',
  withClerkAuth,
  validateAndMerge(GetServerMailHealthRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getServerMailHealthController),
)

router.post(
  '/:organizationId/servers/:serverId/bootstrap',
  withClerkAuth,
  validateAndMerge(BootstrapExistingServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(bootstrapExistingServerController),
)

// Domain routes
router.get(
  '/:organizationId/domains',
  withClerkAuth,
  validateAndMerge(GetDomainsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getDomainsController),
)

router.get(
  '/:organizationId/domains/:domainId',
  withClerkAuth,
  validateAndMerge(GetDomainRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getDomainController),
)

router.post(
  '/:organizationId/domains',
  withClerkAuth,
  validateAndMerge(CreateDomainRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(createDomainController),
)

router.post(
  '/:organizationId/domains/import',
  withClerkAuth,
  validateAndMerge(BulkImportDomainsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(bulkImportDomainsController),
)

router.post(
  '/:organizationId/domains/bulk',
  withClerkAuth,
  validateAndMerge(BulkDomainOperationRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(bulkDomainOperationController),
)

router.patch(
  '/:organizationId/domains/:domainId',
  withClerkAuth,
  validateAndMerge(UpdateDomainRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(updateDomainController),
)

router.delete(
  '/:organizationId/domains/:domainId',
  withClerkAuth,
  validateAndMerge(DeleteDomainRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(deleteDomainController),
)

router.post(
  '/:organizationId/domains/:domainId/provision',
  withClerkAuth,
  validateAndMerge(VerifyDomainDnsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reprovisionDomainDnsController),
)

router.post(
  '/:organizationId/domains/:domainId/verify',
  withClerkAuth,
  validateAndMerge(VerifyDomainDnsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(verifyDomainDnsController),
)

// Inbox routes
router.get(
  '/:organizationId/inboxes',
  withClerkAuth,
  validateAndMerge(GetInboxesRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getInboxesController),
)

router.get(
  '/:organizationId/inboxes/:inboxId',
  withClerkAuth,
  validateAndMerge(GetInboxRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getInboxController),
)

router.post(
  '/:organizationId/inboxes',
  withClerkAuth,
  validateAndMerge(CreateInboxRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(createInboxController),
)

router.post(
  '/:organizationId/inboxes/import-jobs',
  withClerkAuth,
  validateAndMerge(BulkImportInboxesRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(startBulkImportInboxesJobController),
)

router.get(
  '/:organizationId/inboxes/import-jobs/:jobId',
  withClerkAuth,
  validateAndMerge(GetBulkImportInboxesJobRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getBulkImportInboxesJobController),
)

router.post(
  '/:organizationId/inboxes/import',
  withClerkAuth,
  validateAndMerge(BulkImportInboxesRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(bulkImportInboxesController),
)

router.patch(
  '/:organizationId/inboxes/:inboxId',
  withClerkAuth,
  validateAndMerge(UpdateInboxRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(updateInboxController),
)

router.delete(
  '/:organizationId/inboxes/:inboxId',
  withClerkAuth,
  validateAndMerge(DeleteInboxRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(deleteInboxController),
)

// Warmup management routes
router.patch(
  '/:organizationId/inboxes/:inboxId/warmup',
  withClerkAuth,
  validateAndMerge(ConfigureWarmupRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(configureWarmupController),
)

router.post(
  '/:organizationId/inboxes/:inboxId/warmup/toggle',
  withClerkAuth,
  validateAndMerge(ToggleWarmupRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(toggleWarmupController),
)

router.get(
  '/:organizationId/inboxes/:inboxId/warmup-stats',
  withClerkAuth,
  validateAndMerge(GetInboxWarmupStatsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getWarmupStatsController),
)

router.get(
  '/:organizationId/inboxes/:inboxId/daily-stats',
  withClerkAuth,
  validateAndMerge(GetDailyStatsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getDailyStatsController),
)

router.get(
  '/:organizationId/inboxes/:inboxId/issues',
  withClerkAuth,
  validateAndMerge(GetInboxIssuesRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getInboxIssuesController),
)

router.post(
  '/:organizationId/inboxes/:inboxId/test',
  withClerkAuth,
  validateAndMerge(TestInboxConnectionRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(testInboxConnectionController),
)

router.post(
  '/:organizationId/inboxes/bulk',
  withClerkAuth,
  validateAndMerge(BulkInboxOperationRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(bulkInboxOperationController),
)

router.post(
  '/:organizationId/inboxes/smartlead/register',
  withClerkAuth,
  validateAndMerge(BulkRegisterSmartleadRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(bulkRegisterSmartleadController),
)

router.post(
  '/:organizationId/inboxes/smartlead/export',
  withClerkAuth,
  validateAndMerge(ExportSmartleadCsvRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(exportSmartleadCsvController),
)

// Mailboxes aggregated view routes
router.get(
  '/:organizationId/mailboxes',
  withClerkAuth,
  validateAndMerge(GetMailboxesRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getMailboxesController),
)

router.get(
  '/:organizationId/mailboxes/stats',
  withClerkAuth,
  validateAndMerge(GetMailboxesStatsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getMailboxesStatsController),
)

router.post(
  '/:organizationId/mailboxes/smartlead/refresh',
  withClerkAuth,
  validateAndMerge(RefreshMailboxesSmartleadRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(refreshMailboxesSmartleadController),
)

router.post(
  '/:organizationId/inboxes/:inboxId/send',
  withClerkAuth,
  validateAndMerge(SendInboxEmailRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(sendInboxEmailController),
)

export default router

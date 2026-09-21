import { Router } from 'express'
import { validateAndMerge } from '../middlewares/validationMiddleware'
import { authenticatedRoute } from './utils'
import {
  withBetterAuth,
  validateMemberOfOrganization,
} from '../middlewares/auth'
import {
  CreateDeliverabilitySignalRequestSchema,
  DeprovisionHetznerMailServerRequestSchema,
  DeprovisionMailServerRequestSchema,
  EnsureClientDnsNamespaceRequestSchema,
  GetProvisioningJobRequestSchema,
  ListPorkbunDomainsRequestSchema,
  ListDomainRegistrationsRequestSchema,
  GetDomainRegistrationSummaryRequestSchema,
  SyncDomainRegistrationsRequestSchema,
  ListDnsTargetsRequestSchema,
  ListInfrastructureProvidersRequestSchema,
  ProvisionMailServerRequestSchema,
  ListProvisioningJobsRequestSchema,
  ProvisionHetznerMailServerRequestSchema,
  UpsertDnsTargetRequestSchema,
  UpsertInfrastructureProviderRequestSchema,
  VerifyInfrastructureProviderRequestSchema,
} from '@shared/types/src/requests/infrastructure'
import {
  createDeliverabilitySignalController,
  deprovisionHetznerMailServerController,
  deprovisionMailServerController,
  ensureClientDnsNamespaceController,
  getProvisioningJobController,
  listPorkbunDomainsController,
  listDomainRegistrationsController,
  getDomainRegistrationSummaryController,
  syncDomainRegistrationsController,
  listDnsTargetsController,
  listInfrastructureProvidersController,
  listProvisioningJobsController,
  provisionHetznerMailServerController,
  provisionMailServerController,
  upsertDnsTargetController,
  upsertInfrastructureProviderController,
  verifyInfrastructureProviderController,
} from '../controllers/infrastructure.controller'

const router = Router()

router.get(
  '/:organizationId/providers',
  withBetterAuth,
  validateAndMerge(ListInfrastructureProvidersRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(listInfrastructureProvidersController),
)

router.post(
  '/:organizationId/providers',
  withBetterAuth,
  validateAndMerge(UpsertInfrastructureProviderRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(upsertInfrastructureProviderController),
)

router.post(
  '/:organizationId/providers/:providerId/verify',
  withBetterAuth,
  validateAndMerge(VerifyInfrastructureProviderRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(verifyInfrastructureProviderController),
)

router.get(
  '/:organizationId/porkbun/domains',
  withBetterAuth,
  validateAndMerge(ListPorkbunDomainsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(listPorkbunDomainsController),
)

// Registrar expiry / renewal state. Stored rather than fetched live, so these
// answer instantly and stay right when the registrar API is down.
router.get(
  '/:organizationId/domain-registrations',
  withBetterAuth,
  validateAndMerge(ListDomainRegistrationsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(listDomainRegistrationsController),
)

router.get(
  '/:organizationId/domain-registrations/summary',
  withBetterAuth,
  validateAndMerge(GetDomainRegistrationSummaryRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getDomainRegistrationSummaryController),
)

router.post(
  '/:organizationId/domain-registrations/sync',
  withBetterAuth,
  validateAndMerge(SyncDomainRegistrationsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(syncDomainRegistrationsController),
)

router.get(
  '/:organizationId/dns-targets',
  withBetterAuth,
  validateAndMerge(ListDnsTargetsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(listDnsTargetsController),
)

router.post(
  '/:organizationId/dns-targets',
  withBetterAuth,
  validateAndMerge(UpsertDnsTargetRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(upsertDnsTargetController),
)

router.post(
  '/:organizationId/clients/:clientId/dns-namespace',
  withBetterAuth,
  validateAndMerge(EnsureClientDnsNamespaceRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(ensureClientDnsNamespaceController),
)

router.post(
  '/:organizationId/provision/hetzner-mail-server',
  withBetterAuth,
  validateAndMerge(ProvisionHetznerMailServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(provisionHetznerMailServerController),
)

router.post(
  '/:organizationId/provision/mail-server',
  withBetterAuth,
  validateAndMerge(ProvisionMailServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(provisionMailServerController),
)

router.post(
  '/:organizationId/deprovision/hetzner-mail-server',
  withBetterAuth,
  validateAndMerge(DeprovisionHetznerMailServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(deprovisionHetznerMailServerController),
)

router.post(
  '/:organizationId/deprovision/mail-server',
  withBetterAuth,
  validateAndMerge(DeprovisionMailServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(deprovisionMailServerController),
)

router.get(
  '/:organizationId/provisioning-jobs',
  withBetterAuth,
  validateAndMerge(ListProvisioningJobsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(listProvisioningJobsController),
)

router.get(
  '/:organizationId/provisioning-jobs/:jobId',
  withBetterAuth,
  validateAndMerge(GetProvisioningJobRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getProvisioningJobController),
)

router.post(
  '/:organizationId/deliverability-signals',
  withBetterAuth,
  validateAndMerge(CreateDeliverabilitySignalRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(createDeliverabilitySignalController),
)

export default router

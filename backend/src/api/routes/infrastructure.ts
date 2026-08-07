import { Router } from 'express'
import { validateAndMerge } from '../middlewares/validationMiddleware'
import { authenticatedRoute } from './utils'
import {
  withClerkAuth,
  validateMemberOfOrganization,
} from '../middlewares/auth'
import {
  CreateDeliverabilitySignalRequestSchema,
  DeprovisionHetznerMailServerRequestSchema,
  DeprovisionMailServerRequestSchema,
  EnsureClientDnsNamespaceRequestSchema,
  GetProvisioningJobRequestSchema,
  ListPorkbunDomainsRequestSchema,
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
  withClerkAuth,
  validateAndMerge(ListInfrastructureProvidersRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(listInfrastructureProvidersController),
)

router.post(
  '/:organizationId/providers',
  withClerkAuth,
  validateAndMerge(UpsertInfrastructureProviderRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(upsertInfrastructureProviderController),
)

router.post(
  '/:organizationId/providers/:providerId/verify',
  withClerkAuth,
  validateAndMerge(VerifyInfrastructureProviderRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(verifyInfrastructureProviderController),
)

router.get(
  '/:organizationId/porkbun/domains',
  withClerkAuth,
  validateAndMerge(ListPorkbunDomainsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(listPorkbunDomainsController),
)

router.get(
  '/:organizationId/dns-targets',
  withClerkAuth,
  validateAndMerge(ListDnsTargetsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(listDnsTargetsController),
)

router.post(
  '/:organizationId/dns-targets',
  withClerkAuth,
  validateAndMerge(UpsertDnsTargetRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(upsertDnsTargetController),
)

router.post(
  '/:organizationId/clients/:clientId/dns-namespace',
  withClerkAuth,
  validateAndMerge(EnsureClientDnsNamespaceRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(ensureClientDnsNamespaceController),
)

router.post(
  '/:organizationId/provision/hetzner-mail-server',
  withClerkAuth,
  validateAndMerge(ProvisionHetznerMailServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(provisionHetznerMailServerController),
)

router.post(
  '/:organizationId/provision/mail-server',
  withClerkAuth,
  validateAndMerge(ProvisionMailServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(provisionMailServerController),
)

router.post(
  '/:organizationId/deprovision/hetzner-mail-server',
  withClerkAuth,
  validateAndMerge(DeprovisionHetznerMailServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(deprovisionHetznerMailServerController),
)

router.post(
  '/:organizationId/deprovision/mail-server',
  withClerkAuth,
  validateAndMerge(DeprovisionMailServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(deprovisionMailServerController),
)

router.get(
  '/:organizationId/provisioning-jobs',
  withClerkAuth,
  validateAndMerge(ListProvisioningJobsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(listProvisioningJobsController),
)

router.get(
  '/:organizationId/provisioning-jobs/:jobId',
  withClerkAuth,
  validateAndMerge(GetProvisioningJobRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getProvisioningJobController),
)

router.post(
  '/:organizationId/deliverability-signals',
  withClerkAuth,
  validateAndMerge(CreateDeliverabilitySignalRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(createDeliverabilitySignalController),
)

export default router

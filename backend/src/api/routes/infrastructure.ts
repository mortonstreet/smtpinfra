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
  EnsureClientDnsNamespaceRequestSchema,
  GetProvisioningJobRequestSchema,
  ListDnsTargetsRequestSchema,
  ListInfrastructureProvidersRequestSchema,
  ListProvisioningJobsRequestSchema,
  ProvisionHetznerMailServerRequestSchema,
  UpsertDnsTargetRequestSchema,
  UpsertInfrastructureProviderRequestSchema,
  VerifyInfrastructureProviderRequestSchema,
} from '@shared/types/src/requests/infrastructure'
import {
  createDeliverabilitySignalController,
  deprovisionHetznerMailServerController,
  ensureClientDnsNamespaceController,
  getProvisioningJobController,
  listDnsTargetsController,
  listInfrastructureProvidersController,
  listProvisioningJobsController,
  provisionHetznerMailServerController,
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
  '/:organizationId/deprovision/hetzner-mail-server',
  withBetterAuth,
  validateAndMerge(DeprovisionHetznerMailServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(deprovisionHetznerMailServerController),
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

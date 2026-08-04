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
  DeprovisionContaboMailServerRequestSchema,
  EnsureClientDnsNamespaceRequestSchema,
  GetProvisioningJobRequestSchema,
  ListDnsTargetsRequestSchema,
  ListInfrastructureProvidersRequestSchema,
  ListProvisioningJobsRequestSchema,
  ProvisionHetznerMailServerRequestSchema,
  ProvisionContaboMailServerRequestSchema,
  ReinstallContaboMailServerRequestSchema,
  UpsertDnsTargetRequestSchema,
  UpsertInfrastructureProviderRequestSchema,
  VerifyInfrastructureProviderRequestSchema,
} from '@shared/types/src/requests/infrastructure'
import {
  createDeliverabilitySignalController,
  deprovisionHetznerMailServerController,
  deprovisionContaboMailServerController,
  ensureClientDnsNamespaceController,
  getProvisioningJobController,
  listDnsTargetsController,
  listInfrastructureProvidersController,
  listProvisioningJobsController,
  provisionHetznerMailServerController,
  provisionContaboMailServerController,
  reinstallContaboMailServerController,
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

router.post(
  '/:organizationId/provision/contabo-mail-server',
  withBetterAuth,
  validateAndMerge(ProvisionContaboMailServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(provisionContaboMailServerController),
)

router.post(
  '/:organizationId/reinstall/contabo-mail-server',
  withBetterAuth,
  validateAndMerge(ReinstallContaboMailServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(reinstallContaboMailServerController),
)

router.post(
  '/:organizationId/deprovision/contabo-mail-server',
  withBetterAuth,
  validateAndMerge(DeprovisionContaboMailServerRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(deprovisionContaboMailServerController),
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

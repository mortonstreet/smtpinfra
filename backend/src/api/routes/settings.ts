import { Router } from 'express'
import { validateAndMerge } from '../middlewares/validationMiddleware'
import { authenticatedRoute } from './utils'
import {
  withBetterAuth,
  validateMemberOfOrganization,
  validateMemberOfOrganizationIs,
} from '../middlewares/auth'
import { OrganizationRole } from '@shared/types/src/organization'
import {
  GetWorkspaceSettingsRequestSchema,
  UpdateWorkspaceSettingsRequestSchema,
  ListClientsRequestSchema,
  CreateClientRequestSchema,
  UpdateClientRequestSchema,
  DeleteClientRequestSchema,
  VerifyClientSmartleadRequestSchema,
  ListIntegrationsRequestSchema,
  CreateIntegrationRequestSchema,
  UpdateIntegrationRequestSchema,
  DeleteIntegrationRequestSchema,
  VerifyIntegrationRequestSchema,
  ListApiKeysRequestSchema,
  CreateApiKeyRequestSchema,
  DeleteApiKeyRequestSchema,
} from '@shared/types/src'
import {
  getWorkspaceSettingsController,
  updateWorkspaceSettingsController,
  listClientsController,
  createClientController,
  updateClientController,
  deleteClientController,
  verifyClientSmartleadController,
  listIntegrationsController,
  createIntegrationController,
  updateIntegrationController,
  deleteIntegrationController,
  verifyIntegrationController,
  listApiKeysController,
  createApiKeyController,
  deleteApiKeyController,
} from '@/api/controllers/settings.controller'

const router = Router()

// Workspace Settings Routes
router.get(
  '/:organizationId/settings',
  withBetterAuth,
  validateAndMerge(GetWorkspaceSettingsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getWorkspaceSettingsController),
)

router.patch(
  '/:organizationId/settings',
  withBetterAuth,
  validateAndMerge(UpdateWorkspaceSettingsRequestSchema),
  validateMemberOfOrganizationIs([
    OrganizationRole.ADMIN,
    OrganizationRole.OWNER,
  ]),
  authenticatedRoute(updateWorkspaceSettingsController),
)

router.get(
  '/:organizationId/clients',
  withBetterAuth,
  validateAndMerge(ListClientsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(listClientsController),
)

router.post(
  '/:organizationId/clients',
  withBetterAuth,
  validateAndMerge(CreateClientRequestSchema),
  validateMemberOfOrganizationIs([
    OrganizationRole.ADMIN,
    OrganizationRole.OWNER,
  ]),
  authenticatedRoute(createClientController),
)

router.patch(
  '/:organizationId/clients/:clientId',
  withBetterAuth,
  validateAndMerge(UpdateClientRequestSchema),
  validateMemberOfOrganizationIs([
    OrganizationRole.ADMIN,
    OrganizationRole.OWNER,
  ]),
  authenticatedRoute(updateClientController),
)

router.delete(
  '/:organizationId/clients/:clientId',
  withBetterAuth,
  validateAndMerge(DeleteClientRequestSchema),
  validateMemberOfOrganizationIs([
    OrganizationRole.ADMIN,
    OrganizationRole.OWNER,
  ]),
  authenticatedRoute(deleteClientController),
)

router.post(
  '/:organizationId/clients/:clientId/smartlead/verify',
  withBetterAuth,
  validateAndMerge(VerifyClientSmartleadRequestSchema),
  validateMemberOfOrganizationIs([
    OrganizationRole.ADMIN,
    OrganizationRole.OWNER,
  ]),
  authenticatedRoute(verifyClientSmartleadController),
)

// Integration Routes
router.get(
  '/:organizationId/integrations',
  withBetterAuth,
  validateAndMerge(ListIntegrationsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(listIntegrationsController),
)

router.post(
  '/:organizationId/integrations',
  withBetterAuth,
  validateAndMerge(CreateIntegrationRequestSchema),
  validateMemberOfOrganizationIs([
    OrganizationRole.ADMIN,
    OrganizationRole.OWNER,
  ]),
  authenticatedRoute(createIntegrationController),
)

router.patch(
  '/:organizationId/integrations/:provider',
  withBetterAuth,
  validateAndMerge(UpdateIntegrationRequestSchema),
  validateMemberOfOrganizationIs([
    OrganizationRole.ADMIN,
    OrganizationRole.OWNER,
  ]),
  authenticatedRoute(updateIntegrationController),
)

router.delete(
  '/:organizationId/integrations/:provider',
  withBetterAuth,
  validateAndMerge(DeleteIntegrationRequestSchema),
  validateMemberOfOrganizationIs([
    OrganizationRole.ADMIN,
    OrganizationRole.OWNER,
  ]),
  authenticatedRoute(deleteIntegrationController),
)

router.post(
  '/:organizationId/integrations/:provider/verify',
  withBetterAuth,
  validateAndMerge(VerifyIntegrationRequestSchema),
  validateMemberOfOrganizationIs([
    OrganizationRole.ADMIN,
    OrganizationRole.OWNER,
  ]),
  authenticatedRoute(verifyIntegrationController),
)

// API Key Routes
router.get(
  '/:organizationId/api-keys',
  withBetterAuth,
  validateAndMerge(ListApiKeysRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(listApiKeysController),
)

router.post(
  '/:organizationId/api-keys',
  withBetterAuth,
  validateAndMerge(CreateApiKeyRequestSchema),
  validateMemberOfOrganization, // All members can create API keys
  authenticatedRoute(createApiKeyController),
)

router.delete(
  '/:organizationId/api-keys/:keyId',
  withBetterAuth,
  validateAndMerge(DeleteApiKeyRequestSchema),
  validateMemberOfOrganizationIs([
    OrganizationRole.ADMIN,
    OrganizationRole.OWNER,
  ]),
  authenticatedRoute(deleteApiKeyController),
)

export default router

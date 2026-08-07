import { Router } from 'express'
import { validateAndMerge } from '../middlewares/validationMiddleware'
import { authenticatedRoute } from './utils'
import {
  withClerkAuth,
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
  withClerkAuth,
  validateAndMerge(GetWorkspaceSettingsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getWorkspaceSettingsController),
)

router.patch(
  '/:organizationId/settings',
  withClerkAuth,
  validateAndMerge(UpdateWorkspaceSettingsRequestSchema),
  validateMemberOfOrganizationIs([
    OrganizationRole.ADMIN,
    OrganizationRole.OWNER,
  ]),
  authenticatedRoute(updateWorkspaceSettingsController),
)

router.get(
  '/:organizationId/clients',
  withClerkAuth,
  validateAndMerge(ListClientsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(listClientsController),
)

router.post(
  '/:organizationId/clients',
  withClerkAuth,
  validateAndMerge(CreateClientRequestSchema),
  validateMemberOfOrganizationIs([
    OrganizationRole.ADMIN,
    OrganizationRole.OWNER,
  ]),
  authenticatedRoute(createClientController),
)

router.patch(
  '/:organizationId/clients/:clientId',
  withClerkAuth,
  validateAndMerge(UpdateClientRequestSchema),
  validateMemberOfOrganizationIs([
    OrganizationRole.ADMIN,
    OrganizationRole.OWNER,
  ]),
  authenticatedRoute(updateClientController),
)

router.delete(
  '/:organizationId/clients/:clientId',
  withClerkAuth,
  validateAndMerge(DeleteClientRequestSchema),
  validateMemberOfOrganizationIs([
    OrganizationRole.ADMIN,
    OrganizationRole.OWNER,
  ]),
  authenticatedRoute(deleteClientController),
)

router.post(
  '/:organizationId/clients/:clientId/smartlead/verify',
  withClerkAuth,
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
  withClerkAuth,
  validateAndMerge(ListIntegrationsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(listIntegrationsController),
)

router.post(
  '/:organizationId/integrations',
  withClerkAuth,
  validateAndMerge(CreateIntegrationRequestSchema),
  validateMemberOfOrganizationIs([
    OrganizationRole.ADMIN,
    OrganizationRole.OWNER,
  ]),
  authenticatedRoute(createIntegrationController),
)

router.patch(
  '/:organizationId/integrations/:provider',
  withClerkAuth,
  validateAndMerge(UpdateIntegrationRequestSchema),
  validateMemberOfOrganizationIs([
    OrganizationRole.ADMIN,
    OrganizationRole.OWNER,
  ]),
  authenticatedRoute(updateIntegrationController),
)

router.delete(
  '/:organizationId/integrations/:provider',
  withClerkAuth,
  validateAndMerge(DeleteIntegrationRequestSchema),
  validateMemberOfOrganizationIs([
    OrganizationRole.ADMIN,
    OrganizationRole.OWNER,
  ]),
  authenticatedRoute(deleteIntegrationController),
)

router.post(
  '/:organizationId/integrations/:provider/verify',
  withClerkAuth,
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
  withClerkAuth,
  validateAndMerge(ListApiKeysRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(listApiKeysController),
)

router.post(
  '/:organizationId/api-keys',
  withClerkAuth,
  validateAndMerge(CreateApiKeyRequestSchema),
  validateMemberOfOrganization, // All members can create API keys
  authenticatedRoute(createApiKeyController),
)

router.delete(
  '/:organizationId/api-keys/:keyId',
  withClerkAuth,
  validateAndMerge(DeleteApiKeyRequestSchema),
  validateMemberOfOrganizationIs([
    OrganizationRole.ADMIN,
    OrganizationRole.OWNER,
  ]),
  authenticatedRoute(deleteApiKeyController),
)

export default router

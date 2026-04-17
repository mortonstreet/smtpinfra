import { AuthRequestHandler } from '@/types/handlers'
import * as settingsService from '@/services/settings.service'
import {
  GetWorkspaceSettingsRequest,
  UpdateWorkspaceSettingsRequest,
  ListIntegrationsRequest,
  ListClientsRequest,
  CreateClientRequest,
  UpdateClientRequest,
  DeleteClientRequest,
  VerifyClientSmartleadRequest,
  CreateIntegrationRequest,
  UpdateIntegrationRequest,
  DeleteIntegrationRequest,
  VerifyIntegrationRequest,
  ListApiKeysRequest,
  CreateApiKeyRequest,
  DeleteApiKeyRequest,
} from '@shared/types/src'

// Workspace Settings Controllers
export const getWorkspaceSettingsController: AuthRequestHandler<
  GetWorkspaceSettingsRequest
> = async (req, res) => {
  const settings = await settingsService.getWorkspaceSettings(
    req.validated.organizationId,
  )
  return res.json({ settings })
}

export const updateWorkspaceSettingsController: AuthRequestHandler<
  UpdateWorkspaceSettingsRequest
> = async (req, res) => {
  const settings = await settingsService.updateWorkspaceSettings(
    req.validated.organizationId,
    req.validated.settings,
  )
  return res.json({ settings })
}

export const listClientsController: AuthRequestHandler<
  ListClientsRequest
> = async (req, res) => {
  const clients = await settingsService.listClients(
    req.validated.organizationId,
    {
      search: req.validated.search,
      limit: req.validated.limit,
    },
  )
  return res.json({ clients })
}

export const createClientController: AuthRequestHandler<
  CreateClientRequest
> = async (req, res) => {
  const client = await settingsService.createClient(
    req.validated.organizationId,
    {
      name: req.validated.name,
      description: req.validated.description,
      primaryDomain: req.validated.primaryDomain,
      privacyPolicyUrl: req.validated.privacyPolicyUrl,
      whoisStatus: req.validated.whoisStatus,
      smartleadApiKey: req.validated.smartleadApiKey,
    },
  )
  return res.status(201).json({ client })
}

export const updateClientController: AuthRequestHandler<
  UpdateClientRequest
> = async (req, res) => {
  try {
    const client = await settingsService.updateClient(
      req.validated.organizationId,
      req.validated.clientId,
      {
        name: req.validated.name,
        description: req.validated.description,
        primaryDomain: req.validated.primaryDomain,
        privacyPolicyUrl: req.validated.privacyPolicyUrl,
        whoisStatus: req.validated.whoisStatus,
        smartleadApiKey: req.validated.smartleadApiKey,
        clearSmartleadApiKey: req.validated.clearSmartleadApiKey,
        smartleadIsActive: req.validated.smartleadIsActive,
      },
    )
    return res.json({ client })
  } catch (error) {
    if (error instanceof Error && error.message === 'Client not found') {
      return res.status(404).json({ error: error.message })
    }
    throw error
  }
}

export const deleteClientController: AuthRequestHandler<
  DeleteClientRequest
> = async (req, res) => {
  try {
    await settingsService.deleteClient(
      req.validated.organizationId,
      req.validated.clientId,
    )
    return res.status(204).send()
  } catch (error) {
    if (error instanceof Error && error.message === 'Client not found') {
      return res.status(404).json({ error: error.message })
    }
    throw error
  }
}

export const verifyClientSmartleadController: AuthRequestHandler<
  VerifyClientSmartleadRequest
> = async (req, res) => {
  try {
    const result = await settingsService.verifyClientSmartlead(
      req.validated.organizationId,
      req.validated.clientId,
    )
    return res.json(result)
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'Client not found' ||
        error.message === 'Client Smartlead integration not configured')
    ) {
      return res.status(404).json({ error: error.message })
    }
    throw error
  }
}

// Integration Controllers
export const listIntegrationsController: AuthRequestHandler<
  ListIntegrationsRequest
> = async (req, res) => {
  const integrations = await settingsService.listIntegrations(
    req.validated.organizationId,
  )
  return res.json({ integrations })
}

export const createIntegrationController: AuthRequestHandler<
  CreateIntegrationRequest
> = async (req, res) => {
  try {
    const integration = await settingsService.createIntegration(
      req.validated.organizationId,
      req.validated.provider,
      req.validated.apiKey,
    )
    return res.status(201).json({ integration })
  } catch (error) {
    if (error instanceof Error && error.message.includes('already exists')) {
      return res.status(409).json({ error: error.message })
    }
    throw error
  }
}

export const updateIntegrationController: AuthRequestHandler<
  UpdateIntegrationRequest
> = async (req, res) => {
  const integration = await settingsService.updateIntegration(
    req.validated.organizationId,
    req.validated.provider,
    {
      apiKey: req.validated.apiKey,
      isActive: req.validated.isActive,
    },
  )
  return res.json({ integration })
}

export const deleteIntegrationController: AuthRequestHandler<
  DeleteIntegrationRequest
> = async (req, res) => {
  await settingsService.deleteIntegration(
    req.validated.organizationId,
    req.validated.provider,
  )
  return res.status(204).send()
}

export const verifyIntegrationController: AuthRequestHandler<
  VerifyIntegrationRequest
> = async (req, res) => {
  try {
    const result = await settingsService.verifyIntegration(
      req.validated.organizationId,
      req.validated.provider,
    )
    return res.json(result)
  } catch (error) {
    if (error instanceof Error && error.message.includes('not found')) {
      return res.status(404).json({ error: error.message })
    }
    throw error
  }
}

// API Key Controllers
export const listApiKeysController: AuthRequestHandler<
  ListApiKeysRequest
> = async (req, res) => {
  const apiKeys = await settingsService.listApiKeys(
    req.validated.organizationId,
  )
  return res.json({ apiKeys })
}

export const createApiKeyController: AuthRequestHandler<
  CreateApiKeyRequest
> = async (req, res) => {
  const expiresAt = req.validated.expiresAt
    ? new Date(req.validated.expiresAt)
    : undefined
  const apiKey = await settingsService.createApiKey(
    req.validated.organizationId,
    req.validated.name,
    expiresAt,
  )
  return res.status(201).json({ apiKey })
}

export const deleteApiKeyController: AuthRequestHandler<
  DeleteApiKeyRequest
> = async (req, res) => {
  await settingsService.deleteApiKey(
    req.validated.organizationId,
    req.validated.keyId,
  )
  return res.status(204).send()
}

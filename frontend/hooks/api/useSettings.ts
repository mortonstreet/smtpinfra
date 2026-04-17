'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useActiveOrganization } from '@/lib/auth-client'
import { ENDPOINTS, QUERY_KEYS } from '@/lib/config'
import { get, patch, post, del } from '@/lib/api'
import {
  WorkspaceSettings,
  Integration,
  Client,
  ApiKeyInfo,
  ApiKeyWithSecret,
  IntegrationProvider,
  WhoisStatus,
} from '@shared/types/src'

// Workspace Settings Hooks
interface SettingsResponse {
  settings: WorkspaceSettings
}

export function useWorkspaceSettings() {
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id

  return useQuery({
    queryKey: QUERY_KEYS.workspaceSettings(orgId),
    queryFn: async () => {
      const result = await get<SettingsResponse>(
        ENDPOINTS.WORKSPACES.SETTINGS(orgId!),
      )
      return result.settings
    },
    enabled: !!orgId,
  })
}

export function useUpdateWorkspaceSettings() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()

  return useMutation({
    mutationFn: async (settings: Partial<WorkspaceSettings>) => {
      if (!activeOrganization?.id) throw new Error('No active organization')
      const result = await patch<SettingsResponse>(
        ENDPOINTS.WORKSPACES.SETTINGS(activeOrganization.id),
        { settings },
      )
      return result.settings
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.workspaceSettings(activeOrganization?.id),
      })
    },
  })
}

// Integration Hooks
interface IntegrationsResponse {
  integrations: Integration[]
}

interface ClientsResponse {
  clients: Client[]
}

interface IntegrationResponse {
  integration: Integration
}

interface VerifyIntegrationResponse {
  success: boolean
  message: string
}

interface ClientResponse {
  client: Client
}

export function useIntegrations() {
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id

  return useQuery({
    queryKey: QUERY_KEYS.workspaceIntegrations(orgId),
    queryFn: async () => {
      const result = await get<IntegrationsResponse>(
        ENDPOINTS.WORKSPACES.INTEGRATIONS.LIST(orgId!),
      )
      return result.integrations
    },
    enabled: !!orgId,
  })
}

export function useClients(search?: string, limit?: number) {
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id
  const filters = {
    ...(search ? { search } : {}),
    ...(limit ? { limit } : {}),
  }
  const queryFilters = Object.keys(filters).length > 0 ? filters : undefined

  return useQuery({
    queryKey: QUERY_KEYS.workspaceClients(orgId, queryFilters),
    queryFn: async () => {
      const result = await get<ClientsResponse>(
        ENDPOINTS.WORKSPACES.CLIENTS.LIST(orgId!, queryFilters),
      )
      return result.clients
    },
    enabled: !!orgId,
  })
}

export function useCreateClient() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()

  return useMutation({
    mutationFn: async (params: {
      name: string
      description?: string
      primaryDomain?: string
      privacyPolicyUrl?: string
      whoisStatus?: WhoisStatus
      smartleadApiKey?: string
    }) => {
      if (!activeOrganization?.id) throw new Error('No active organization')
      const result = await post<ClientResponse>(
        ENDPOINTS.WORKSPACES.CLIENTS.CREATE(activeOrganization.id),
        params,
      )
      return result.client
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.workspaceClients(activeOrganization?.id),
      })
    },
  })
}

export function useUpdateClient() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()

  return useMutation({
    mutationFn: async (params: {
      clientId: string
      name?: string
      description?: string | null
      primaryDomain?: string | null
      privacyPolicyUrl?: string | null
      whoisStatus?: WhoisStatus
      smartleadApiKey?: string
      clearSmartleadApiKey?: boolean
      smartleadIsActive?: boolean
    }) => {
      if (!activeOrganization?.id) throw new Error('No active organization')
      const { clientId, ...data } = params
      const result = await patch<ClientResponse>(
        ENDPOINTS.WORKSPACES.CLIENTS.UPDATE(activeOrganization.id, clientId),
        data,
      )
      return result.client
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.workspaceClients(activeOrganization?.id),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.servers(activeOrganization?.id),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.domains(activeOrganization?.id),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.inboxes(activeOrganization?.id),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.mailboxes(activeOrganization?.id),
      })
    },
  })
}

export function useDeleteClient() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()

  return useMutation({
    mutationFn: async (clientId: string) => {
      if (!activeOrganization?.id) throw new Error('No active organization')
      await del(
        ENDPOINTS.WORKSPACES.CLIENTS.DELETE(activeOrganization.id, clientId),
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.workspaceClients(activeOrganization?.id),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.servers(activeOrganization?.id),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.domains(activeOrganization?.id),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.inboxes(activeOrganization?.id),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.mailboxes(activeOrganization?.id),
      })
    },
  })
}

export function useVerifyClientSmartlead() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()

  return useMutation({
    mutationFn: async (clientId: string) => {
      if (!activeOrganization?.id) throw new Error('No active organization')
      return await post<VerifyIntegrationResponse>(
        ENDPOINTS.WORKSPACES.CLIENTS.VERIFY_SMARTLEAD(
          activeOrganization.id,
          clientId,
        ),
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.workspaceClients(activeOrganization?.id),
      })
    },
  })
}

export function useCreateIntegration() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()

  return useMutation({
    mutationFn: async (params: {
      provider: IntegrationProvider
      apiKey: string
    }) => {
      if (!activeOrganization?.id) throw new Error('No active organization')
      const result = await post<IntegrationResponse>(
        ENDPOINTS.WORKSPACES.INTEGRATIONS.CREATE(activeOrganization.id),
        params,
      )
      return result.integration
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.workspaceIntegrations(activeOrganization?.id),
      })
    },
  })
}

export function useUpdateIntegration() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()

  return useMutation({
    mutationFn: async (params: {
      provider: IntegrationProvider
      apiKey?: string
      isActive?: boolean
    }) => {
      if (!activeOrganization?.id) throw new Error('No active organization')
      const result = await patch<IntegrationResponse>(
        ENDPOINTS.WORKSPACES.INTEGRATIONS.UPDATE(
          activeOrganization.id,
          params.provider,
        ),
        { apiKey: params.apiKey, isActive: params.isActive },
      )
      return result.integration
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.workspaceIntegrations(activeOrganization?.id),
      })
    },
  })
}

export function useDeleteIntegration() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()

  return useMutation({
    mutationFn: async (provider: IntegrationProvider) => {
      if (!activeOrganization?.id) throw new Error('No active organization')
      await del(
        ENDPOINTS.WORKSPACES.INTEGRATIONS.DELETE(
          activeOrganization.id,
          provider,
        ),
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.workspaceIntegrations(activeOrganization?.id),
      })
    },
  })
}

export function useVerifyIntegration() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()

  return useMutation({
    mutationFn: async (provider: IntegrationProvider) => {
      if (!activeOrganization?.id) throw new Error('No active organization')
      const result = await post<VerifyIntegrationResponse>(
        ENDPOINTS.WORKSPACES.INTEGRATIONS.VERIFY(
          activeOrganization.id,
          provider,
        ),
      )
      return result
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.workspaceIntegrations(activeOrganization?.id),
      })
    },
  })
}

// API Key Hooks
interface ApiKeysResponse {
  apiKeys: ApiKeyInfo[]
}

interface CreateApiKeyResponse {
  apiKey: ApiKeyWithSecret
}

export function useApiKeys() {
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id

  return useQuery({
    queryKey: QUERY_KEYS.workspaceApiKeys(orgId),
    queryFn: async () => {
      const result = await get<ApiKeysResponse>(
        ENDPOINTS.WORKSPACES.API_KEYS.LIST(orgId!),
      )
      return result.apiKeys
    },
    enabled: !!orgId,
  })
}

export function useCreateApiKey() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()

  return useMutation({
    mutationFn: async (params: { name: string; expiresAt?: string }) => {
      if (!activeOrganization?.id) throw new Error('No active organization')
      const result = await post<CreateApiKeyResponse>(
        ENDPOINTS.WORKSPACES.API_KEYS.CREATE(activeOrganization.id),
        params,
      )
      return result.apiKey
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.workspaceApiKeys(activeOrganization?.id),
      })
    },
  })
}

export function useDeleteApiKey() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()

  return useMutation({
    mutationFn: async (keyId: string) => {
      if (!activeOrganization?.id) throw new Error('No active organization')
      await del(
        ENDPOINTS.WORKSPACES.API_KEYS.DELETE(activeOrganization.id, keyId),
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.workspaceApiKeys(activeOrganization?.id),
      })
    },
  })
}

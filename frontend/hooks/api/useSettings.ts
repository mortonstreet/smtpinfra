"use client";

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useActiveOrganization } from '@/lib/auth-client';
import { ENDPOINTS, QUERY_KEYS } from '@/lib/config';
import { get, patch, post, del } from '@/lib/api';
import {
  WorkspaceSettings,
  Integration,
  ApiKeyInfo,
  ApiKeyWithSecret,
  IntegrationProvider
} from '@shared/types/src';

// Workspace Settings Hooks
interface SettingsResponse {
  settings: WorkspaceSettings;
}

export function useWorkspaceSettings() {
  const { data: activeOrganization } = useActiveOrganization();
  const orgId = activeOrganization?.id;

  return useQuery({
    queryKey: QUERY_KEYS.workspaceSettings(orgId),
    queryFn: async () => {
      const result = await get<SettingsResponse>(ENDPOINTS.WORKSPACES.SETTINGS(orgId!));
      return result.settings;
    },
    enabled: !!orgId,
  });
}

export function useUpdateWorkspaceSettings() {
  const queryClient = useQueryClient();
  const { data: activeOrganization } = useActiveOrganization();

  return useMutation({
    mutationFn: async (settings: Partial<WorkspaceSettings>) => {
      if (!activeOrganization?.id) throw new Error('No active organization');
      const result = await patch<SettingsResponse>(
        ENDPOINTS.WORKSPACES.SETTINGS(activeOrganization.id),
        { settings }
      );
      return result.settings;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.workspaceSettings(activeOrganization?.id) });
    },
  });
}

// Integration Hooks
interface IntegrationsResponse {
  integrations: Integration[];
}

interface IntegrationResponse {
  integration: Integration;
}

interface VerifyIntegrationResponse {
  success: boolean;
  message: string;
}

export function useIntegrations() {
  const { data: activeOrganization } = useActiveOrganization();
  const orgId = activeOrganization?.id;

  return useQuery({
    queryKey: QUERY_KEYS.workspaceIntegrations(orgId),
    queryFn: async () => {
      const result = await get<IntegrationsResponse>(ENDPOINTS.WORKSPACES.INTEGRATIONS.LIST(orgId!));
      return result.integrations;
    },
    enabled: !!orgId,
  });
}

export function useCreateIntegration() {
  const queryClient = useQueryClient();
  const { data: activeOrganization } = useActiveOrganization();

  return useMutation({
    mutationFn: async (params: { provider: IntegrationProvider; apiKey: string }) => {
      if (!activeOrganization?.id) throw new Error('No active organization');
      const result = await post<IntegrationResponse>(
        ENDPOINTS.WORKSPACES.INTEGRATIONS.CREATE(activeOrganization.id),
        params
      );
      return result.integration;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.workspaceIntegrations(activeOrganization?.id) });
    },
  });
}

export function useUpdateIntegration() {
  const queryClient = useQueryClient();
  const { data: activeOrganization } = useActiveOrganization();

  return useMutation({
    mutationFn: async (params: { provider: IntegrationProvider; apiKey?: string; isActive?: boolean }) => {
      if (!activeOrganization?.id) throw new Error('No active organization');
      const result = await patch<IntegrationResponse>(
        ENDPOINTS.WORKSPACES.INTEGRATIONS.UPDATE(activeOrganization.id, params.provider),
        { apiKey: params.apiKey, isActive: params.isActive }
      );
      return result.integration;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.workspaceIntegrations(activeOrganization?.id) });
    },
  });
}

export function useDeleteIntegration() {
  const queryClient = useQueryClient();
  const { data: activeOrganization } = useActiveOrganization();

  return useMutation({
    mutationFn: async (provider: IntegrationProvider) => {
      if (!activeOrganization?.id) throw new Error('No active organization');
      await del(ENDPOINTS.WORKSPACES.INTEGRATIONS.DELETE(activeOrganization.id, provider));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.workspaceIntegrations(activeOrganization?.id) });
    },
  });
}

export function useVerifyIntegration() {
  const queryClient = useQueryClient();
  const { data: activeOrganization } = useActiveOrganization();

  return useMutation({
    mutationFn: async (provider: IntegrationProvider) => {
      if (!activeOrganization?.id) throw new Error('No active organization');
      const result = await post<VerifyIntegrationResponse>(
        ENDPOINTS.WORKSPACES.INTEGRATIONS.VERIFY(activeOrganization.id, provider)
      );
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.workspaceIntegrations(activeOrganization?.id) });
    },
  });
}

// API Key Hooks
interface ApiKeysResponse {
  apiKeys: ApiKeyInfo[];
}

interface CreateApiKeyResponse {
  apiKey: ApiKeyWithSecret;
}

export function useApiKeys() {
  const { data: activeOrganization } = useActiveOrganization();
  const orgId = activeOrganization?.id;

  return useQuery({
    queryKey: QUERY_KEYS.workspaceApiKeys(orgId),
    queryFn: async () => {
      const result = await get<ApiKeysResponse>(ENDPOINTS.WORKSPACES.API_KEYS.LIST(orgId!));
      return result.apiKeys;
    },
    enabled: !!orgId,
  });
}

export function useCreateApiKey() {
  const queryClient = useQueryClient();
  const { data: activeOrganization } = useActiveOrganization();

  return useMutation({
    mutationFn: async (params: { name: string; expiresAt?: string }) => {
      if (!activeOrganization?.id) throw new Error('No active organization');
      const result = await post<CreateApiKeyResponse>(
        ENDPOINTS.WORKSPACES.API_KEYS.CREATE(activeOrganization.id),
        params
      );
      return result.apiKey;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.workspaceApiKeys(activeOrganization?.id) });
    },
  });
}

export function useDeleteApiKey() {
  const queryClient = useQueryClient();
  const { data: activeOrganization } = useActiveOrganization();

  return useMutation({
    mutationFn: async (keyId: string) => {
      if (!activeOrganization?.id) throw new Error('No active organization');
      await del(ENDPOINTS.WORKSPACES.API_KEYS.DELETE(activeOrganization.id, keyId));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.workspaceApiKeys(activeOrganization?.id) });
    },
  });
}

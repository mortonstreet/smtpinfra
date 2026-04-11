"use client";

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { get, del } from '@/lib/api';
import { QUERY_KEYS, ENDPOINTS, env } from '@/lib/config';
import {
  LogsResponse,
  EmailSendLogsResponse,
  ServerConnectionLogsResponse,
  BounceLogsResponse,
  LogStatsResponse,
  LogCleanupResponse,
  DBLog,
  DBEmailSendLog,
  DBServerConnectionLog,
  DBBounceLog,
} from '@shared/types/src';

// =====================================================
// Filter Types
// =====================================================

export interface LogFilters {
  level?: string;
  category?: string;
  search?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  limit?: number;
}

export interface EmailSendLogFilters {
  status?: string;
  inboxId?: string;
  campaignId?: string;
  provider?: string;
  search?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  limit?: number;
}

export interface ServerConnectionLogFilters {
  serverId?: string;
  status?: string;
  connectionType?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  limit?: number;
}

export interface BounceLogFilters {
  inboxId?: string;
  bounceType?: string;
  search?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  limit?: number;
}

// =====================================================
// Helper to build query string
// =====================================================

const buildQueryString = (
  baseUrl: string,
  filters?: Record<string, unknown>,
) => {
  if (!filters) return baseUrl;

  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      params.set(key, String(value));
    }
  });

  const queryString = params.toString();
  if (!queryString) return baseUrl;

  return baseUrl.includes('?')
    ? `${baseUrl}&${queryString}`
    : `${baseUrl}?${queryString}`;
};

// =====================================================
// General Logs
// =====================================================

export function useLogs(orgId: string | undefined, filters?: LogFilters) {
  return useQuery<LogsResponse>({
    queryKey: QUERY_KEYS.logs(orgId, filters as Record<string, unknown> | undefined),
    queryFn: async () => {
      if (!orgId) throw new Error('Organization ID required');
      const url = buildQueryString(ENDPOINTS.LOGS.LIST(orgId), filters as Record<string, unknown>);
      return await get<LogsResponse>(url);
    },
    enabled: !!orgId,
  });
}

export function useLog(orgId: string | undefined, logId: string | undefined) {
  return useQuery<DBLog>({
    queryKey: QUERY_KEYS.log(orgId, logId),
    queryFn: async () => {
      if (!orgId || !logId) throw new Error('Organization ID and Log ID required');
      return await get<DBLog>(ENDPOINTS.LOGS.GET(orgId, logId));
    },
    enabled: !!orgId && !!logId,
  });
}

export function useLogStats(orgId: string | undefined) {
  return useQuery<LogStatsResponse>({
    queryKey: QUERY_KEYS.logsStats(orgId),
    queryFn: async () => {
      if (!orgId) throw new Error('Organization ID required');
      return await get<LogStatsResponse>(ENDPOINTS.LOGS.STATS(orgId));
    },
    enabled: !!orgId,
  });
}

// =====================================================
// Email Send Logs
// =====================================================

export function useEmailSendLogs(
  orgId: string | undefined,
  filters?: EmailSendLogFilters,
) {
  return useQuery<EmailSendLogsResponse>({
    queryKey: QUERY_KEYS.emailSendLogs(orgId, filters as Record<string, unknown>),
    queryFn: async () => {
      if (!orgId) throw new Error('Organization ID required');
      const url = buildQueryString(ENDPOINTS.LOGS.EMAIL.LIST(orgId), filters as Record<string, unknown>);
      return await get<EmailSendLogsResponse>(url);
    },
    enabled: !!orgId,
  });
}

export function useEmailSendLog(
  orgId: string | undefined,
  logId: string | undefined,
) {
  return useQuery<DBEmailSendLog>({
    queryKey: QUERY_KEYS.emailSendLog(orgId, logId),
    queryFn: async () => {
      if (!orgId || !logId) throw new Error('Organization ID and Log ID required');
      return await get<DBEmailSendLog>(ENDPOINTS.LOGS.EMAIL.GET(orgId, logId));
    },
    enabled: !!orgId && !!logId,
  });
}

// =====================================================
// Server Connection Logs
// =====================================================

export function useServerConnectionLogs(
  orgId: string | undefined,
  filters?: ServerConnectionLogFilters,
) {
  return useQuery<ServerConnectionLogsResponse>({
    queryKey: QUERY_KEYS.serverConnectionLogs(orgId, filters as Record<string, unknown>),
    queryFn: async () => {
      if (!orgId) throw new Error('Organization ID required');
      const url = buildQueryString(ENDPOINTS.LOGS.SERVER.LIST(orgId), filters as Record<string, unknown>);
      return await get<ServerConnectionLogsResponse>(url);
    },
    enabled: !!orgId,
  });
}

export function useServerConnectionLog(
  orgId: string | undefined,
  logId: string | undefined,
) {
  return useQuery<DBServerConnectionLog>({
    queryKey: QUERY_KEYS.serverConnectionLog(orgId, logId),
    queryFn: async () => {
      if (!orgId || !logId) throw new Error('Organization ID and Log ID required');
      return await get<DBServerConnectionLog>(ENDPOINTS.LOGS.SERVER.GET(orgId, logId));
    },
    enabled: !!orgId && !!logId,
  });
}

// =====================================================
// Bounce Logs
// =====================================================

export function useBounceLogs(
  orgId: string | undefined,
  filters?: BounceLogFilters,
) {
  return useQuery<BounceLogsResponse>({
    queryKey: QUERY_KEYS.bounceLogs(orgId, filters as Record<string, unknown>),
    queryFn: async () => {
      if (!orgId) throw new Error('Organization ID required');
      const url = buildQueryString(ENDPOINTS.LOGS.BOUNCES.LIST(orgId), filters as Record<string, unknown>);
      return await get<BounceLogsResponse>(url);
    },
    enabled: !!orgId,
  });
}

export function useBounceLog(
  orgId: string | undefined,
  logId: string | undefined,
) {
  return useQuery<DBBounceLog>({
    queryKey: QUERY_KEYS.bounceLog(orgId, logId),
    queryFn: async () => {
      if (!orgId || !logId) throw new Error('Organization ID and Log ID required');
      return await get<DBBounceLog>(ENDPOINTS.LOGS.BOUNCES.GET(orgId, logId));
    },
    enabled: !!orgId && !!logId,
  });
}

// =====================================================
// Mutations
// =====================================================

export function useCleanupLogs(orgId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation<LogCleanupResponse, Error, { olderThanDays: number }>({
    mutationFn: async ({ olderThanDays }) => {
      if (!orgId) throw new Error('Organization ID required');
      const baseUrl = ENDPOINTS.LOGS.CLEANUP(orgId);
      const url = baseUrl.includes('?')
        ? `${baseUrl}&olderThanDays=${olderThanDays}`
        : `${baseUrl}?olderThanDays=${olderThanDays}`;
      return await del<LogCleanupResponse>(url);
    },
    onSuccess: () => {
      // Invalidate all log queries for this organization
      queryClient.invalidateQueries({
        predicate: (query) =>
          Array.isArray(query.queryKey) &&
          query.queryKey[0] === 'logs' &&
          query.queryKey[1] === orgId,
      });
    },
  });
}

// =====================================================
// Export Helper
// =====================================================

export function useExportLogs(orgId: string | undefined) {
  return useMutation<
    Blob,
    Error,
    { type?: 'all' | 'email' | 'server' | 'bounce'; startDate?: string; endDate?: string }
  >({
    mutationFn: async ({ type = 'all', startDate, endDate }) => {
      if (!orgId) throw new Error('Organization ID required');

      let url = ENDPOINTS.LOGS.EXPORT(orgId);
      const params = new URLSearchParams();
      if (type) params.set('type', type);
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);

      const queryString = params.toString();
      if (queryString) {
        url = url.includes('?')
          ? `${url}&${queryString}`
          : `${url}?${queryString}`;
      }

      // Fetch as blob for file download
      const response = await fetch(`${env.API_URL.toString()}${url}`, {
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error('Failed to export logs');
      }

      return await response.blob();
    },
  });
}

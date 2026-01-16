"use client";

import { useQuery } from '@tanstack/react-query';
import { useActiveOrganization } from '@/lib/auth-client';
import { ENDPOINTS, QUERY_KEYS } from '@/lib/config';
import { get } from '@/lib/api';
import type {
  DashboardOverviewResponse,
  DashboardTimelineResponse,
  DashboardCampaignsResponse,
  DashboardInfrastructureResponse,
} from '@shared/types/src';

interface UseDashboardOverviewParams {
  start: string;
  end: string;
  comparePrevious?: boolean;
}

export function useDashboardOverview(params: UseDashboardOverviewParams) {
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useQuery({
    queryKey: QUERY_KEYS.dashboardOverview(orgId, params.start, params.end),
    queryFn: async () => {
      const queryParams = new URLSearchParams({
        start: params.start,
        end: params.end,
        comparePrevious: String(params.comparePrevious ?? false),
      });
      return get<DashboardOverviewResponse>(
        `${ENDPOINTS.DASHBOARD.OVERVIEW(orgId!)}?${queryParams}`
      );
    },
    enabled: !!orgId && !!params.start && !!params.end,
  });
}

interface UseDashboardTimelineParams {
  start: string;
  end: string;
  granularity?: 'hour' | 'day' | 'week';
}

export function useDashboardTimeline(params: UseDashboardTimelineParams) {
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useQuery({
    queryKey: QUERY_KEYS.dashboardTimeline(orgId, params.start, params.end, params.granularity),
    queryFn: async () => {
      const queryParams = new URLSearchParams({
        start: params.start,
        end: params.end,
        granularity: params.granularity ?? 'day',
      });
      return get<DashboardTimelineResponse>(
        `${ENDPOINTS.DASHBOARD.TIMELINE(orgId!)}?${queryParams}`
      );
    },
    enabled: !!orgId && !!params.start && !!params.end,
  });
}

interface UseDashboardCampaignsParams {
  start: string;
  end: string;
  page?: number;
  limit?: number;
}

export function useDashboardCampaigns(params: UseDashboardCampaignsParams) {
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useQuery({
    queryKey: QUERY_KEYS.dashboardCampaigns(orgId, params.start, params.end, params.page),
    queryFn: async () => {
      const queryParams = new URLSearchParams({
        start: params.start,
        end: params.end,
        page: String(params.page ?? 1),
        limit: String(params.limit ?? 10),
      });
      return get<DashboardCampaignsResponse>(
        `${ENDPOINTS.DASHBOARD.CAMPAIGNS(orgId!)}?${queryParams}`
      );
    },
    enabled: !!orgId && !!params.start && !!params.end,
  });
}

export function useDashboardInfrastructure() {
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useQuery({
    queryKey: QUERY_KEYS.dashboardInfrastructure(orgId),
    queryFn: async () => {
      return get<DashboardInfrastructureResponse>(
        ENDPOINTS.DASHBOARD.INFRASTRUCTURE(orgId!)
      );
    },
    enabled: !!orgId,
  });
}

export function useDashboardExportUrl(params: {
  start: string;
  end: string;
  format: 'csv' | 'json';
}) {
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  if (!orgId) return null;

  const queryParams = new URLSearchParams({
    start: params.start,
    end: params.end,
    format: params.format,
  });

  return `${ENDPOINTS.DASHBOARD.EXPORT(orgId)}?${queryParams}`;
}

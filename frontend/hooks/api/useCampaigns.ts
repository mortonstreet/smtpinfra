"use client";

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ENDPOINTS, QUERY_KEYS } from '@/lib/config';
import { get, post, patch, del } from '@/lib/api';
import {
  CampaignsResponse,
  CampaignWithRelations,
  SequenceWithVariants,
  InboxForCampaign,
  CampaignLeadWithData,
  CampaignStats,
  SequenceStatsResponse,
  VariantStatsResponse,
  TimelineDataPoint,
  SpintaxPreviewResult,
  SpintaxValidationResult,
  CampaignSchedule,
  CampaignSettings,
  CampaignStatus,
  PaginatedResponse,
  ExtendedCampaignStats,
  ReplyClassification,
} from '@shared/types/src';

// ==========================================
// Campaign CRUD Hooks
// ==========================================

interface CampaignsFilter {
  page?: number;
  limit?: number;
  status?: CampaignStatus;
  search?: string;
  organizationId?: string;
}

export function useCampaigns(filters?: CampaignsFilter) {
  const params = new URLSearchParams();
  if (filters?.page) params.append('page', String(filters.page));
  if (filters?.limit) params.append('limit', String(filters.limit));
  if (filters?.status) params.append('status', filters.status);
  if (filters?.search) params.append('search', filters.search);
  if (filters?.organizationId) params.append('organizationId', filters.organizationId);

  return useQuery({
    queryKey: QUERY_KEYS.campaigns(filters as Record<string, unknown> | undefined),
    queryFn: async () => {
      const result = await get<CampaignsResponse>(
        `${ENDPOINTS.CAMPAIGNS.LIST()}?${params.toString()}`
      );
      return result;
    },
    enabled: !!filters?.organizationId,
  });
}

export function useCampaign(campaignId: string | undefined) {
  return useQuery({
    queryKey: QUERY_KEYS.campaign(campaignId),
    queryFn: async () => {
      const result = await get<CampaignWithRelations>(ENDPOINTS.CAMPAIGNS.GET(campaignId!));
      return result;
    },
    enabled: !!campaignId,
  });
}

export function useCreateCampaign() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: { name: string; organizationId: string }) => {
      const result = await post<CampaignWithRelations>(ENDPOINTS.CAMPAIGNS.CREATE(), data);
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaigns() });
    },
  });
}

export function useUpdateCampaign(campaignId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: { name?: string; listId?: string | null }) => {
      const result = await patch<CampaignWithRelations>(
        ENDPOINTS.CAMPAIGNS.UPDATE(campaignId),
        { campaignId, ...data }
      );
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaigns() });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaign(campaignId) });
    },
  });
}

export function useDeleteCampaign() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (campaignId: string) => {
      await del(ENDPOINTS.CAMPAIGNS.DELETE(campaignId));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaigns() });
    },
  });
}

export function useDuplicateCampaign() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ campaignId, name }: { campaignId: string; name?: string }) => {
      const result = await post<CampaignWithRelations>(
        ENDPOINTS.CAMPAIGNS.DUPLICATE(campaignId),
        { campaignId, name }
      );
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaigns() });
    },
  });
}

// ==========================================
// Campaign Status Hooks
// ==========================================

export function useStartCampaign() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (campaignId: string) => {
      const result = await post<CampaignWithRelations>(
        ENDPOINTS.CAMPAIGNS.START(campaignId),
        { campaignId }
      );
      return result;
    },
    onSuccess: (_, campaignId) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaigns() });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaign(campaignId) });
    },
  });
}

export function usePauseCampaign() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (campaignId: string) => {
      const result = await post<CampaignWithRelations>(
        ENDPOINTS.CAMPAIGNS.PAUSE(campaignId),
        { campaignId }
      );
      return result;
    },
    onSuccess: (_, campaignId) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaigns() });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaign(campaignId) });
    },
  });
}

export function useResumeCampaign() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (campaignId: string) => {
      const result = await post<CampaignWithRelations>(
        ENDPOINTS.CAMPAIGNS.RESUME(campaignId),
        { campaignId }
      );
      return result;
    },
    onSuccess: (_, campaignId) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaigns() });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaign(campaignId) });
    },
  });
}

export function useStopCampaign() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (campaignId: string) => {
      const result = await post<CampaignWithRelations>(
        ENDPOINTS.CAMPAIGNS.STOP(campaignId),
        { campaignId }
      );
      return result;
    },
    onSuccess: (_, campaignId) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaigns() });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaign(campaignId) });
    },
  });
}

// ==========================================
// Sequences Hooks
// ==========================================

export function useCampaignSequences(campaignId: string | undefined) {
  return useQuery({
    queryKey: QUERY_KEYS.campaignSequences(campaignId),
    queryFn: async () => {
      const result = await get<SequenceWithVariants[]>(
        ENDPOINTS.CAMPAIGNS.SEQUENCES.LIST(campaignId!)
      );
      return result;
    },
    enabled: !!campaignId,
  });
}

interface SequenceInput {
  id?: string;
  stepNumber: number;
  delayDays: number;
  delayHours: number;
  variants: {
    id?: string;
    label: 'A' | 'B' | 'C';
    weight: number;
    subject: string;
    body: string;
  }[];
}

export function useSaveSequences(campaignId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (sequences: SequenceInput[]) => {
      const result = await post<SequenceWithVariants[]>(
        ENDPOINTS.CAMPAIGNS.SEQUENCES.SAVE(campaignId),
        { campaignId, sequences }
      );
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaignSequences(campaignId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaign(campaignId) });
    },
  });
}

export function useDeleteSequence(campaignId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (sequenceId: string) => {
      await del(ENDPOINTS.CAMPAIGNS.SEQUENCES.DELETE(campaignId, sequenceId));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaignSequences(campaignId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaign(campaignId) });
    },
  });
}

// ==========================================
// Campaign Inboxes Hooks
// ==========================================

export function useCampaignInboxes(campaignId: string | undefined, organizationId: string | undefined) {
  return useQuery({
    queryKey: QUERY_KEYS.campaignInboxes(campaignId),
    queryFn: async () => {
      const result = await get<InboxForCampaign[]>(
        `${ENDPOINTS.CAMPAIGNS.INBOXES.LIST(campaignId!)}?organizationId=${organizationId}`
      );
      return result;
    },
    enabled: !!campaignId && !!organizationId,
  });
}

export function useAssignInboxes(campaignId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (inboxIds: string[]) => {
      await post(ENDPOINTS.CAMPAIGNS.INBOXES.ASSIGN(campaignId), { campaignId, inboxIds });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaignInboxes(campaignId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaign(campaignId) });
    },
  });
}

export function useRemoveInbox(campaignId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (inboxId: string) => {
      await del(ENDPOINTS.CAMPAIGNS.INBOXES.REMOVE(campaignId, inboxId));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaignInboxes(campaignId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaign(campaignId) });
    },
  });
}

// ==========================================
// Schedule & Settings Hooks
// ==========================================

export function useUpdateSchedule(campaignId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (schedule: CampaignSchedule) => {
      const result = await patch<CampaignWithRelations>(
        ENDPOINTS.CAMPAIGNS.SCHEDULE(campaignId),
        { campaignId, schedule }
      );
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaign(campaignId) });
    },
  });
}

export function useUpdateSettings(campaignId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (settings: CampaignSettings) => {
      const result = await patch<CampaignWithRelations>(
        ENDPOINTS.CAMPAIGNS.SETTINGS(campaignId),
        { campaignId, settings }
      );
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaign(campaignId) });
    },
  });
}

export function useAssignList(campaignId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (listId: string) => {
      const result = await post<CampaignWithRelations>(
        ENDPOINTS.CAMPAIGNS.LIST_ASSIGN(campaignId),
        { campaignId, listId }
      );
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaign(campaignId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaigns() });
    },
  });
}

// ==========================================
// Campaign Leads Hooks
// ==========================================

interface CampaignLeadsFilter {
  page?: number;
  limit?: number;
  status?: string;
}

export function useCampaignLeads(campaignId: string | undefined, filters?: CampaignLeadsFilter) {
  const params = new URLSearchParams();
  if (filters?.page) params.append('page', String(filters.page));
  if (filters?.limit) params.append('limit', String(filters.limit));
  if (filters?.status) params.append('status', filters.status);

  return useQuery({
    queryKey: QUERY_KEYS.campaignLeads(campaignId, filters as Record<string, unknown> | undefined),
    queryFn: async () => {
      const result = await get<PaginatedResponse<CampaignLeadWithData>>(
        `${ENDPOINTS.CAMPAIGNS.LEADS.LIST(campaignId!)}?${params.toString()}`
      );
      return result;
    },
    enabled: !!campaignId,
  });
}

export function usePauseCampaignLead(campaignId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (leadId: string) => {
      await post(ENDPOINTS.CAMPAIGNS.LEADS.PAUSE(campaignId, leadId), { campaignId, leadId });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['campaigns', 'leads', campaignId] });
    },
  });
}

export function useResumeCampaignLead(campaignId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (leadId: string) => {
      await post(ENDPOINTS.CAMPAIGNS.LEADS.RESUME(campaignId, leadId), { campaignId, leadId });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['campaigns', 'leads', campaignId] });
    },
  });
}

// ==========================================
// Analytics Hooks
// ==========================================

export function useCampaignStats(campaignId: string | undefined) {
  return useQuery({
    queryKey: QUERY_KEYS.campaignStats(campaignId),
    queryFn: async () => {
      const result = await get<CampaignStats>(ENDPOINTS.CAMPAIGNS.STATS.OVERVIEW(campaignId!));
      return result;
    },
    enabled: !!campaignId,
  });
}

export function useCampaignSequenceStats(campaignId: string | undefined) {
  return useQuery({
    queryKey: QUERY_KEYS.campaignSequenceStats(campaignId),
    queryFn: async () => {
      const result = await get<SequenceStatsResponse>(
        ENDPOINTS.CAMPAIGNS.STATS.SEQUENCES(campaignId!)
      );
      return result;
    },
    enabled: !!campaignId,
  });
}

export function useCampaignVariantStats(campaignId: string | undefined) {
  return useQuery({
    queryKey: QUERY_KEYS.campaignVariantStats(campaignId),
    queryFn: async () => {
      const result = await get<VariantStatsResponse>(
        ENDPOINTS.CAMPAIGNS.STATS.VARIANTS(campaignId!)
      );
      return result;
    },
    enabled: !!campaignId,
  });
}

interface TimelineOptions {
  startDate?: string;
  endDate?: string;
  interval?: 'hour' | 'day' | 'week';
}

export function useCampaignTimelineStats(
  campaignId: string | undefined,
  options?: TimelineOptions
) {
  const params = new URLSearchParams();
  if (options?.startDate) params.append('startDate', options.startDate);
  if (options?.endDate) params.append('endDate', options.endDate);
  if (options?.interval) params.append('interval', options.interval);

  return useQuery({
    queryKey: QUERY_KEYS.campaignTimelineStats(
      campaignId,
      options?.startDate,
      options?.endDate,
      options?.interval
    ),
    queryFn: async () => {
      const result = await get<TimelineDataPoint[]>(
        `${ENDPOINTS.CAMPAIGNS.STATS.TIMELINE(campaignId!)}?${params.toString()}`
      );
      return result;
    },
    enabled: !!campaignId,
  });
}

// ==========================================
// Spintax Hooks
// ==========================================

export function usePreviewSpintax() {
  return useMutation({
    mutationFn: async (data: {
      subject: string;
      body: string;
      sampleData?: Record<string, string>;
    }) => {
      const result = await post<SpintaxPreviewResult>(ENDPOINTS.CAMPAIGNS.SPINTAX.PREVIEW(), data);
      return result;
    },
  });
}

export function useValidateSpintax() {
  return useMutation({
    mutationFn: async (text: string) => {
      const result = await post<SpintaxValidationResult>(
        ENDPOINTS.CAMPAIGNS.SPINTAX.VALIDATE(),
        { text }
      );
      return result;
    },
  });
}

// ==========================================
// Extended Analytics Hooks
// ==========================================

export function useExtendedCampaignStats(campaignId: string | undefined) {
  return useQuery({
    queryKey: ['campaigns', 'extended-stats', campaignId],
    queryFn: async () => {
      const result = await get<ExtendedCampaignStats>(
        `${ENDPOINTS.CAMPAIGNS.STATS.OVERVIEW(campaignId!)}/extended`
      );
      return result;
    },
    enabled: !!campaignId,
  });
}

interface ReachMetricsOptions {
  startDate?: string;
  endDate?: string;
}

interface ReachMetrics {
  dailyReach: { date: string; contacted: number; replied: number; positiveReplies: number }[];
  totalReach: number;
  replyReach: number;
}

export function useReachMetrics(campaignId: string | undefined, options?: ReachMetricsOptions) {
  const params = new URLSearchParams();
  if (options?.startDate) params.append('startDate', options.startDate);
  if (options?.endDate) params.append('endDate', options.endDate);

  return useQuery({
    queryKey: ['campaigns', 'reach', campaignId, options?.startDate, options?.endDate],
    queryFn: async () => {
      const result = await get<ReachMetrics>(
        `${ENDPOINTS.CAMPAIGNS.STATS.OVERVIEW(campaignId!)}/reach?${params.toString()}`
      );
      return result;
    },
    enabled: !!campaignId,
  });
}

interface EmailByClassification {
  id: string;
  leadId: string;
  toAddress: string;
  subject: string;
  repliedAt: string;
  replyClassification: ReplyClassification;
}

export function useEmailsByClassification(
  campaignId: string | undefined,
  classification: ReplyClassification,
  options?: { page?: number; limit?: number }
) {
  const params = new URLSearchParams();
  params.append('classification', classification);
  if (options?.page) params.append('page', String(options.page));
  if (options?.limit) params.append('limit', String(options.limit));

  return useQuery({
    queryKey: ['campaigns', 'emails-by-classification', campaignId, classification, options?.page],
    queryFn: async () => {
      const result = await get<PaginatedResponse<EmailByClassification>>(
        `${ENDPOINTS.CAMPAIGNS.STATS.OVERVIEW(campaignId!)}/emails-by-classification?${params.toString()}`
      );
      return result;
    },
    enabled: !!campaignId,
  });
}

// ==========================================
// Campaign Validation Hooks
// ==========================================

export interface CampaignValidationResult {
  isReady: boolean;
  checks: {
    id: string;
    label: string;
    status: 'pass' | 'fail' | 'warning';
    message?: string;
  }[];
  missingRequirements: string[];
}

export function useCampaignValidation(campaignId: string | undefined) {
  return useQuery({
    queryKey: QUERY_KEYS.campaignValidation(campaignId),
    queryFn: async () => {
      const result = await get<CampaignValidationResult>(
        ENDPOINTS.CAMPAIGNS.VALIDATION(campaignId!)
      );
      return result;
    },
    enabled: !!campaignId,
  });
}

// ==========================================
// Campaign Import Hooks
// ==========================================

export interface CampaignImportRequest {
  fileName: string;
  fileContent: string;
  columnMapping: Record<string, string>;
  importSettings: {
    skipDuplicatesWithinList?: boolean;
    skipDuplicatesGlobally?: boolean;
    skipBlockedEmails?: boolean;
    skipUnsubscribedEmails?: boolean;
  };
}

export interface CampaignImportResult {
  listId: string;
  importedCount: number;
  duplicateCount: number;
  errorCount: number;
  errors: { row: number; error: string }[];
}

export function useImportLeadsForCampaign(campaignId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: CampaignImportRequest) => {
      const result = await post<CampaignImportResult>(
        ENDPOINTS.CAMPAIGNS.IMPORT_LEADS(campaignId),
        data
      );
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaign(campaignId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaignLeads(campaignId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaignValidation(campaignId) });
    },
  });
}

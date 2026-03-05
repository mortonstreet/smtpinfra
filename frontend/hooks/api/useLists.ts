"use client";

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ENDPOINTS, QUERY_KEYS, env } from '@/lib/config';
import { get, post, patch, del } from '@/lib/api';
import {
  ListResponse,
  LeadResponse,
  LeadWithActivityResponse,
  ListWithStatsResponse,
  BlockListEntryResponse,
  UnsubscribeEntryResponse,
  CsvImportResponse,
  CsvParseResponse,
  ImportPreviewResponse,
  BulkOperationResult,
  PaginatedResponse,
  CreateListRequest,
  UpdateListRequest,
  CreateLeadRequest,
  UpdateLeadRequest,
  BulkActionRequest,
  DeduplicationOptions,
  ColumnMapping,
  CreateBlockListEntryRequest,
  CreateUnsubscribeRequest,
  LeadStatus,
} from '@shared/types/src';

// ==========================================
// Lists Hooks
// ==========================================

interface ListsFilter {
  page?: number;
  limit?: number;
  search?: string;
}

export function useLists(filters?: ListsFilter) {
  const params = new URLSearchParams();
  if (filters?.page) params.append('page', String(filters.page));
  if (filters?.limit) params.append('limit', String(filters.limit));
  if (filters?.search) params.append('q', filters.search);

  return useQuery({
    queryKey: QUERY_KEYS.lists(filters as Record<string, unknown> | undefined),
    queryFn: async () => {
      const url = filters?.search
        ? `${ENDPOINTS.LISTS.SEARCH()}?${params.toString()}`
        : `${ENDPOINTS.LISTS.LIST()}?${params.toString()}`;
      const result = await get<PaginatedResponse<ListResponse>>(url);
      return result;
    },
  });
}

export function useList(listId: string | undefined) {
  return useQuery({
    queryKey: QUERY_KEYS.list(listId),
    queryFn: async () => {
      const result = await get<{ data: ListResponse }>(ENDPOINTS.LISTS.GET(listId!));
      return result.data;
    },
    enabled: !!listId,
  });
}

export function useListStats(listId: string | undefined) {
  return useQuery({
    queryKey: QUERY_KEYS.listStats(listId),
    queryFn: async () => {
      const result = await get<{ data: ListWithStatsResponse }>(ENDPOINTS.LISTS.STATS(listId!));
      return result.data;
    },
    enabled: !!listId,
  });
}

export function useCreateList() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: CreateListRequest) => {
      const result = await post<{ data: ListResponse }>(ENDPOINTS.LISTS.CREATE(), data);
      return result.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['lists'] });
    },
  });
}

export function useUpdateList(listId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: UpdateListRequest) => {
      const result = await patch<{ data: ListResponse }>(ENDPOINTS.LISTS.UPDATE(listId), data);
      return result.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['lists'] });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.list(listId) });
    },
  });
}

export function useDeleteList() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (listId: string) => {
      await del(ENDPOINTS.LISTS.DELETE(listId));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['lists'] });
    },
  });
}

// ==========================================
// Leads Hooks
// ==========================================

interface LeadsFilter {
  listId?: string;
  page?: number;
  limit?: number;
  search?: string;
  status?: LeadStatus[];
  tags?: string[];
}

export function useLeads(filters?: LeadsFilter) {
  const params = new URLSearchParams();
  if (filters?.listId) params.append('listId', filters.listId);
  if (filters?.page) params.append('page', String(filters.page));
  if (filters?.limit) params.append('limit', String(filters.limit));
  if (filters?.search) params.append('search', filters.search);
  if (filters?.status?.length) params.append('status', filters.status.join(','));
  if (filters?.tags?.length) params.append('tags', filters.tags.join(','));

  return useQuery({
    queryKey: QUERY_KEYS.leads(filters as Record<string, unknown> | undefined),
    queryFn: async () => {
      const result = await get<PaginatedResponse<LeadResponse>>(
        `${ENDPOINTS.LEADS.LIST()}?${params.toString()}`
      );
      return result;
    },
  });
}

export function useLead(leadId: string | undefined) {
  return useQuery({
    queryKey: QUERY_KEYS.lead(leadId),
    queryFn: async () => {
      const result = await get<{ data: LeadResponse }>(ENDPOINTS.LEADS.GET(leadId!));
      return result.data;
    },
    enabled: !!leadId,
  });
}

export function useLeadWithActivity(leadId: string | undefined) {
  return useQuery({
    queryKey: QUERY_KEYS.leadActivity(leadId),
    queryFn: async () => {
      const result = await get<{ data: LeadWithActivityResponse }>(ENDPOINTS.LEADS.ACTIVITY(leadId!));
      return result.data;
    },
    enabled: !!leadId,
  });
}

export function useCreateLead() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: CreateLeadRequest) => {
      const result = await post<{ data: LeadResponse }>(ENDPOINTS.LISTS.LEADS(data.listId), data);
      return result.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['lists'] });
    },
  });
}

export function useUpdateLead(leadId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: UpdateLeadRequest) => {
      const result = await patch<{ data: LeadResponse }>(ENDPOINTS.LEADS.UPDATE(leadId), data);
      return result.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.lead(leadId) });
    },
  });
}

export function useDeleteLead() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (leadId: string) => {
      await del(ENDPOINTS.LEADS.DELETE(leadId));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['lists'] });
    },
  });
}

export function useBulkLeadAction() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: BulkActionRequest) => {
      const result = await post<{ data: BulkOperationResult }>(ENDPOINTS.LEADS.BULK(), data);
      return result.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['lists'] });
    },
  });
}

export function useAddTags(leadId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (tags: string[]) => {
      const result = await post<{ data: LeadResponse }>(ENDPOINTS.LEADS.ADD_TAGS(leadId), { tags });
      return result.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.lead(leadId) });
    },
  });
}

export function useRemoveTags(leadId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (tags: string[]) => {
      const result = await del<{ data: LeadResponse }>(ENDPOINTS.LEADS.REMOVE_TAGS(leadId), { tags });
      return result.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.lead(leadId) });
    },
  });
}

export function useBlockLead() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ leadId, reason }: { leadId: string; reason?: string }) => {
      await post(ENDPOINTS.LEADS.BLOCK(leadId), { reason });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['blocklist'] });
    },
  });
}

export function useUnsubscribeLead() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ leadId, reason }: { leadId: string; reason?: string }) => {
      await post(ENDPOINTS.LEADS.UNSUBSCRIBE(leadId), { reason });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['unsubscribes'] });
    },
  });
}

export function useAllTags() {
  return useQuery({
    queryKey: QUERY_KEYS.listTags(),
    queryFn: async () => {
      const result = await get<{ data: string[] }>(ENDPOINTS.LISTS.TAGS());
      return result.data;
    },
  });
}

// ==========================================
// CSV Import Hooks
// ==========================================

export function useUploadCsv(listId: string) {
  return useMutation({
    mutationFn: async ({ fileName, fileContent }: { fileName: string; fileContent: string }) => {
      const result = await post<{ data: CsvParseResponse }>(
        ENDPOINTS.LISTS.IMPORT.UPLOAD(listId),
        { fileName, fileContent }
      );
      return result.data;
    },
  });
}

export function usePreviewImport(listId: string) {
  return useMutation({
    mutationFn: async (data: {
      fileName: string;
      fileContent: string;
      columnMapping: ColumnMapping;
      deduplicationOptions: DeduplicationOptions;
    }) => {
      const result = await post<{ data: ImportPreviewResponse }>(
        ENDPOINTS.LISTS.IMPORT.PREVIEW(listId),
        data
      );
      return result.data;
    },
  });
}

export function useExecuteImport(listId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: {
      fileName: string;
      fileContent: string;
      columnMapping: ColumnMapping;
      deduplicationOptions: DeduplicationOptions;
    }) => {
      const result = await post<{ data: CsvImportResponse }>(
        ENDPOINTS.LISTS.IMPORT.EXECUTE(listId),
        data
      );
      return result.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['lists'] });
    },
  });
}

export function useImportStatus(listId: string, importId: string | undefined) {
  return useQuery({
    queryKey: QUERY_KEYS.csvImport(listId, importId),
    queryFn: async () => {
      const result = await get<{ data: CsvImportResponse }>(
        ENDPOINTS.LISTS.IMPORT.STATUS(listId, importId!)
      );
      return result.data;
    },
    enabled: !!importId,
    refetchInterval: (data) => {
      const status = data?.state.data?.status;
      if (status === 'pending' || status === 'processing') {
        return 2000; // Poll every 2 seconds
      }
      return false;
    },
  });
}

export function useCancelImport(listId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (importId: string) => {
      await del(ENDPOINTS.LISTS.IMPORT.CANCEL(listId, importId));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['csv-import'] });
    },
  });
}

// ==========================================
// Block List Hooks
// ==========================================

interface BlocklistFilter {
  page?: number;
  limit?: number;
  type?: 'email' | 'domain';
  search?: string;
}

export function useBlocklist(filters?: BlocklistFilter) {
  const params = new URLSearchParams();
  if (filters?.page) params.append('page', String(filters.page));
  if (filters?.limit) params.append('limit', String(filters.limit));
  if (filters?.type) params.append('type', filters.type);
  if (filters?.search) params.append('search', filters.search);

  return useQuery({
    queryKey: QUERY_KEYS.blocklist(filters as Record<string, unknown> | undefined),
    queryFn: async () => {
      const result = await get<PaginatedResponse<BlockListEntryResponse>>(
        `${ENDPOINTS.BLOCKLIST.LIST()}?${params.toString()}`
      );
      return result;
    },
  });
}

export function useAddToBlocklist() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: CreateBlockListEntryRequest) => {
      const result = await post<{ data: BlockListEntryResponse }>(ENDPOINTS.BLOCKLIST.CREATE(), data);
      return result.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['blocklist'] });
    },
  });
}

export function useBulkAddToBlocklist() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (entries: CreateBlockListEntryRequest[]) => {
      const result = await post<{ data: BlockListEntryResponse[] }>(
        ENDPOINTS.BLOCKLIST.BULK(),
        { entries }
      );
      return result.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['blocklist'] });
    },
  });
}

export function useRemoveFromBlocklist() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      await del(ENDPOINTS.BLOCKLIST.DELETE(id));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['blocklist'] });
    },
  });
}

// ==========================================
// Unsubscribe Hooks
// ==========================================

interface UnsubscribesFilter {
  page?: number;
  limit?: number;
  search?: string;
}

export function useUnsubscribes(filters?: UnsubscribesFilter) {
  const params = new URLSearchParams();
  if (filters?.page) params.append('page', String(filters.page));
  if (filters?.limit) params.append('limit', String(filters.limit));
  if (filters?.search) params.append('search', filters.search);

  return useQuery({
    queryKey: QUERY_KEYS.unsubscribes(filters as Record<string, unknown> | undefined),
    queryFn: async () => {
      const result = await get<PaginatedResponse<UnsubscribeEntryResponse>>(
        `${ENDPOINTS.UNSUBSCRIBES.LIST()}?${params.toString()}`
      );
      return result;
    },
  });
}

export function useAddToUnsubscribes() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: CreateUnsubscribeRequest) => {
      const result = await post<{ data: UnsubscribeEntryResponse }>(ENDPOINTS.UNSUBSCRIBES.CREATE(), data);
      return result.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['unsubscribes'] });
    },
  });
}

export function useRemoveFromUnsubscribes() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      await del(ENDPOINTS.UNSUBSCRIBES.DELETE(id));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['unsubscribes'] });
    },
  });
}

// ==========================================
// Export Hook
// ==========================================

export function useExportLeads() {
  return useMutation({
    mutationFn: async ({ listId, fileName }: { listId: string; fileName: string }) => {
      const response = await fetch(`${env.API_URL}${ENDPOINTS.LISTS.EXPORT(listId)}`, {
        credentials: 'include',
      });
      if (!response.ok) throw new Error('Export failed');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    },
  });
}

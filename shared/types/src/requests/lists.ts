import { z } from 'zod';
import type { LeadStatus, BlockListEntryType } from '@shared/db/src/types';

// Re-export types for convenience (they are defined in @shared/db/src/types)
export type { LeadStatus, BlockListEntryType };

// List types
export const CreateListRequestSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
});

export type CreateListRequest = z.infer<typeof CreateListRequestSchema>;

export const UpdateListRequestSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
});

export type UpdateListRequest = z.infer<typeof UpdateListRequestSchema>;

// Lead types
export const LeadStatusSchema = z.enum([
  'new',
  'contacted',
  'opened',
  'clicked',
  'replied',
  'bounced',
  'unsubscribed',
  'blocked',
]) satisfies z.ZodType<LeadStatus>;

export const CreateLeadRequestSchema = z.object({
  listId: z.string().uuid(),
  email: z.string().email(),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  company: z.string().optional(),
  phone: z.string().optional(),
  website: z.string().optional(),
  location: z.string().optional(),
  customFields: z.record(z.string(), z.string()).optional(),
  tags: z.array(z.string()).optional(),
  source: z.string().optional(),
});

export type CreateLeadRequest = z.infer<typeof CreateLeadRequestSchema>;

export const UpdateLeadRequestSchema = z.object({
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  company: z.string().optional(),
  phone: z.string().optional(),
  website: z.string().optional(),
  location: z.string().optional(),
  customFields: z.record(z.string(), z.string()).optional(),
  tags: z.array(z.string()).optional(),
  status: LeadStatusSchema.optional(),
});

export type UpdateLeadRequest = z.infer<typeof UpdateLeadRequestSchema>;

export const BulkActionRequestSchema = z.object({
  ids: z.array(z.string().uuid()),
  action: z.enum(['delete', 'move', 'tag']),
  targetListId: z.string().uuid().optional(),
  tags: z.array(z.string()).optional(),
});

export type BulkActionRequest = z.infer<typeof BulkActionRequestSchema>;

// CSV Import types
export const ColumnMappingSchema = z.record(z.string(), z.string());

export type ColumnMapping = z.infer<typeof ColumnMappingSchema>;

export const DeduplicationOptionsSchema = z.object({
  skipDuplicatesWithinList: z.boolean(),
  skipDuplicatesGlobally: z.boolean(),
  skipBlockedEmails: z.boolean(),
  skipUnsubscribedEmails: z.boolean(),
});

export type DeduplicationOptions = z.infer<typeof DeduplicationOptionsSchema>;

export const ImportPreviewRequestSchema = z.object({
  fileName: z.string(),
  fileContent: z.string(),
  columnMapping: ColumnMappingSchema,
  deduplicationOptions: DeduplicationOptionsSchema,
});

export type ImportPreviewRequest = z.infer<typeof ImportPreviewRequestSchema>;

// Block list types
export const BlockListEntryTypeSchema = z.enum(['email', 'domain']) satisfies z.ZodType<BlockListEntryType>;

export const CreateBlockListEntryRequestSchema = z.object({
  type: BlockListEntryTypeSchema,
  value: z.string().min(1),
  reason: z.string().optional(),
});

export type CreateBlockListEntryRequest = z.infer<typeof CreateBlockListEntryRequestSchema>;

export const BulkBlockListRequestSchema = z.object({
  entries: z.array(CreateBlockListEntryRequestSchema),
});

export type BulkBlockListRequest = z.infer<typeof BulkBlockListRequestSchema>;

// Unsubscribe types
export const CreateUnsubscribeRequestSchema = z.object({
  email: z.string().email(),
  campaignId: z.string().uuid().optional(),
  reason: z.string().optional(),
});

export type CreateUnsubscribeRequest = z.infer<typeof CreateUnsubscribeRequestSchema>;

// Response types
export interface ListResponse {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  leadCount: number;
  importedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LeadResponse {
  id: string;
  organizationId: string;
  listId: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  company: string | null;
  phone: string | null;
  website: string | null;
  location: string | null;
  customFields: Record<string, string>;
  tags: string[];
  status: LeadStatus;
  source: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LeadActivityResponse {
  id: string;
  leadId: string;
  type: string;
  campaignId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface LeadWithActivityResponse {
  lead: LeadResponse;
  activities: LeadActivityResponse[];
}

export interface ListWithStatsResponse {
  list: ListResponse;
  stats: {
    total: number;
    byStatus: Record<string, number>;
  };
}

export interface BlockListEntryResponse {
  id: string;
  organizationId: string;
  type: BlockListEntryType;
  value: string;
  reason: string | null;
  addedBy: string | null;
  createdAt: string;
}

export interface UnsubscribeEntryResponse {
  id: string;
  organizationId: string;
  email: string;
  campaignId: string | null;
  reason: string | null;
  unsubscribedAt: string;
}

export interface CsvImportResponse {
  id: string;
  organizationId: string;
  listId: string;
  fileName: string;
  totalRows: number;
  processedRows: number;
  importedCount: number;
  skippedCount: number;
  duplicateCount: number;
  errorCount: number;
  columnMapping: Record<string, string>;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  errors: Array<{ row: number; error: string }>;
  createdAt: string;
  completedAt: string | null;
}

export interface CsvParseResponse {
  totalRows: number;
  headers: string[];
  sampleRows: Record<string, string>[];
}

export interface ImportPreviewResponse {
  totalRows: number;
  toImport: number;
  duplicates: number;
  blocked: number;
  unsubscribed: number;
  errors: Array<{ row: number; error: string }>;
}

export interface BulkOperationResult {
  success: number;
  failed: number;
  errors: Array<{ id: string; error: string }>;
}

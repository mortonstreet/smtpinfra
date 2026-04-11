import { z } from 'zod';
import {
  DBCampaign,
  DBSequence,
  DBSequenceVariant,
  DBCampaignInbox,
  DBCampaignLead,
  DBEmail,
  CampaignSchedule,
  CampaignSettings,
  CampaignStats,
  SequenceStats,
  VariantStats,
} from '@shared/db/src/types';
import {
  PaginationRequestSchema,
  PaginatedResponse,
} from './pagination';

// Re-export DB types for convenience
export type {
  DBCampaign,
  DBSequence,
  DBSequenceVariant,
  DBCampaignInbox,
  DBCampaignLead,
  DBEmail,
  CampaignSchedule,
  CampaignSettings,
  CampaignStats,
  SequenceStats,
  VariantStats,
};

// Campaign status values
export const CampaignStatusValues = ['draft', 'scheduled', 'active', 'paused', 'completed', 'failed'] as const;
export const CampaignLeadStatusValues = ['queued', 'in_progress', 'completed', 'replied', 'bounced', 'unsubscribed', 'paused'] as const;
export const EmailStatusValues = ['queued', 'sending', 'sent', 'delivered', 'opened', 'clicked', 'replied', 'bounced', 'failed'] as const;
export const VariantLabelValues = ['A', 'B', 'C'] as const;

// Schedule schema
export const CampaignScheduleSchema = z.object({
  timezone: z.string().default('America/New_York'),
  sendingDays: z.array(z.number().min(0).max(6)).default([1, 2, 3, 4, 5]),
  sendingWindow: z.object({
    start: z.string().regex(/^\d{2}:\d{2}$/).default('09:00'),
    end: z.string().regex(/^\d{2}:\d{2}$/).default('17:00'),
  }).default({ start: '09:00', end: '17:00' }),
  startDate: z.string().datetime().optional(),
});

// Settings schema
export const CampaignSettingsSchema = z.object({
  throttlePerInbox: z.number().min(1).max(100).default(30),
  dailyLimitPerInbox: z.number().min(1).max(500).default(50),
  totalDailyLimit: z.number().min(1).optional(),
  trackOpens: z.boolean().default(true),
  trackClicks: z.boolean().default(true),
  stopOnReply: z.boolean().default(true),
  stopOnClick: z.boolean().default(false),
  useSmartDistribution: z.boolean().default(true),
  sendingProvider: z.enum(['native', 'smartlead']).default('native').optional(),
  smartleadCampaignId: z.number().optional(),
  smartleadClientId: z.string().nullable().optional(),
});

// Variant schema for creating/updating
export const SequenceVariantInputSchema = z.object({
  id: z.string().optional(),
  label: z.enum(VariantLabelValues),
  weight: z.number().min(0).max(100).default(100),
  subject: z.string().min(1),
  body: z.string().min(1),
});

// Sequence schema for creating/updating
export const SequenceInputSchema = z.object({
  id: z.string().optional(),
  stepNumber: z.number().min(1),
  delayDays: z.number().min(0).default(0),
  delayHours: z.number().min(0).max(23).default(0),
  variants: z.array(SequenceVariantInputSchema).min(1).max(3),
});

// =====================
// Campaign CRUD
// =====================

// List campaigns
export const GetCampaignsRequestSchema = PaginationRequestSchema.extend({
  status: z.enum(CampaignStatusValues).optional(),
  search: z.string().optional(),
});

export type GetCampaignsRequest = z.infer<typeof GetCampaignsRequestSchema>;

// Get single campaign
export const GetCampaignRequestSchema = z.object({
  campaignId: z.string(),
});

export type GetCampaignRequest = z.infer<typeof GetCampaignRequestSchema>;

// Create campaign
export const CreateCampaignRequestSchema = z.object({
  name: z.string().min(1).max(255),
});

export type CreateCampaignRequest = z.infer<typeof CreateCampaignRequestSchema>;

// Update campaign
export const UpdateCampaignRequestSchema = z.object({
  campaignId: z.string(),
  name: z.string().min(1).max(255).optional(),
  listId: z.string().nullable().optional(),
});

export type UpdateCampaignRequest = z.infer<typeof UpdateCampaignRequestSchema>;

// Delete campaign
export const DeleteCampaignRequestSchema = z.object({
  campaignId: z.string(),
});

export type DeleteCampaignRequest = z.infer<typeof DeleteCampaignRequestSchema>;

// Duplicate campaign
export const DuplicateCampaignRequestSchema = z.object({
  campaignId: z.string(),
  name: z.string().min(1).max(255).optional(),
});

export type DuplicateCampaignRequest = z.infer<typeof DuplicateCampaignRequestSchema>;

// =====================
// Campaign Status
// =====================

export const StartCampaignRequestSchema = z.object({
  campaignId: z.string(),
});

export const PauseCampaignRequestSchema = z.object({
  campaignId: z.string(),
});

export const ResumeCampaignRequestSchema = z.object({
  campaignId: z.string(),
});

export const StopCampaignRequestSchema = z.object({
  campaignId: z.string(),
});

export type StartCampaignRequest = z.infer<typeof StartCampaignRequestSchema>;
export type PauseCampaignRequest = z.infer<typeof PauseCampaignRequestSchema>;
export type ResumeCampaignRequest = z.infer<typeof ResumeCampaignRequestSchema>;
export type StopCampaignRequest = z.infer<typeof StopCampaignRequestSchema>;

// =====================
// Sequences
// =====================

export const GetSequencesRequestSchema = z.object({
  campaignId: z.string(),
});

export const SaveSequencesRequestSchema = z.object({
  campaignId: z.string(),
  sequences: z.array(SequenceInputSchema),
});

export const DeleteSequenceRequestSchema = z.object({
  campaignId: z.string(),
  sequenceId: z.string(),
});

export type GetSequencesRequest = z.infer<typeof GetSequencesRequestSchema>;
export type SaveSequencesRequest = z.infer<typeof SaveSequencesRequestSchema>;
export type DeleteSequenceRequest = z.infer<typeof DeleteSequenceRequestSchema>;

// =====================
// Variants
// =====================

export const AddVariantRequestSchema = z.object({
  sequenceId: z.string(),
  label: z.enum(VariantLabelValues),
  weight: z.number().min(0).max(100).default(100),
  subject: z.string().min(1),
  body: z.string().min(1),
});

export const UpdateVariantRequestSchema = z.object({
  variantId: z.string(),
  label: z.enum(VariantLabelValues).optional(),
  weight: z.number().min(0).max(100).optional(),
  subject: z.string().min(1).optional(),
  body: z.string().min(1).optional(),
});

export const DeleteVariantRequestSchema = z.object({
  variantId: z.string(),
});

export type AddVariantRequest = z.infer<typeof AddVariantRequestSchema>;
export type UpdateVariantRequest = z.infer<typeof UpdateVariantRequestSchema>;
export type DeleteVariantRequest = z.infer<typeof DeleteVariantRequestSchema>;

// =====================
// Campaign Configuration
// =====================

// Inboxes
export const GetCampaignInboxesRequestSchema = z.object({
  campaignId: z.string(),
});

export const AssignInboxesRequestSchema = z.object({
  campaignId: z.string(),
  inboxIds: z.array(z.string()).min(1),
});

export const RemoveInboxRequestSchema = z.object({
  campaignId: z.string(),
  inboxId: z.string(),
});

export type GetCampaignInboxesRequest = z.infer<typeof GetCampaignInboxesRequestSchema>;
export type AssignInboxesRequest = z.infer<typeof AssignInboxesRequestSchema>;
export type RemoveInboxRequest = z.infer<typeof RemoveInboxRequestSchema>;

// Schedule
export const UpdateScheduleRequestSchema = z.object({
  campaignId: z.string(),
  schedule: CampaignScheduleSchema,
});

export type UpdateScheduleRequest = z.infer<typeof UpdateScheduleRequestSchema>;

// Settings
export const UpdateSettingsRequestSchema = z.object({
  campaignId: z.string(),
  settings: CampaignSettingsSchema,
});

export type UpdateSettingsRequest = z.infer<typeof UpdateSettingsRequestSchema>;

// List assignment
export const AssignListRequestSchema = z.object({
  campaignId: z.string(),
  listId: z.string(),
});

export type AssignListRequest = z.infer<typeof AssignListRequestSchema>;

// =====================
// Campaign Leads
// =====================

export const GetCampaignLeadsRequestSchema = PaginationRequestSchema.extend({
  campaignId: z.string(),
  status: z.enum(CampaignLeadStatusValues).optional(),
});

export const PauseLeadRequestSchema = z.object({
  campaignId: z.string(),
  leadId: z.string(),
});

export const ResumeLeadRequestSchema = z.object({
  campaignId: z.string(),
  leadId: z.string(),
});

export type GetCampaignLeadsRequest = z.infer<typeof GetCampaignLeadsRequestSchema>;
export type PauseLeadRequest = z.infer<typeof PauseLeadRequestSchema>;
export type ResumeLeadRequest = z.infer<typeof ResumeLeadRequestSchema>;

// =====================
// Analytics
// =====================

export const GetCampaignStatsRequestSchema = z.object({
  campaignId: z.string(),
});

export const GetSequenceStatsRequestSchema = z.object({
  campaignId: z.string(),
});

export const GetVariantStatsRequestSchema = z.object({
  campaignId: z.string(),
});

export const GetTimelineStatsRequestSchema = z.object({
  campaignId: z.string(),
  startDate: z.string().datetime().optional(),
  endDate: z.string().datetime().optional(),
  interval: z.enum(['hour', 'day', 'week']).default('day'),
});

export type GetCampaignStatsRequest = z.infer<typeof GetCampaignStatsRequestSchema>;
export type GetSequenceStatsRequest = z.infer<typeof GetSequenceStatsRequestSchema>;
export type GetVariantStatsRequest = z.infer<typeof GetVariantStatsRequestSchema>;
export type GetTimelineStatsRequest = z.infer<typeof GetTimelineStatsRequestSchema>;

// =====================
// Spintax
// =====================

export const SpintaxPreviewRequestSchema = z.object({
  subject: z.string(),
  body: z.string(),
  sampleData: z.record(z.string(), z.string()).optional(),
});

export const SpintaxValidateRequestSchema = z.object({
  text: z.string(),
});

export type SpintaxPreviewRequest = z.infer<typeof SpintaxPreviewRequestSchema>;
export type SpintaxValidateRequest = z.infer<typeof SpintaxValidateRequestSchema>;

// =====================
// Response Types
// =====================

// Campaign with relations
export interface CampaignWithRelations extends DBCampaign {
  sequences?: SequenceWithVariants[];
  list?: { id: string; name: string; leadCount: number } | null;
  inboxCount?: number;
  leadCount?: number;
}

// Sequence with variants
export interface SequenceWithVariants extends DBSequence {
  variants: DBSequenceVariant[];
}

// Campaign lead with lead data
export interface CampaignLeadWithData extends DBCampaignLead {
  lead: {
    id: string;
    email: string;
    firstName?: string | null;
    lastName?: string | null;
    company?: string | null;
  };
}

// Inbox for campaign assignment
export interface InboxForCampaign {
  id: string;
  email: string;
  displayName: string;
  status: string;
  warmupProgress?: number;
  isAssigned: boolean;
}

// Spintax preview result
export interface SpintaxPreviewResult {
  subject: string;
  body: string;
  variationCount: number;
  mergeFields: string[];
}

// Spintax validation result
export interface SpintaxValidationResult {
  isValid: boolean;
  errors: string[];
}

// Timeline data point
export interface TimelineDataPoint {
  timestamp: string;
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  replied: number;
  bounced: number;
}

// Response types
export type CampaignsResponse = PaginatedResponse<CampaignWithRelations>;
export type CampaignResponse = CampaignWithRelations;
export type SequencesResponse = SequenceWithVariants[];
export type CampaignInboxesResponse = InboxForCampaign[];
export type CampaignLeadsResponse = PaginatedResponse<CampaignLeadWithData>;
export type CampaignStatsResponse = CampaignStats;
export type SequenceStatsResponse = { sequenceId: string; stepNumber: number; stats: SequenceStats }[];
export type VariantStatsResponse = { variantId: string; sequenceId: string; label: string; stats: VariantStats }[];
export type TimelineStatsResponse = TimelineDataPoint[];
export type SpintaxPreviewResponse = SpintaxPreviewResult;
export type SpintaxValidationResponse = SpintaxValidationResult;

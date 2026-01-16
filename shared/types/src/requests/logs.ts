import { z } from 'zod';
import {
  DBLog,
  DBEmailSendLog,
  DBServerConnectionLog,
  DBBounceLog,
  InsertDBLog,
  InsertDBEmailSendLog,
  InsertDBServerConnectionLog,
  InsertDBBounceLog,
} from '@shared/db/src/types';
import {
  PaginationRequestSchema,
  PaginationRequest,
  PaginatedResponse,
} from './pagination';

// Re-export DB types for convenience
export type {
  DBLog,
  DBEmailSendLog,
  DBServerConnectionLog,
  DBBounceLog,
  InsertDBLog,
  InsertDBEmailSendLog,
  InsertDBServerConnectionLog,
  InsertDBBounceLog,
};

// Log Types
export const LogTypeEnum = z.enum([
  'server_connect',
  'server_disconnect',
  'server_error',
  'email_sent',
  'email_failed',
  'email_bounced',
  'email_delivered',
  'warmup_sent',
  'warmup_received',
  'dns_verified',
  'dns_failed',
  'inbox_created',
  'campaign_started',
  'campaign_paused',
  'campaign_completed',
]);

export type LogType = z.infer<typeof LogTypeEnum>;

export const LogLevelEnum = z.enum(['info', 'warning', 'error']);
export type LogLevel = z.infer<typeof LogLevelEnum>;

export const LogCategoryEnum = z.enum([
  'email',
  'server',
  'dns',
  'warmup',
  'campaign',
  'system',
]);
export type LogCategory = z.infer<typeof LogCategoryEnum>;

export const EmailSendStatusEnum = z.enum([
  'sent',
  'delivered',
  'bounced',
  'failed',
]);
export type EmailSendStatus = z.infer<typeof EmailSendStatusEnum>;

export const BounceTypeEnum = z.enum(['hard', 'soft']);
export type BounceType = z.infer<typeof BounceTypeEnum>;

export const ServerConnectionStatusEnum = z.enum(['success', 'failed']);
export type ServerConnectionStatus = z.infer<typeof ServerConnectionStatusEnum>;

// =====================================================
// Request Schemas
// =====================================================

// Get Logs (general logs)
export const GetLogsRequestSchema = PaginationRequestSchema.extend({
  level: z.string().optional(),
  category: z.string().optional(),
  search: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export type GetLogsRequest = z.infer<typeof GetLogsRequestSchema>;

// Get Email Send Logs
export const GetEmailSendLogsRequestSchema = PaginationRequestSchema.extend({
  status: z.string().optional(),
  inboxId: z.string().optional(),
  campaignId: z.string().optional(),
  provider: z.string().optional(),
  search: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export type GetEmailSendLogsRequest = z.infer<typeof GetEmailSendLogsRequestSchema>;

// Get Server Connection Logs
export const GetServerConnectionLogsRequestSchema = PaginationRequestSchema.extend({
  serverId: z.string().optional(),
  status: z.string().optional(),
  connectionType: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export type GetServerConnectionLogsRequest = z.infer<typeof GetServerConnectionLogsRequestSchema>;

// Get Bounce Logs
export const GetBounceLogsRequestSchema = PaginationRequestSchema.extend({
  inboxId: z.string().optional(),
  bounceType: z.string().optional(),
  search: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export type GetBounceLogsRequest = z.infer<typeof GetBounceLogsRequestSchema>;

// Get Single Log
export const GetLogRequestSchema = z.object({
  id: z.string().uuid(),
});

export type GetLogRequest = z.infer<typeof GetLogRequestSchema>;

// Export Logs
export const ExportLogsRequestSchema = z.object({
  type: z.enum(['all', 'email', 'server', 'bounce']).default('all'),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  format: z.enum(['csv', 'json']).default('csv'),
});

export type ExportLogsRequest = z.infer<typeof ExportLogsRequestSchema>;

// Delete Old Logs (cleanup)
export const DeleteOldLogsRequestSchema = z.object({
  olderThanDays: z.coerce.number().int().positive().default(30),
});

export type DeleteOldLogsRequest = z.infer<typeof DeleteOldLogsRequestSchema>;

// Create Log (internal use)
export const CreateLogRequestSchema = z.object({
  level: LogLevelEnum.default('info'),
  category: LogCategoryEnum,
  message: z.string().min(1),
  metadata: z.record(z.string(), z.any()).optional(),
});

export type CreateLogRequest = z.infer<typeof CreateLogRequestSchema>;

// =====================================================
// Response Types
// =====================================================

export type LogsResponse = PaginatedResponse<DBLog>;
export type EmailSendLogsResponse = PaginatedResponse<DBEmailSendLog>;
export type ServerConnectionLogsResponse = PaginatedResponse<DBServerConnectionLog>;
export type BounceLogsResponse = PaginatedResponse<DBBounceLog>;

export type LogResponse = DBLog;
export type EmailSendLogResponse = DBEmailSendLog;
export type ServerConnectionLogResponse = DBServerConnectionLog;
export type BounceLogResponse = DBBounceLog;

// Stats Response for log overview
export interface LogStatsResponse {
  totalLogs: number;
  logsByLevel: {
    info: number;
    warning: number;
    error: number;
  };
  logsByCategory: Record<string, number>;
  recentActivity: {
    emailsSent: number;
    emailsFailed: number;
    bounces: number;
    serverErrors: number;
  };
}

// Export Response
export interface LogExportResponse {
  filename: string;
  data: string;
  contentType: string;
}

// Cleanup Response
export interface LogCleanupResponse {
  deletedCount: number;
  message: string;
}

// Combined Logs Response (for unified view)
export interface CombinedLog {
  id: string;
  type: 'general' | 'email' | 'server' | 'bounce';
  level: string;
  message: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
  // Additional fields based on type
  status?: string;
  toEmail?: string;
  fromEmail?: string;
  subject?: string;
  bounceType?: string;
  serverId?: string;
  errorMessage?: string;
}

export type CombinedLogsResponse = PaginatedResponse<CombinedLog>;

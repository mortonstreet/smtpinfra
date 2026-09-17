import { z } from 'zod'
import {
  DBInboundEmail,
  DBEmailThread,
  DBReplyDraft,
  InsertDBInboundEmail,
  InsertDBEmailThread,
  InsertDBReplyDraft,
  UpdateDBInboundEmail,
  UpdateDBEmailThread,
  UpdateDBReplyDraft,
  UniboxView,
} from '@shared/db/src/types'
import { PaginationRequestSchema, PaginatedResponse } from './pagination'

// Re-export DB types for convenience
export type {
  DBInboundEmail,
  DBEmailThread,
  DBReplyDraft,
  InsertDBInboundEmail,
  InsertDBEmailThread,
  InsertDBReplyDraft,
  UpdateDBInboundEmail,
  UpdateDBEmailThread,
  UpdateDBReplyDraft,
  UniboxView,
}

// ============================================
// Request Schemas
// ============================================

export const UniboxViewSchema = z.enum([
  'all',
  'inbox',
  'replies',
  'sent',
  'starred',
  'archived',
  'important',
  'snoozed',
  'reminders',
  'scheduled',
  'untracked',
  'drafts',
])

// Get threads request
export const GetThreadsRequestSchema = PaginationRequestSchema.extend({
  organizationId: z.string(),
  view: UniboxViewSchema.optional().default('all'),
  inboxId: z.string().optional(),
  campaignId: z.string().optional(),
  isRead: z
    .string()
    .optional()
    .transform((val) =>
      val === 'true' ? true : val === 'false' ? false : undefined,
    ),
  search: z.string().optional(),
})

// Get single thread request
export const GetThreadRequestSchema = z.object({
  organizationId: z.string(),
  threadId: z.string(),
})

// Update thread request
export const UpdateThreadRequestSchema = z.object({
  organizationId: z.string(),
  threadId: z.string(),
  isStarred: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  isImportant: z.boolean().optional(),
  isSnoozed: z.boolean().optional(),
  snoozeUntil: z.string().datetime().optional().nullable(),
  reminderAt: z.string().datetime().optional().nullable(),
  reminderNote: z.string().max(500).optional().nullable(),
})

// Get emails request
export const GetEmailsRequestSchema = PaginationRequestSchema.extend({
  organizationId: z.string(),
  view: UniboxViewSchema.optional().default('all'),
  inboxId: z.string().optional(),
  campaignId: z.string().optional(),
  threadId: z.string().optional(),
  isRead: z
    .string()
    .optional()
    .transform((val) =>
      val === 'true' ? true : val === 'false' ? false : undefined,
    ),
  search: z.string().optional(),
})

// Get single email request
export const GetEmailRequestSchema = z.object({
  organizationId: z.string(),
  emailId: z.string(),
})

// Update email request
export const UpdateEmailRequestSchema = z.object({
  organizationId: z.string(),
  emailId: z.string(),
  isRead: z.boolean().optional(),
  isStarred: z.boolean().optional(),
  isArchived: z.boolean().optional(),
})

// Bulk update emails request
export const BulkUpdateEmailsRequestSchema = z.object({
  organizationId: z.string(),
  emailIds: z.array(z.string()).min(1).max(100),
  isRead: z.boolean().optional(),
  isStarred: z.boolean().optional(),
  isArchived: z.boolean().optional(),
})

// Send reply request
export const SendReplyRequestSchema = z.object({
  organizationId: z.string(),
  threadId: z.string(),
  inboxId: z.string(),
  toAddress: z.string().email(),
  subject: z.string().min(1).max(500),
  body: z.string().min(1),
  inReplyTo: z.string().optional(),
})

// Get drafts request
export const GetDraftsRequestSchema = PaginationRequestSchema.extend({
  organizationId: z.string(),
  threadId: z.string().optional(),
})

// Create draft request
export const CreateDraftRequestSchema = z.object({
  organizationId: z.string(),
  threadId: z.string(),
  inboxId: z.string(),
  toAddress: z.string().email(),
  subject: z.string().max(500),
  body: z.string(),
  inReplyTo: z.string().optional(),
})

// Update draft request
export const UpdateDraftRequestSchema = z.object({
  organizationId: z.string(),
  draftId: z.string(),
  subject: z.string().max(500).optional(),
  body: z.string().optional(),
})

// Delete draft request
export const DeleteDraftRequestSchema = z.object({
  organizationId: z.string(),
  draftId: z.string(),
})

// Get stats request
export const GetUniboxStatsRequestSchema = z.object({
  organizationId: z.string(),
  includeInboxStats: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
})

// Search emails request
export const SearchEmailsRequestSchema = PaginationRequestSchema.extend({
  organizationId: z.string(),
  query: z.string().min(1).max(255),
  inboxId: z.string().optional(),
  campaignId: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
})

// ============================================
// Snooze & Reminder Schemas
// ============================================

// Snooze thread request
export const SnoozeThreadRequestSchema = z.object({
  organizationId: z.string(),
  threadId: z.string(),
  snoozeUntil: z.string().datetime(),
})

// Unsnooze thread request
export const UnsnoozeThreadRequestSchema = z.object({
  organizationId: z.string(),
  threadId: z.string(),
})

// Set reminder request
export const SetReminderRequestSchema = z.object({
  organizationId: z.string(),
  threadId: z.string(),
  reminderAt: z.string().datetime(),
  reminderNote: z.string().max(500).optional(),
})

// Clear reminder request
export const ClearReminderRequestSchema = z.object({
  organizationId: z.string(),
  threadId: z.string(),
})

// Mark thread important request
export const MarkImportantRequestSchema = z.object({
  organizationId: z.string(),
  threadId: z.string(),
  isImportant: z.boolean(),
})

// ============================================
// Scheduled Send Schemas
// ============================================

// Schedule reply request
export const ScheduleReplyRequestSchema = z.object({
  organizationId: z.string(),
  threadId: z.string(),
  inboxId: z.string(),
  toAddress: z.string().email(),
  subject: z.string().min(1).max(500),
  body: z.string().min(1),
  inReplyTo: z.string().optional(),
  ccAddresses: z.array(z.string().email()).optional(),
  bccAddresses: z.array(z.string().email()).optional(),
  scheduledAt: z.string().datetime(),
})

// Cancel scheduled reply request
export const CancelScheduledReplyRequestSchema = z.object({
  organizationId: z.string(),
  draftId: z.string(),
})

// ============================================
// Folder Schemas
// ============================================

// Get folders request
export const GetFoldersRequestSchema = z.object({
  organizationId: z.string(),
})

// Create folder request
export const CreateFolderRequestSchema = z.object({
  organizationId: z.string(),
  name: z.string().min(1).max(50),
  icon: z.string().optional(),
  color: z.string().optional(),
})

// Update folder request
export const UpdateFolderRequestSchema = z.object({
  organizationId: z.string(),
  folderId: z.string(),
  name: z.string().min(1).max(50).optional(),
  icon: z.string().optional(),
  color: z.string().optional(),
  sortOrder: z.number().optional(),
})

// Delete folder request
export const DeleteFolderRequestSchema = z.object({
  organizationId: z.string(),
  folderId: z.string(),
})

// Move thread to folder request
export const MoveThreadToFolderRequestSchema = z.object({
  organizationId: z.string(),
  threadId: z.string(),
  folderId: z.string().nullable(),
})

// ============================================
// Label Schemas
// ============================================

// Get labels request
export const GetLabelsRequestSchema = z.object({
  organizationId: z.string(),
})

// Create label request
export const CreateLabelRequestSchema = z.object({
  organizationId: z.string(),
  name: z.string().min(1).max(50),
  color: z.string().optional(),
})

// Delete label request
export const DeleteLabelRequestSchema = z.object({
  organizationId: z.string(),
  labelId: z.string(),
})

// Add label to thread request
export const AddLabelToThreadRequestSchema = z.object({
  organizationId: z.string(),
  threadId: z.string(),
  labelId: z.string(),
})

// Remove label from thread request
export const RemoveLabelFromThreadRequestSchema = z.object({
  organizationId: z.string(),
  threadId: z.string(),
  labelId: z.string(),
})

// ============================================
// Saved View Schemas
// ============================================

// Get saved views request
export const GetSavedViewsRequestSchema = z.object({
  organizationId: z.string(),
})

// Create saved view request
export const CreateSavedViewRequestSchema = z.object({
  organizationId: z.string(),
  userId: z.string(),
  name: z.string().min(1).max(50),
  filters: z.record(z.string(), z.unknown()),
  isShared: z.boolean().optional().default(false),
})

// Delete saved view request
export const DeleteSavedViewRequestSchema = z.object({
  organizationId: z.string(),
  viewId: z.string(),
})

// ============================================
// Request Types
// ============================================

export type GetThreadsRequest = z.infer<typeof GetThreadsRequestSchema>
export type GetThreadRequest = z.infer<typeof GetThreadRequestSchema>
export type UpdateThreadRequest = z.infer<typeof UpdateThreadRequestSchema>
export type GetEmailsRequest = z.infer<typeof GetEmailsRequestSchema>
export type GetEmailRequest = z.infer<typeof GetEmailRequestSchema>
export type UpdateEmailRequest = z.infer<typeof UpdateEmailRequestSchema>
export type BulkUpdateEmailsRequest = z.infer<
  typeof BulkUpdateEmailsRequestSchema
>
export type SendReplyRequest = z.infer<typeof SendReplyRequestSchema>
export type GetDraftsRequest = z.infer<typeof GetDraftsRequestSchema>
export type CreateDraftRequest = z.infer<typeof CreateDraftRequestSchema>
export type UpdateDraftRequest = z.infer<typeof UpdateDraftRequestSchema>
export type DeleteDraftRequest = z.infer<typeof DeleteDraftRequestSchema>
export type GetUniboxStatsRequest = z.infer<typeof GetUniboxStatsRequestSchema>
export type SearchEmailsRequest = z.infer<typeof SearchEmailsRequestSchema>

// Snooze & Reminder types
export type SnoozeThreadRequest = z.infer<typeof SnoozeThreadRequestSchema>
export type UnsnoozeThreadRequest = z.infer<typeof UnsnoozeThreadRequestSchema>
export type SetReminderRequest = z.infer<typeof SetReminderRequestSchema>
export type ClearReminderRequest = z.infer<typeof ClearReminderRequestSchema>
export type MarkImportantRequest = z.infer<typeof MarkImportantRequestSchema>

// Scheduled send types
export type ScheduleReplyRequest = z.infer<typeof ScheduleReplyRequestSchema>
export type CancelScheduledReplyRequest = z.infer<
  typeof CancelScheduledReplyRequestSchema
>

// Folder types
export type GetFoldersRequest = z.infer<typeof GetFoldersRequestSchema>
export type CreateFolderRequest = z.infer<typeof CreateFolderRequestSchema>
export type UpdateFolderRequest = z.infer<typeof UpdateFolderRequestSchema>
export type DeleteFolderRequest = z.infer<typeof DeleteFolderRequestSchema>
export type MoveThreadToFolderRequest = z.infer<
  typeof MoveThreadToFolderRequestSchema
>

// Label types
export type GetLabelsRequest = z.infer<typeof GetLabelsRequestSchema>
export type CreateLabelRequest = z.infer<typeof CreateLabelRequestSchema>
export type DeleteLabelRequest = z.infer<typeof DeleteLabelRequestSchema>
export type AddLabelToThreadRequest = z.infer<
  typeof AddLabelToThreadRequestSchema
>
export type RemoveLabelFromThreadRequest = z.infer<
  typeof RemoveLabelFromThreadRequestSchema
>

// Saved view types
export type GetSavedViewsRequest = z.infer<typeof GetSavedViewsRequestSchema>
export type CreateSavedViewRequest = z.infer<
  typeof CreateSavedViewRequestSchema
>
export type DeleteSavedViewRequest = z.infer<
  typeof DeleteSavedViewRequestSchema
>

// ============================================
// Response Types
// ============================================

// Thread with emails for detail view
export interface ThreadWithEmails extends DBEmailThread {
  emails: DBInboundEmail[]
  emailsLoaded?: number
  emailsTotal?: number
  emailsTruncated?: boolean
}

export interface ThreadListEmailMetadata {
  latestEmailDirection?: 'inbound' | 'outbound'
  latestEmailFromAddress?: string | null
  latestEmailToAddress?: string | null
  latestEmailSubject?: string | null
  latestEmailPreview?: string | null
  latestEmailIsRead?: boolean | null
}

export type ThreadListThread = DBEmailThread & ThreadListEmailMetadata

// Thread list response
export type ThreadsResponse = PaginatedResponse<ThreadListThread>

// Single thread response
export type ThreadResponse = ThreadWithEmails

// Emails list response
export type EmailsResponse = PaginatedResponse<DBInboundEmail>

// Single email response
export type EmailResponse = DBInboundEmail

// Drafts list response
export type DraftsResponse = PaginatedResponse<DBReplyDraft>

// Single draft response
export type DraftResponse = DBReplyDraft

// Stats per inbox
export interface InboxEmailStats {
  inboxId: string
  inboxEmail: string
  totalEmails: number
  unreadCount: number
  repliesCount: number
  sentCount: number
}

// Overall unibox stats
export interface UniboxStats {
  totalUnread: number
  totalReplies: number
  totalSent: number
  totalStarred: number
  /**
   * Per-mailbox breakdown. Only present when explicitly requested - computing
   * it groups the org's entire mail history by inbox and took 14s on prod,
   * while the unibox sidebar only ever reads the four totals above.
   */
  inboxStats?: InboxEmailStats[]
}

// Stats response
export type UniboxStatsResponse = UniboxStats

// Bulk update response
export interface BulkUpdateResponse {
  success: boolean
  updatedCount: number
}

// Send reply response
export interface SendReplyResponse {
  success: boolean
  email: DBInboundEmail
}

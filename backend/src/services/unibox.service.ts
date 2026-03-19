import * as uniboxRepo from '@/repositories/unibox.repository'
import * as inboxRepository from '@/repositories/inbox.repository'
import * as serverRepository from '@/repositories/server.repository'
import * as smtpSendService from '@/services/smtp-send.service'
import { DBInbox } from '@shared/db/src/types'
import logger from '@/lib/logger'
import {
  GetThreadsRequest,
  GetThreadRequest,
  UpdateThreadRequest,
  GetEmailsRequest,
  GetEmailRequest,
  UpdateEmailRequest,
  BulkUpdateEmailsRequest,
  SendReplyRequest,
  GetDraftsRequest,
  CreateDraftRequest,
  UpdateDraftRequest,
  DeleteDraftRequest,
  GetUniboxStatsRequest,
  SearchEmailsRequest,
  ThreadsResponse,
  ThreadWithEmails,
  EmailsResponse,
  DraftsResponse,
  UniboxStats,
  InboxEmailStats,
  DBInboundEmail,
  DBReplyDraft,
} from '@shared/types/src'

// ============================================
// Thread Operations
// ============================================

export const getThreads = async (
  request: GetThreadsRequest,
): Promise<ThreadsResponse> => {
  return uniboxRepo.findThreads({
    organizationId: request.organizationId,
    view: request.view,
    inboxId: request.inboxId,
    campaignId: request.campaignId,
    isRead: request.isRead,
    search: request.search,
    page: request.page,
    limit: request.limit,
    sortOrder: request.sortOrder || 'desc',
  })
}

export const getThread = async (
  request: GetThreadRequest,
): Promise<ThreadWithEmails | null> => {
  const thread = await uniboxRepo.findThreadById(
    request.organizationId,
    request.threadId,
  )

  if (!thread) {
    return null
  }

  const emails = await uniboxRepo.findEmailsByThreadId(
    request.organizationId,
    request.threadId,
  )

  return {
    ...thread,
    emails,
  }
}

export const updateThread = async (
  request: UpdateThreadRequest,
): Promise<ThreadWithEmails | null> => {
  const updateData: {
    isStarred?: boolean
    isArchived?: boolean
    isImportant?: boolean
    isSnoozed?: boolean
    snoozeUntil?: Date | null
    reminderAt?: Date | null
    reminderNote?: string | null
  } = {}

  if (request.isStarred !== undefined) updateData.isStarred = request.isStarred
  if (request.isArchived !== undefined)
    updateData.isArchived = request.isArchived
  if (request.isImportant !== undefined)
    updateData.isImportant = request.isImportant
  if (request.isSnoozed !== undefined) updateData.isSnoozed = request.isSnoozed
  if ('snoozeUntil' in request)
    updateData.snoozeUntil = request.snoozeUntil
      ? new Date(request.snoozeUntil)
      : null
  if ('reminderAt' in request)
    updateData.reminderAt = request.reminderAt
      ? new Date(request.reminderAt)
      : null
  if ('reminderNote' in request)
    updateData.reminderNote = request.reminderNote ?? null

  const thread = await uniboxRepo.updateThread(
    request.organizationId,
    request.threadId,
    updateData,
  )

  if (!thread) {
    return null
  }

  const emails = await uniboxRepo.findEmailsByThreadId(
    request.organizationId,
    request.threadId,
  )

  return {
    ...thread,
    emails,
  }
}

// ============================================
// Email Operations
// ============================================

export const getEmails = async (
  request: GetEmailsRequest,
): Promise<EmailsResponse> => {
  return uniboxRepo.findEmails({
    organizationId: request.organizationId,
    view: request.view,
    inboxId: request.inboxId,
    campaignId: request.campaignId,
    threadId: request.threadId,
    isRead: request.isRead,
    search: request.search,
    page: request.page,
    limit: request.limit,
    sortOrder: request.sortOrder || 'desc',
  })
}

export const getEmail = async (
  request: GetEmailRequest,
): Promise<DBInboundEmail | null> => {
  const email = await uniboxRepo.findEmailById(
    request.organizationId,
    request.emailId,
  )
  return email ?? null
}

export const updateEmail = async (
  request: UpdateEmailRequest,
): Promise<DBInboundEmail | null> => {
  const updateData: {
    isRead?: boolean
    isStarred?: boolean
    isArchived?: boolean
  } = {}

  if (request.isRead !== undefined) {
    updateData.isRead = request.isRead
  }
  if (request.isStarred !== undefined) {
    updateData.isStarred = request.isStarred
  }
  if (request.isArchived !== undefined) {
    updateData.isArchived = request.isArchived
  }

  // If marking as read, also update thread unread count
  if (request.isRead === true) {
    const email = await uniboxRepo.findEmailById(
      request.organizationId,
      request.emailId,
    )
    if (email && !email.isRead) {
      await uniboxRepo.decrementThreadUnreadCount(email.threadId)
    }
  }

  const email = await uniboxRepo.updateEmail(
    request.organizationId,
    request.emailId,
    updateData,
  )

  return email ?? null
}

export const bulkUpdateEmails = async (
  request: BulkUpdateEmailsRequest,
): Promise<{ success: boolean; updatedCount: number }> => {
  const updateData: {
    isRead?: boolean
    isStarred?: boolean
    isArchived?: boolean
  } = {}

  if (request.isRead !== undefined) {
    updateData.isRead = request.isRead
  }
  if (request.isStarred !== undefined) {
    updateData.isStarred = request.isStarred
  }
  if (request.isArchived !== undefined) {
    updateData.isArchived = request.isArchived
  }

  const updatedCount = await uniboxRepo.bulkUpdateEmails(
    request.organizationId,
    request.emailIds,
    updateData,
  )

  return {
    success: updatedCount > 0,
    updatedCount,
  }
}

// ============================================
// Reply Operations
// ============================================

export const sendReply = async (
  request: SendReplyRequest,
): Promise<{ success: boolean; email: DBInboundEmail }> => {
  // Use the thread ID from the request — fall back to contact-email lookup
  // only when no threadId is provided (shouldn't happen with current schema)
  let thread = request.threadId
    ? await uniboxRepo.findThreadById(request.organizationId, request.threadId)
    : await uniboxRepo.findThreadByContactEmail(
        request.organizationId,
        request.toAddress,
      )

  if (!thread) {
    thread = await uniboxRepo.createThread({
      organizationId: request.organizationId,
      contactEmail: request.toAddress,
      lastEmailAt: new Date(),
      emailCount: 0,
      unreadCount: 0,
      isStarred: false,
      isArchived: false,
      campaignIds: [],
    })
  }

  // Fetch inbox for SMTP credentials
  const inbox = await inboxRepository.findById(
    request.organizationId,
    request.inboxId,
  )

  if (!inbox) {
    throw new Error(`Inbox ${request.inboxId} not found`)
  }

  const server = await serverRepository.findById(
    request.organizationId,
    inbox.serverId,
  )
  if (!server) {
    throw new Error(`Server for inbox ${request.inboxId} not found`)
  }

  // Merge server SMTP host/port with inbox username/password
  const resolvedInbox = smtpSendService.mergeInboxWithServer(
    inbox as DBInbox,
    server,
  )

  // Create the email record (outbound)
  const email = await uniboxRepo.createEmail({
    organizationId: request.organizationId,
    inboxId: request.inboxId,
    threadId: thread.id,
    fromAddress: resolvedInbox.email,
    toAddress: request.toAddress,
    subject: request.subject,
    bodyPreview: request.body.substring(0, 200),
    bodyText: request.body,
    messageId: null,
    inReplyTo: request.inReplyTo,
    isRead: true, // Outbound emails are always "read"
    isStarred: false,
    isArchived: false,
    receivedAt: new Date(),
  })

  // Update thread stats
  await uniboxRepo.incrementThreadEmailCount(thread.id, false)

  // Send via SMTP using per-inbox credentials
  const sendResult = await smtpSendService.sendEmail(resolvedInbox, {
    from: `"${inbox.displayName}" <${inbox.email}>`,
    to: request.toAddress,
    subject: request.subject,
    html: request.body,
    inReplyTo: request.inReplyTo ?? undefined,
  })

  if (!sendResult.success) {
    logger.error(
      { error: sendResult.error, inboxId: request.inboxId },
      'Failed to send reply via SMTP',
    )
    throw new Error(sendResult.error ?? 'SMTP send failed')
  }

  return {
    success: true,
    email,
  }
}

// ============================================
// Draft Operations
// ============================================

export const getDrafts = async (
  request: GetDraftsRequest,
): Promise<DraftsResponse> => {
  return uniboxRepo.findDrafts({
    organizationId: request.organizationId,
    threadId: request.threadId,
    page: request.page,
    limit: request.limit,
    sortOrder: request.sortOrder || 'desc',
  })
}

export const createDraft = async (
  request: CreateDraftRequest,
): Promise<DBReplyDraft> => {
  return uniboxRepo.createDraft({
    organizationId: request.organizationId,
    threadId: request.threadId,
    inboxId: request.inboxId,
    toAddress: request.toAddress,
    subject: request.subject,
    body: request.body,
    inReplyTo: request.inReplyTo,
  })
}

export const updateDraft = async (
  request: UpdateDraftRequest,
): Promise<DBReplyDraft | null> => {
  const updateData: { subject?: string; body?: string } = {}

  if (request.subject !== undefined) {
    updateData.subject = request.subject
  }
  if (request.body !== undefined) {
    updateData.body = request.body
  }

  const draft = await uniboxRepo.updateDraft(
    request.organizationId,
    request.draftId,
    updateData,
  )

  return draft ?? null
}

export const deleteDraft = async (
  request: DeleteDraftRequest,
): Promise<boolean> => {
  return uniboxRepo.deleteDraft(request.organizationId, request.draftId)
}

// ============================================
// Stats Operations
// ============================================

export const getUniboxStats = async (
  request: GetUniboxStatsRequest,
): Promise<UniboxStats> => {
  const stats = await uniboxRepo.getUniboxStats(request.organizationId)
  const inboxStatsRaw = await uniboxRepo.getInboxStats(request.organizationId)

  const inboxStats: InboxEmailStats[] = inboxStatsRaw.map((s) => ({
    inboxId: s.inboxId,
    inboxEmail: s.inboxEmail,
    totalEmails: s.totalEmails,
    unreadCount: s.unreadCount,
    repliesCount: 0, // Would need additional query
    sentCount: 0, // Would need to query outbound emails
  }))

  return {
    totalUnread: stats.totalUnread,
    totalReplies: stats.totalReplies,
    totalSent: stats.totalSent,
    totalStarred: stats.totalStarred,
    inboxStats,
  }
}

// ============================================
// Search Operations
// ============================================

export const searchEmails = async (
  request: SearchEmailsRequest,
): Promise<EmailsResponse> => {
  return uniboxRepo.findEmails({
    organizationId: request.organizationId,
    inboxId: request.inboxId,
    campaignId: request.campaignId,
    search: request.query,
    page: request.page,
    limit: request.limit,
    sortOrder: 'desc',
  })
}

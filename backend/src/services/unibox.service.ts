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
  DBEmailThread,
  DBInboundEmail,
  DBReplyDraft,
} from '@shared/types/src'

type RecordSentEmailRequest = {
  organizationId: string
  inboxId: string
  threadId?: string
  fromAddress: string
  toAddress: string
  subject: string
  body: string
  messageId?: string | null
  inReplyTo?: string | null
  campaignId?: string | null
  leadId?: string | null
  contactName?: string | null
  receivedAt?: Date
}

const stripHtml = (value: string): string =>
  value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .trim()

const looksLikeHtml = (value: string): boolean =>
  /<\/?[a-z][\s\S]*>/i.test(value)

const normalizeContactEmail = (value: string): string => {
  const firstAddress = value.split(',')[0]?.trim() ?? value.trim()
  const angleAddress = firstAddress.match(/<([^>]+)>/)?.[1]?.trim()
  const plainAddress = firstAddress.match(
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
  )?.[0]

  return (angleAddress ?? plainAddress ?? firstAddress).toLowerCase()
}

const getMessageIdCandidates = (messageId?: string | null): string[] => {
  if (!messageId) return []

  const values = new Set<string>()
  const tokens = messageId.match(/<[^>]+>|[^\s]+/g) ?? [messageId]

  for (const token of tokens) {
    const trimmed = token.trim()
    if (!trimmed) continue

    values.add(trimmed)

    const withoutAngles = trimmed.replace(/^<|>$/g, '')
    if (withoutAngles) {
      values.add(withoutAngles)
      values.add(`<${withoutAngles}>`)
    }
  }

  return Array.from(values)
}

const withThreadEmailLoadMeta = (
  thread: DBEmailThread,
  emails: DBInboundEmail[],
): ThreadWithEmails => {
  const emailsTotal = Number(thread.emailCount) || emails.length

  return {
    ...thread,
    emails,
    emailsLoaded: emails.length,
    emailsTotal,
    emailsTruncated: emailsTotal > emails.length,
  }
}

const getOrCreateSentThread = async (
  data: RecordSentEmailRequest,
): Promise<DBEmailThread> => {
  if (data.threadId) {
    const existing = await uniboxRepo.findThreadById(
      data.organizationId,
      data.threadId,
    )
    if (existing) return existing
  }

  if (data.inReplyTo) {
    const originalEmail = await uniboxRepo.findEmailByMessageIds(
      data.organizationId,
      getMessageIdCandidates(data.inReplyTo),
    )
    if (originalEmail) {
      const existing = await uniboxRepo.findThreadById(
        data.organizationId,
        originalEmail.threadId,
      )
      if (existing) return existing
    }
  }

  const contactEmail = normalizeContactEmail(data.toAddress)

  return uniboxRepo.createThread({
    organizationId: data.organizationId,
    contactEmail,
    contactName: data.contactName ?? null,
    lastEmailAt: data.receivedAt ?? new Date(),
    emailCount: 0,
    unreadCount: 0,
    isStarred: false,
    isArchived: false,
    campaignIds: data.campaignId ? [data.campaignId] : [],
    leadId: data.leadId ?? null,
  })
}

export const recordSentEmail = async (
  data: RecordSentEmailRequest,
): Promise<{ thread: DBEmailThread; email: DBInboundEmail }> => {
  let thread = await getOrCreateSentThread(data)

  if (
    (data.campaignId && !thread.campaignIds.includes(data.campaignId)) ||
    (data.leadId && !thread.leadId)
  ) {
    thread =
      (await uniboxRepo.updateThread(data.organizationId, thread.id, {
        campaignIds: data.campaignId
          ? Array.from(new Set([...thread.campaignIds, data.campaignId]))
          : thread.campaignIds,
        leadId: data.leadId ?? thread.leadId,
      })) ?? thread
  }

  const bodyText = looksLikeHtml(data.body) ? stripHtml(data.body) : data.body
  const bodyPreview = bodyText.substring(0, 200).replace(/\s+/g, ' ').trim()

  const email = await uniboxRepo.createEmail({
    organizationId: data.organizationId,
    inboxId: data.inboxId,
    threadId: thread.id,
    fromAddress: data.fromAddress,
    toAddress: data.toAddress,
    subject: data.subject,
    bodyPreview,
    bodyHtml: looksLikeHtml(data.body) ? data.body : null,
    bodyText,
    messageId: data.messageId ?? null,
    inReplyTo: data.inReplyTo ?? null,
    campaignId: data.campaignId ?? null,
    leadId: data.leadId ?? null,
    isRead: true,
    isStarred: false,
    isArchived: false,
    // Mirrored copy of a message this org sent.
    direction: 'outbound',
    receivedAt: data.receivedAt ?? new Date(),
  })

  const updatedThread = await uniboxRepo.incrementThreadCounts(
    data.organizationId,
    thread.id,
    false,
  )

  return {
    thread: updatedThread ?? thread,
    email,
  }
}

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

  return withThreadEmailLoadMeta(thread, emails)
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

  return withThreadEmailLoadMeta(thread, emails)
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
        normalizeContactEmail(request.toAddress),
      )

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

  const smtpConfig =
    typeof server.smtpConfig === 'string'
      ? (JSON.parse(server.smtpConfig) as Record<string, unknown>)
      : (server.smtpConfig as Record<string, unknown>)

  if (sendResult.host && sendResult.host !== smtpConfig?.host) {
    await serverRepository.update(request.organizationId, server.id, {
      smtpConfig: {
        ...smtpConfig,
        host: sendResult.host,
      },
    })
  }

  const { email } = await recordSentEmail({
    organizationId: request.organizationId,
    inboxId: request.inboxId,
    threadId: thread?.id,
    fromAddress: resolvedInbox.email,
    toAddress: request.toAddress,
    subject: request.subject,
    body: request.body,
    messageId: sendResult.messageId,
    inReplyTo: request.inReplyTo ?? null,
  })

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

  const base: UniboxStats = {
    totalUnread: stats.totalUnread,
    totalReplies: stats.totalReplies,
    totalSent: stats.totalSent,
    totalStarred: stats.totalStarred,
  }

  // The per-mailbox breakdown groups every message the org has ever sent or
  // received by inbox. It is not used by the unibox sidebar, so it is only
  // computed when a caller explicitly asks for it.
  if (!request.includeInboxStats) return base

  const inboxStatsRaw = await uniboxRepo.getInboxStats(request.organizationId)

  return {
    ...base,
    inboxStats: inboxStatsRaw.map((s) => ({
      inboxId: s.inboxId,
      inboxEmail: s.inboxEmail,
      totalEmails: s.totalEmails,
      unreadCount: s.unreadCount,
      repliesCount: s.repliesCount,
      sentCount: s.sentCount,
    })),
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

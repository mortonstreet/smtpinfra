import { db } from '@/lib/db'
import { sql } from 'kysely'
import { withId, withIdAndTimestamps, withPagination } from './utils'
import {
  DBEmailThread,
  DBInboundEmail,
  DBReplyDraft,
  InsertDBEmailThread,
  InsertDBInboundEmail,
  InsertDBReplyDraft,
  UpdateDBEmailThread,
  UpdateDBInboundEmail,
  UpdateDBReplyDraft,
  PaginationRequest,
  PaginatedResponse,
  UniboxView,
  DBPagination,
} from '@shared/types/src'

// ============================================
// Email Threads
// ============================================

export interface FindThreadsOptions extends PaginationRequest {
  organizationId: string
  view?: UniboxView
  inboxId?: string
  campaignId?: string
  isRead?: boolean
  search?: string
}

const isOutboundEmail = (organizationId: string) =>
  sql<boolean>`lower("fromAddress") in (select lower("email") from "inbox" where "organizationId" = ${organizationId})`

const isInboundEmail = (organizationId: string) =>
  sql<boolean>`not (${isOutboundEmail(organizationId)})`

const THREAD_DETAIL_EMAIL_LIMIT = 50

type DbErrorLike = {
  code?: unknown
  constraint?: unknown
  detail?: unknown
  message?: unknown
  cause?: unknown
  originalError?: unknown
  parent?: unknown
}

const isLegacyContactThreadConflict = (
  error: unknown,
  seen = new Set<unknown>(),
): boolean => {
  if (!error || typeof error !== 'object') return false
  if (seen.has(error)) return false
  seen.add(error)

  const dbError = error as DbErrorLike

  const description = [dbError.constraint, dbError.detail, dbError.message]
    .filter((value): value is string => typeof value === 'string')
    .join(' ')
  const isUniqueViolation =
    dbError.code === '23505' ||
    /duplicate key|unique constraint/i.test(description)

  if (
    isUniqueViolation &&
    /email_thread_organizationId_contactEmail_key|contactEmail|contact_email/i.test(
      description,
    )
  ) {
    return true
  }

  return [dbError.cause, dbError.originalError, dbError.parent].some((cause) =>
    isLegacyContactThreadConflict(cause, seen),
  )
}

const threadIdsMatchingEmails = (
  organizationId: string,
  options: {
    direction?: 'inbound' | 'outbound'
    campaignOnly?: boolean
    unreadOnly?: boolean
  } = {},
) => {
  let query = db
    .selectFrom('inbound_email')
    .select('threadId')
    .where('organizationId', '=', organizationId)
    .where('isArchived', '=', false)

  if (options.direction === 'outbound') {
    query = query.where(isOutboundEmail(organizationId))
  } else if (options.direction === 'inbound') {
    query = query.where(isInboundEmail(organizationId))
  }

  if (options.campaignOnly) {
    query = query.where('campaignId', 'is not', null)
  }

  if (options.unreadOnly) {
    query = query.where('isRead', '=', false)
  }

  return query.distinct()
}

export const findThreads = async (
  options: FindThreadsOptions,
): Promise<PaginatedResponse<DBEmailThread>> => {
  const {
    organizationId,
    view,
    inboxId,
    campaignId,
    isRead,
    search,
    page,
    limit,
  } = options

  let query = db
    .selectFrom('email_thread')
    .where('organizationId', '=', organizationId)

  // Apply view filters
  const selectedView = view ?? 'all'
  if (selectedView === 'archived') {
    query = query.where('isArchived', '=', true)
  } else {
    query = query.where('isArchived', '=', false)
  }

  if (selectedView === 'starred') {
    query = query.where('isStarred', '=', true)
  } else if (selectedView === 'important') {
    query = query.where('isImportant', '=', true)
  } else if (selectedView === 'snoozed') {
    query = query.where('isSnoozed', '=', true)
  } else if (selectedView === 'reminders') {
    query = query.where('reminderAt', 'is not', null)
  } else if (selectedView === 'untracked') {
    query = query
      .where('isTracked', '=', false)
      .where(
        'id',
        'in',
        threadIdsMatchingEmails(organizationId, { direction: 'inbound' }),
      )
  } else if (selectedView === 'drafts') {
    query = query.where(
      'id',
      'in',
      db
        .selectFrom('reply_draft')
        .select('threadId')
        .where('organizationId', '=', organizationId)
        .where('status', '=', 'draft')
        .distinct(),
    )
  } else if (selectedView === 'scheduled') {
    query = query.where(
      'id',
      'in',
      db
        .selectFrom('reply_draft')
        .select('threadId')
        .where('organizationId', '=', organizationId)
        .where('status', '=', 'scheduled')
        .distinct(),
    )
  } else if (selectedView === 'sent') {
    query = query.where(
      'id',
      'in',
      threadIdsMatchingEmails(organizationId, { direction: 'outbound' }),
    )
  } else if (selectedView === 'inbox') {
    query = query.where(
      'id',
      'in',
      threadIdsMatchingEmails(organizationId, { direction: 'inbound' }),
    )
  } else if (selectedView === 'replies') {
    query = query.where(
      'id',
      'in',
      threadIdsMatchingEmails(organizationId, {
        direction: 'inbound',
        campaignOnly: true,
        unreadOnly: true,
      }),
    )
  }

  // Filter by read status
  if (isRead !== undefined) {
    if (isRead) {
      query = query.where('unreadCount', '=', 0)
    } else {
      query = query.where('unreadCount', '>', 0)
    }
  }

  // Search by contact email or name
  if (search) {
    query = query.where((eb) =>
      eb.or([
        eb('contactEmail', 'ilike', `%${search}%`),
        eb('contactName', 'ilike', `%${search}%`),
      ]),
    )
  }

  // Filter by inbox (threads that have at least one email for this inbox)
  if (inboxId) {
    query = query.where(
      'id',
      'in',
      db
        .selectFrom('inbound_email')
        .select('threadId')
        .where('inboxId', '=', inboxId)
        .distinct(),
    )
  }

  // Filter by campaign if specified
  if (campaignId) {
    query = query.where(
      sql<boolean>`${sql.lit(campaignId)} = ANY("campaignIds")`,
    )
  }

  // Get total count
  const countResult = await query
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()
  const total = countResult?.count ?? 0

  // Apply pagination
  const offset = (page - 1) * limit
  const threads = await query
    .selectAll()
    .select([
      sql<string>`(
        select case
          when lower(latest."fromAddress") in (
            select lower("email") from "inbox" where "organizationId" = ${organizationId}
          )
            then 'outbound'
          else 'inbound'
        end
        from "inbound_email" latest
        where latest."threadId" = "email_thread"."id"
        order by latest."receivedAt" desc, latest."createdAt" desc
        limit 1
      )`.as('latestEmailDirection'),
      sql<string>`(
        select latest."fromAddress"
        from "inbound_email" latest
        where latest."threadId" = "email_thread"."id"
        order by latest."receivedAt" desc, latest."createdAt" desc
        limit 1
      )`.as('latestEmailFromAddress'),
      sql<string>`(
        select latest."toAddress"
        from "inbound_email" latest
        where latest."threadId" = "email_thread"."id"
        order by latest."receivedAt" desc, latest."createdAt" desc
        limit 1
      )`.as('latestEmailToAddress'),
      sql<string>`(
        select latest."subject"
        from "inbound_email" latest
        where latest."threadId" = "email_thread"."id"
        order by latest."receivedAt" desc, latest."createdAt" desc
        limit 1
      )`.as('latestEmailSubject'),
      sql<string>`(
        select latest."bodyPreview"
        from "inbound_email" latest
        where latest."threadId" = "email_thread"."id"
        order by latest."receivedAt" desc, latest."createdAt" desc
        limit 1
      )`.as('latestEmailPreview'),
      sql<boolean>`(
        select latest."isRead"
        from "inbound_email" latest
        where latest."threadId" = "email_thread"."id"
        order by latest."receivedAt" desc, latest."createdAt" desc
        limit 1
      )`.as('latestEmailIsRead'),
    ])
    .orderBy('lastEmailAt', 'desc')
    .limit(limit)
    .offset(offset)
    .execute()

  const totalPages = Math.ceil(total / limit)

  return {
    data: threads,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
  }
}

export const findThreadById = async (
  organizationId: string,
  threadId: string,
): Promise<DBEmailThread | undefined> => {
  return db
    .selectFrom('email_thread')
    .where('id', '=', threadId)
    .where('organizationId', '=', organizationId)
    .selectAll()
    .executeTakeFirst()
}

export const findThreadByContactEmail = async (
  organizationId: string,
  contactEmail: string,
): Promise<DBEmailThread | undefined> => {
  const normalizedContactEmail = contactEmail.trim().toLowerCase()

  return db
    .selectFrom('email_thread')
    .where('organizationId', '=', organizationId)
    .where(sql<boolean>`lower("contactEmail") = ${normalizedContactEmail}`)
    .orderBy('lastEmailAt', 'desc')
    .selectAll()
    .executeTakeFirst()
}

export const createThread = async (
  data: Omit<InsertDBEmailThread, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<DBEmailThread> => {
  try {
    const result = await db
      .insertInto('email_thread')
      .values(withIdAndTimestamps(data, true))
      .returningAll()
      .executeTakeFirstOrThrow()
    return result
  } catch (error) {
    if (!isLegacyContactThreadConflict(error)) {
      throw error
    }

    const existingThread = await findThreadByContactEmail(
      data.organizationId,
      data.contactEmail,
    )
    if (existingThread) return existingThread

    throw error
  }
}

export const updateThread = async (
  organizationId: string,
  threadId: string,
  data: Partial<UpdateDBEmailThread>,
): Promise<DBEmailThread | undefined> => {
  return db
    .updateTable('email_thread')
    .set({ ...data, updatedAt: new Date() })
    .where('id', '=', threadId)
    .where('organizationId', '=', organizationId)
    .returningAll()
    .executeTakeFirst()
}

export const incrementThreadEmailCount = async (
  threadId: string,
  incrementUnread: boolean = true,
): Promise<void> => {
  await db
    .updateTable('email_thread')
    .set((eb) => ({
      emailCount: eb('emailCount', '+', 1),
      unreadCount: incrementUnread
        ? eb('unreadCount', '+', 1)
        : eb.ref('unreadCount'),
      lastEmailAt: new Date(),
      updatedAt: new Date(),
    }))
    .where('id', '=', threadId)
    .execute()
}

export const incrementThreadCounts = async (
  organizationId: string,
  threadId: string,
  incrementUnread: boolean = true,
): Promise<DBEmailThread | null> => {
  await incrementThreadEmailCount(threadId, incrementUnread)
  const thread = await findThreadById(organizationId, threadId)
  return thread ?? null
}

export const decrementThreadUnreadCount = async (
  threadId: string,
): Promise<void> => {
  await db
    .updateTable('email_thread')
    .set((eb) => ({
      unreadCount: sql`GREATEST(0, "unreadCount" - 1)`,
      updatedAt: new Date(),
    }))
    .where('id', '=', threadId)
    .execute()
}

// ============================================
// Inbound Emails
// ============================================

export interface FindEmailsOptions extends PaginationRequest {
  organizationId: string
  view?: UniboxView
  inboxId?: string
  campaignId?: string
  threadId?: string
  isRead?: boolean
  search?: string
}

export const findEmails = async (
  options: FindEmailsOptions,
): Promise<PaginatedResponse<DBInboundEmail>> => {
  const {
    organizationId,
    view,
    inboxId,
    campaignId,
    threadId,
    isRead,
    search,
    page,
    limit,
  } = options

  let query = db
    .selectFrom('inbound_email')
    .where('organizationId', '=', organizationId)

  // Apply view filters
  const selectedView = view ?? 'all'
  if (selectedView === 'archived') {
    query = query.where('isArchived', '=', true)
  } else {
    query = query.where('isArchived', '=', false)
  }

  if (selectedView === 'starred') {
    query = query.where('isStarred', '=', true)
  } else if (selectedView === 'sent') {
    query = query.where(isOutboundEmail(organizationId))
  } else if (selectedView === 'inbox') {
    query = query.where(isInboundEmail(organizationId))
  } else if (selectedView === 'replies') {
    query = query
      .where(isInboundEmail(organizationId))
      .where('campaignId', 'is not', null)
      .where('isRead', '=', false)
  } else if (selectedView === 'important') {
    query = query.where(
      'threadId',
      'in',
      db
        .selectFrom('email_thread')
        .select('id')
        .where('organizationId', '=', organizationId)
        .where('isImportant', '=', true),
    )
  } else if (selectedView === 'snoozed') {
    query = query.where(
      'threadId',
      'in',
      db
        .selectFrom('email_thread')
        .select('id')
        .where('organizationId', '=', organizationId)
        .where('isSnoozed', '=', true),
    )
  } else if (selectedView === 'reminders') {
    query = query.where(
      'threadId',
      'in',
      db
        .selectFrom('email_thread')
        .select('id')
        .where('organizationId', '=', organizationId)
        .where('reminderAt', 'is not', null),
    )
  } else if (selectedView === 'untracked') {
    query = query
      .where(isInboundEmail(organizationId))
      .where(
        'threadId',
        'in',
        db
          .selectFrom('email_thread')
          .select('id')
          .where('organizationId', '=', organizationId)
          .where('isTracked', '=', false),
      )
  } else if (selectedView === 'drafts' || selectedView === 'scheduled') {
    query = query.where(
      'threadId',
      'in',
      db
        .selectFrom('reply_draft')
        .select('threadId')
        .where('organizationId', '=', organizationId)
        .where(
          'status',
          '=',
          selectedView === 'drafts' ? 'draft' : 'scheduled',
        ),
    )
  }

  // Filter by inbox
  if (inboxId) {
    query = query.where('inboxId', '=', inboxId)
  }

  // Filter by campaign
  if (campaignId) {
    query = query.where('campaignId', '=', campaignId)
  }

  // Filter by thread
  if (threadId) {
    query = query.where('threadId', '=', threadId)
  }

  // Filter by read status
  if (isRead !== undefined) {
    query = query.where('isRead', '=', isRead)
  }

  // Search by content
  if (search) {
    query = query.where((eb) =>
      eb.or([
        eb('subject', 'ilike', `%${search}%`),
        eb('fromAddress', 'ilike', `%${search}%`),
        eb('bodyText', 'ilike', `%${search}%`),
      ]),
    )
  }

  // Get total count
  const countResult = await query
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()
  const total = countResult?.count ?? 0

  // Apply pagination
  const offset = (page - 1) * limit
  const emails = await query
    .selectAll()
    .orderBy('receivedAt', 'desc')
    .limit(limit)
    .offset(offset)
    .execute()

  const totalPages = Math.ceil(total / limit)

  return {
    data: emails,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
  }
}

export const findEmailById = async (
  organizationId: string,
  emailId: string,
): Promise<DBInboundEmail | undefined> => {
  return db
    .selectFrom('inbound_email')
    .where('id', '=', emailId)
    .where('organizationId', '=', organizationId)
    .selectAll()
    .executeTakeFirst()
}

export const findEmailByMessageIds = async (
  organizationId: string,
  messageIds: string[],
): Promise<DBInboundEmail | undefined> => {
  if (messageIds.length === 0) return undefined

  return db
    .selectFrom('inbound_email')
    .where('organizationId', '=', organizationId)
    .where('messageId', 'in', messageIds)
    .orderBy('receivedAt', 'desc')
    .selectAll()
    .executeTakeFirst()
}

export const findEmailsByThreadId = async (
  organizationId: string,
  threadId: string,
  limit: number = THREAD_DETAIL_EMAIL_LIMIT,
): Promise<DBInboundEmail[]> => {
  const emails = await db
    .selectFrom('inbound_email')
    .where('organizationId', '=', organizationId)
    .where('threadId', '=', threadId)
    .orderBy('receivedAt', 'desc')
    .orderBy('createdAt', 'desc')
    .limit(limit)
    .selectAll()
    .execute()

  return emails.reverse()
}

export const createEmail = async (
  data: Omit<InsertDBInboundEmail, 'id' | 'createdAt'>,
): Promise<DBInboundEmail> => {
  const result = await db
    .insertInto('inbound_email')
    .values({
      ...withId(data),
      createdAt: new Date(),
    })
    .returningAll()
    .executeTakeFirstOrThrow()
  return result
}

export const updateEmail = async (
  organizationId: string,
  emailId: string,
  data: Partial<UpdateDBInboundEmail>,
): Promise<DBInboundEmail | undefined> => {
  return db
    .updateTable('inbound_email')
    .set(data)
    .where('id', '=', emailId)
    .where('organizationId', '=', organizationId)
    .returningAll()
    .executeTakeFirst()
}

export const bulkUpdateEmails = async (
  organizationId: string,
  emailIds: string[],
  data: Partial<UpdateDBInboundEmail>,
): Promise<number> => {
  const result = await db
    .updateTable('inbound_email')
    .set(data)
    .where('organizationId', '=', organizationId)
    .where('id', 'in', emailIds)
    .execute()
  return Number(result[0]?.numUpdatedRows ?? 0)
}

// ============================================
// Reply Drafts
// ============================================

export interface FindDraftsOptions extends PaginationRequest {
  organizationId: string
  threadId?: string
}

export const findDrafts = async (
  options: FindDraftsOptions,
): Promise<PaginatedResponse<DBReplyDraft>> => {
  const { organizationId, threadId, page, limit } = options

  let query = db
    .selectFrom('reply_draft')
    .where('organizationId', '=', organizationId)

  if (threadId) {
    query = query.where('threadId', '=', threadId)
  }

  // Get total count
  const countResult = await query
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()
  const total = countResult?.count ?? 0

  // Apply pagination
  const offset = (page - 1) * limit
  const drafts = await query
    .selectAll()
    .orderBy('updatedAt', 'desc')
    .limit(limit)
    .offset(offset)
    .execute()

  const totalPages = Math.ceil(total / limit)

  return {
    data: drafts,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
  }
}

export const findDraftById = async (
  organizationId: string,
  draftId: string,
): Promise<DBReplyDraft | undefined> => {
  return db
    .selectFrom('reply_draft')
    .where('id', '=', draftId)
    .where('organizationId', '=', organizationId)
    .selectAll()
    .executeTakeFirst()
}

export const createDraft = async (
  data: Omit<InsertDBReplyDraft, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<DBReplyDraft> => {
  const result = await db
    .insertInto('reply_draft')
    .values(withIdAndTimestamps(data, true))
    .returningAll()
    .executeTakeFirstOrThrow()
  return result
}

export const updateDraft = async (
  organizationId: string,
  draftId: string,
  data: Partial<UpdateDBReplyDraft>,
): Promise<DBReplyDraft | undefined> => {
  return db
    .updateTable('reply_draft')
    .set({ ...data, updatedAt: new Date() })
    .where('id', '=', draftId)
    .where('organizationId', '=', organizationId)
    .returningAll()
    .executeTakeFirst()
}

export const deleteDraft = async (
  organizationId: string,
  draftId: string,
): Promise<boolean> => {
  const result = await db
    .deleteFrom('reply_draft')
    .where('id', '=', draftId)
    .where('organizationId', '=', organizationId)
    .execute()
  return Number(result[0]?.numDeletedRows ?? 0) > 0
}

// ============================================
// Stats
// ============================================

export interface UniboxStatsResult {
  totalUnread: number
  totalReplies: number
  totalSent: number
  totalStarred: number
}

export const getUniboxStats = async (
  organizationId: string,
): Promise<UniboxStatsResult> => {
  const unreadResult = await db
    .selectFrom('inbound_email')
    .where('organizationId', '=', organizationId)
    .where('isRead', '=', false)
    .where('isArchived', '=', false)
    .where(isInboundEmail(organizationId))
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()

  const repliesResult = await db
    .selectFrom('inbound_email')
    .where('organizationId', '=', organizationId)
    .where('campaignId', 'is not', null)
    .where('isRead', '=', false)
    .where('isArchived', '=', false)
    .where(isInboundEmail(organizationId))
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()

  const starredResult = await db
    .selectFrom('email_thread')
    .where('organizationId', '=', organizationId)
    .where('isStarred', '=', true)
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()

  const sentResult = await db
    .selectFrom('inbound_email')
    .where('organizationId', '=', organizationId)
    .where('isArchived', '=', false)
    .where(isOutboundEmail(organizationId))
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()

  return {
    totalUnread: unreadResult?.count ?? 0,
    totalReplies: repliesResult?.count ?? 0,
    totalSent: sentResult?.count ?? 0,
    totalStarred: starredResult?.count ?? 0,
  }
}

export interface InboxStatsResult {
  inboxId: string
  inboxEmail: string
  totalEmails: number
  unreadCount: number
  repliesCount: number
  sentCount: number
}

export const getInboxStats = async (
  organizationId: string,
): Promise<InboxStatsResult[]> => {
  const result = await db
    .selectFrom('inbound_email')
    .innerJoin('inbox', 'inbox.id', 'inbound_email.inboxId')
    .where('inbound_email.organizationId', '=', organizationId)
    .groupBy(['inbound_email.inboxId', 'inbox.email'])
    .select([
      'inbound_email.inboxId as inboxId',
      'inbox.email as inboxEmail',
      sql<number>`count(*)::int`.as('totalEmails'),
      sql<number>`count(*) filter (
        where "inbound_email"."isRead" = false
          and "inbound_email"."isArchived" = false
          and lower("inbound_email"."fromAddress") not in (
            select lower("email") from "inbox" where "organizationId" = ${organizationId}
          )
      )::int`.as('unreadCount'),
      sql<number>`count(*) filter (
        where "inbound_email"."campaignId" is not null
          and "inbound_email"."isRead" = false
          and "inbound_email"."isArchived" = false
          and lower("inbound_email"."fromAddress") not in (
            select lower("email") from "inbox" where "organizationId" = ${organizationId}
          )
      )::int`.as('repliesCount'),
      sql<number>`count(*) filter (
        where "inbound_email"."isArchived" = false
          and lower("inbound_email"."fromAddress") in (
            select lower("email") from "inbox" where "organizationId" = ${organizationId}
          )
      )::int`.as('sentCount'),
    ])
    .execute()

  return result
}

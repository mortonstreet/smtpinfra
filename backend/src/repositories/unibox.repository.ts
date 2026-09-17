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

/**
 * Direction is read from the stored `direction` column rather than derived by
 * lowercasing `fromAddress` against the inbox table on every read. The old
 * predicate could not use an index, so every Inbox view and every counter
 * sequentially scanned the org's entire mail history.
 */
const isOutboundEmail = () => sql<boolean>`"direction" = 'outbound'`

const isInboundEmail = () => sql<boolean>`"direction" = 'inbound'`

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

/**
 * Predicate for "this thread has at least one email matching X".
 *
 * Correlated EXISTS rather than `id IN (SELECT DISTINCT ...)`: the IN form
 * makes Postgres materialize every matching threadId and hash-join it against
 * the whole thread table before sorting. EXISTS lets it walk `email_thread` by
 * `lastEmailAt DESC` and stop as soon as it has a page. Measured on prod:
 * 390ms to 27ms.
 */
const threadHasEmailMatching = (
  organizationId: string,
  options: {
    direction?: 'inbound' | 'outbound'
    campaignOnly?: boolean
    unreadOnly?: boolean
    inboxId?: string
  } = {},
) => {
  const conditions = [
    sql`e."threadId" = "email_thread"."id"`,
    sql`e."organizationId" = ${organizationId}`,
    sql`e."isArchived" = false`,
  ]

  if (options.direction === 'outbound')
    conditions.push(sql`e."direction" = 'outbound'`)
  if (options.direction === 'inbound')
    conditions.push(sql`e."direction" = 'inbound'`)
  if (options.campaignOnly) conditions.push(sql`e."campaignId" is not null`)
  if (options.unreadOnly) conditions.push(sql`e."isRead" = false`)
  if (options.inboxId) conditions.push(sql`e."inboxId" = ${options.inboxId}`)

  return sql<boolean>`exists (
    select 1 from "inbound_email" e
    where ${sql.join(conditions, sql` and `)}
  )`
}

/**
 * Same filter as {@link threadHasEmailMatching}, shaped for counting.
 *
 * A count has to visit every matching row, so early termination buys nothing
 * and 78k correlated subqueries cost a lot. Written as a plain IN (no DISTINCT
 * - that forces a hash aggregate) Postgres picks a merge semi-join instead.
 * Measured on prod: 1054ms as EXISTS, 103ms as IN.
 */
const threadIdsWithEmailMatching = (
  organizationId: string,
  options: {
    direction?: 'inbound' | 'outbound'
    campaignOnly?: boolean
    unreadOnly?: boolean
    inboxId?: string
  } = {},
) => {
  let query = db
    .selectFrom('inbound_email')
    .select('threadId')
    .where('organizationId', '=', organizationId)
    .where('isArchived', '=', false)

  if (options.direction === 'outbound') query = query.where(isOutboundEmail())
  if (options.direction === 'inbound') query = query.where(isInboundEmail())
  if (options.campaignOnly) query = query.where('campaignId', 'is not', null)
  if (options.unreadOnly) query = query.where('isRead', '=', false)
  if (options.inboxId) query = query.where('inboxId', '=', options.inboxId)

  return query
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

  // Filters that reference inbound_email are captured here rather than applied
  // inline, because the count and the page need different SQL shapes for them.
  let emailFilter: {
    direction?: 'inbound' | 'outbound'
    campaignOnly?: boolean
    unreadOnly?: boolean
    inboxId?: string
  } | null = null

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
    query = query.where('isTracked', '=', false)
    emailFilter = { direction: 'inbound' }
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
    emailFilter = { direction: 'outbound' }
  } else if (selectedView === 'inbox') {
    emailFilter = { direction: 'inbound' }
  } else if (selectedView === 'replies') {
    emailFilter = {
      direction: 'inbound',
      campaignOnly: true,
      unreadOnly: true,
    }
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
    emailFilter = { ...(emailFilter ?? {}), inboxId }
  }

  // Filter by campaign if specified
  if (campaignId) {
    query = query.where(
      sql<boolean>`${sql.lit(campaignId)} = ANY("campaignIds")`,
    )
  }

  const baseQuery = query
  const pageQuery = emailFilter
    ? baseQuery.where(threadHasEmailMatching(organizationId, emailFilter))
    : baseQuery
  const countQuery = emailFilter
    ? baseQuery.where(
        'id',
        'in',
        threadIdsWithEmailMatching(organizationId, emailFilter),
      )
    : baseQuery

  // Apply pagination.
  //
  // The six "latest email" fields used to be six independent correlated
  // subqueries, each re-scanning the thread's emails and re-deriving
  // direction. One LATERAL fetches the newest row per thread once.
  const offset = (page - 1) * limit
  const [countResult, threads] = await Promise.all([
    countQuery
      .select(sql<number>`count(*)::int`.as('count'))
      .executeTakeFirst(),
    pageQuery
      .leftJoinLateral(
        (eb) =>
          eb
            .selectFrom('inbound_email as latest')
            .select([
              'latest.fromAddress as fromAddress',
              'latest.toAddress as toAddress',
              'latest.subject as subject',
              'latest.bodyPreview as bodyPreview',
              'latest.isRead as isRead',
              'latest.direction as direction',
            ])
            .whereRef('latest.threadId', '=', 'email_thread.id')
            .orderBy('latest.receivedAt', 'desc')
            .orderBy('latest.createdAt', 'desc')
            .limit(1)
            .as('latest'),
        (join) => join.onTrue(),
      )
      .selectAll('email_thread')
      .select([
        sql<string>`coalesce("latest"."direction", 'inbound')`.as(
          'latestEmailDirection',
        ),
        'latest.fromAddress as latestEmailFromAddress',
        'latest.toAddress as latestEmailToAddress',
        'latest.subject as latestEmailSubject',
        'latest.bodyPreview as latestEmailPreview',
        'latest.isRead as latestEmailIsRead',
      ])
      .orderBy('lastEmailAt', 'desc')
      .limit(limit)
      .offset(offset)
      .execute(),
  ])

  const total = countResult?.count ?? 0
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

/**
 * Take a bounce thread out of the Inbox view.
 *
 * Bounces are not conversations: every DSN from a relay shares the same
 * MAILER-DAEMON contact address, so they all collapse into one thread. Marking
 * it archived and untracked removes it from the default view and zeroes the
 * unread counter, without deleting anything.
 */
export const archiveThreadAsBounce = async (
  organizationId: string,
  threadId: string,
): Promise<void> => {
  await db
    .updateTable('email_thread')
    .set({
      isArchived: true,
      isTracked: false,
      unreadCount: 0,
      updatedAt: new Date(),
    })
    .where('id', '=', threadId)
    .where('organizationId', '=', organizationId)
    .execute()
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
    query = query.where(isOutboundEmail())
  } else if (selectedView === 'inbox') {
    query = query.where(isInboundEmail())
  } else if (selectedView === 'replies') {
    query = query
      .where(isInboundEmail())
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
      .where(isInboundEmail())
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
  const countInbound = () =>
    db
      .selectFrom('inbound_email')
      .where('organizationId', '=', organizationId)
      .where('isArchived', '=', false)
      .where(isInboundEmail())

  // These four counters aggregate the org's whole mail history. They were
  // awaited one after another, so the endpoint cost the sum of all four.
  const [unreadResult, repliesResult, starredResult, sentResult] =
    await Promise.all([
      countInbound()
        .where('isRead', '=', false)
        .select(sql<number>`count(*)::int`.as('count'))
        .executeTakeFirst(),
      countInbound()
        .where('campaignId', 'is not', null)
        .where('isRead', '=', false)
        .select(sql<number>`count(*)::int`.as('count'))
        .executeTakeFirst(),
      db
        .selectFrom('email_thread')
        .where('organizationId', '=', organizationId)
        .where('isStarred', '=', true)
        .select(sql<number>`count(*)::int`.as('count'))
        .executeTakeFirst(),
      db
        .selectFrom('inbound_email')
        .where('organizationId', '=', organizationId)
        .where('isArchived', '=', false)
        .where(isOutboundEmail())
        .select(sql<number>`count(*)::int`.as('count'))
        .executeTakeFirst(),
    ])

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
          and "inbound_email"."direction" = 'inbound'
      )::int`.as('unreadCount'),
      sql<number>`count(*) filter (
        where "inbound_email"."campaignId" is not null
          and "inbound_email"."isRead" = false
          and "inbound_email"."isArchived" = false
          and "inbound_email"."direction" = 'inbound'
      )::int`.as('repliesCount'),
      sql<number>`count(*) filter (
        where "inbound_email"."isArchived" = false
          and "inbound_email"."direction" = 'outbound'
      )::int`.as('sentCount'),
    ])
    .execute()

  return result
}

import { db } from '@/lib/db'
import { sql } from 'kysely'
import { asJsonb, withId } from './utils'
import {
  InsertDBLog,
  InsertDBEmailSendLog,
  InsertDBServerConnectionLog,
  InsertDBBounceLog,
  DBLog,
  DBEmailSendLog,
  DBServerConnectionLog,
  DBBounceLog,
} from '@shared/types/src'
import {
  PaginationRequest,
  GetLogsRequest,
  GetEmailSendLogsRequest,
  GetServerConnectionLogsRequest,
  GetBounceLogsRequest,
} from '@shared/types/src'

type DbErrorWithCode = Error & {
  code?: string
}

const LOG_SCHEMA_FALLBACK_CODES = new Set(['42P01', '42703', '42704'])

const isMissingServerConnectionLogSchemaError = (error: unknown): boolean => {
  if (!(error instanceof Error)) return false

  const { code, message } = error as DbErrorWithCode
  if (!LOG_SCHEMA_FALLBACK_CODES.has(code ?? '')) return false

  const normalizedMessage = message.toLowerCase()

  return (
    normalizedMessage.includes('server_connection_log') ||
    normalizedMessage.includes('connectiontype') ||
    normalizedMessage.includes('responsetime') ||
    normalizedMessage.includes('errormessage')
  )
}

// =====================================================
// General Logs
// =====================================================

export const findLogs = async (
  organizationId: string,
  options: GetLogsRequest,
) => {
  let query = db.selectFrom('log').where('organizationId', '=', organizationId)

  if (options.level) {
    query = query.where('level', '=', options.level)
  }

  if (options.category) {
    query = query.where('category', '=', options.category)
  }

  if (options.search) {
    query = query.where('message', 'ilike', `%${options.search}%`)
  }

  if (options.startDate) {
    query = query.where('createdAt', '>=', new Date(options.startDate))
  }

  if (options.endDate) {
    query = query.where('createdAt', '<=', new Date(options.endDate))
  }

  // Get total count
  const countResult = await query
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()

  const total = countResult?.count ?? 0

  // Get paginated data
  const data = await query
    .selectAll()
    .orderBy('createdAt', 'desc')
    .limit(options.limit)
    .offset((options.page - 1) * options.limit)
    .execute()

  return {
    data,
    total,
    page: options.page,
    limit: options.limit,
    totalPages: Math.ceil(total / options.limit),
  }
}

export const findLogById = async (id: string) => {
  return db
    .selectFrom('log')
    .where('id', '=', id)
    .selectAll()
    .executeTakeFirst()
}

export const createLog = async (data: Omit<InsertDBLog, 'id'>) => {
  return db
    .insertInto('log')
    .values({
      ...withId(data),
      metadata: asJsonb(data.metadata),
    })
    .returningAll()
    .executeTakeFirst()
}

export const deleteOldLogs = async (
  organizationId: string,
  olderThanDays: number,
) => {
  const cutoffDate = new Date()
  cutoffDate.setDate(cutoffDate.getDate() - olderThanDays)

  const result = await db
    .deleteFrom('log')
    .where('organizationId', '=', organizationId)
    .where('createdAt', '<', cutoffDate)
    .execute()

  return result.length > 0 ? Number(result[0].numDeletedRows) : 0
}

// =====================================================
// Email Send Logs
// =====================================================

export const findEmailSendLogs = async (
  organizationId: string,
  options: GetEmailSendLogsRequest,
) => {
  let query = db
    .selectFrom('email_send_log')
    .where('organizationId', '=', organizationId)

  if (options.status) {
    query = query.where('status', '=', options.status)
  }

  if (options.inboxId) {
    query = query.where('inboxId', '=', options.inboxId)
  }

  if (options.campaignId) {
    query = query.where('campaignId', '=', options.campaignId)
  }

  if (options.provider) {
    query = query.where('provider', '=', options.provider)
  }

  if (options.search) {
    query = query.where((eb) =>
      eb.or([
        eb('toEmail', 'ilike', `%${options.search}%`),
        eb('subject', 'ilike', `%${options.search}%`),
      ]),
    )
  }

  if (options.startDate) {
    query = query.where('createdAt', '>=', new Date(options.startDate))
  }

  if (options.endDate) {
    query = query.where('createdAt', '<=', new Date(options.endDate))
  }

  // Get total count
  const countResult = await query
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()

  const total = countResult?.count ?? 0

  // Get paginated data
  const data = await query
    .selectAll()
    .orderBy('createdAt', 'desc')
    .limit(options.limit)
    .offset((options.page - 1) * options.limit)
    .execute()

  return {
    data,
    total,
    page: options.page,
    limit: options.limit,
    totalPages: Math.ceil(total / options.limit),
  }
}

export const findEmailSendLogById = async (id: string) => {
  return db
    .selectFrom('email_send_log')
    .where('id', '=', id)
    .selectAll()
    .executeTakeFirst()
}

export const createEmailSendLog = async (
  data: Omit<InsertDBEmailSendLog, 'id'>,
) => {
  return db
    .insertInto('email_send_log')
    .values({
      ...withId(data),
      metadata: asJsonb(data.metadata),
    })
    .returningAll()
    .executeTakeFirst()
}

export const deleteOldEmailSendLogs = async (
  organizationId: string,
  olderThanDays: number,
) => {
  const cutoffDate = new Date()
  cutoffDate.setDate(cutoffDate.getDate() - olderThanDays)

  const result = await db
    .deleteFrom('email_send_log')
    .where('organizationId', '=', organizationId)
    .where('createdAt', '<', cutoffDate)
    .execute()

  return result.length > 0 ? Number(result[0].numDeletedRows) : 0
}

// =====================================================
// Server Connection Logs
// =====================================================

export const findServerConnectionLogs = async (
  organizationId: string,
  options: GetServerConnectionLogsRequest,
) => {
  try {
    let query = db
      .selectFrom('server_connection_log')
      .where('organizationId', '=', organizationId)

    if (options.serverId) {
      query = query.where('serverId', '=', options.serverId)
    }

    if (options.status) {
      query = query.where('status', '=', options.status)
    }

    if (options.connectionType) {
      query = query.where('connectionType', '=', options.connectionType)
    }

    if (options.startDate) {
      query = query.where('createdAt', '>=', new Date(options.startDate))
    }

    if (options.endDate) {
      query = query.where('createdAt', '<=', new Date(options.endDate))
    }

    // Get total count
    const countResult = await query
      .select(sql<number>`count(*)::int`.as('count'))
      .executeTakeFirst()

    const total = countResult?.count ?? 0

    // Get paginated data
    const data = await query
      .selectAll()
      .orderBy('createdAt', 'desc')
      .limit(options.limit)
      .offset((options.page - 1) * options.limit)
      .execute()

    return {
      data,
      total,
      page: options.page,
      limit: options.limit,
      totalPages: Math.ceil(total / options.limit),
    }
  } catch (error) {
    if (isMissingServerConnectionLogSchemaError(error)) {
      return {
        data: [],
        total: 0,
        page: options.page,
        limit: options.limit,
        totalPages: 0,
      }
    }

    throw error
  }
}

export const findServerConnectionLogById = async (id: string) => {
  try {
    return await db
      .selectFrom('server_connection_log')
      .where('id', '=', id)
      .selectAll()
      .executeTakeFirst()
  } catch (error) {
    if (isMissingServerConnectionLogSchemaError(error)) {
      return undefined
    }

    throw error
  }
}

export const createServerConnectionLog = async (
  data: Omit<InsertDBServerConnectionLog, 'id'>,
) => {
  return db
    .insertInto('server_connection_log')
    .values(withId(data))
    .returningAll()
    .executeTakeFirst()
}

export const deleteOldServerConnectionLogs = async (
  organizationId: string,
  olderThanDays: number,
) => {
  const cutoffDate = new Date()
  cutoffDate.setDate(cutoffDate.getDate() - olderThanDays)

  const result = await db
    .deleteFrom('server_connection_log')
    .where('organizationId', '=', organizationId)
    .where('createdAt', '<', cutoffDate)
    .execute()

  return result.length > 0 ? Number(result[0].numDeletedRows) : 0
}

// =====================================================
// Bounce Logs
// =====================================================

export const findBounceLogs = async (
  organizationId: string,
  options: GetBounceLogsRequest,
) => {
  let query = db
    .selectFrom('bounce_log')
    .where('organizationId', '=', organizationId)

  if (options.inboxId) {
    query = query.where('inboxId', '=', options.inboxId)
  }

  if (options.bounceType) {
    query = query.where('bounceType', '=', options.bounceType)
  }

  if (options.search) {
    query = query.where((eb) =>
      eb.or([
        eb('recipientEmail', 'ilike', `%${options.search}%`),
        eb('bounceMessage', 'ilike', `%${options.search}%`),
      ]),
    )
  }

  if (options.startDate) {
    query = query.where('createdAt', '>=', new Date(options.startDate))
  }

  if (options.endDate) {
    query = query.where('createdAt', '<=', new Date(options.endDate))
  }

  // Get total count
  const countResult = await query
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()

  const total = countResult?.count ?? 0

  // Get paginated data
  const data = await query
    .selectAll()
    .orderBy('createdAt', 'desc')
    .limit(options.limit)
    .offset((options.page - 1) * options.limit)
    .execute()

  return {
    data,
    total,
    page: options.page,
    limit: options.limit,
    totalPages: Math.ceil(total / options.limit),
  }
}

export const findBounceLogById = async (id: string) => {
  return db
    .selectFrom('bounce_log')
    .where('id', '=', id)
    .selectAll()
    .executeTakeFirst()
}

export const createBounceLog = async (data: Omit<InsertDBBounceLog, 'id'>) => {
  return db
    .insertInto('bounce_log')
    .values(withId(data))
    .returningAll()
    .executeTakeFirst()
}

export const deleteOldBounceLogs = async (
  organizationId: string,
  olderThanDays: number,
) => {
  const cutoffDate = new Date()
  cutoffDate.setDate(cutoffDate.getDate() - olderThanDays)

  const result = await db
    .deleteFrom('bounce_log')
    .where('organizationId', '=', organizationId)
    .where('createdAt', '<', cutoffDate)
    .execute()

  return result.length > 0 ? Number(result[0].numDeletedRows) : 0
}

// =====================================================
// Stats & Aggregations
// =====================================================

export const getLogStats = async (organizationId: string) => {
  // Get log counts by level
  const levelStats = await db
    .selectFrom('log')
    .where('organizationId', '=', organizationId)
    .select('level')
    .select(sql<number>`count(*)::int`.as('count'))
    .groupBy('level')
    .execute()

  // Get log counts by category
  const categoryStats = await db
    .selectFrom('log')
    .where('organizationId', '=', organizationId)
    .select('category')
    .select(sql<number>`count(*)::int`.as('count'))
    .groupBy('category')
    .execute()

  // Get recent email activity (last 24 hours)
  const oneDayAgo = new Date()
  oneDayAgo.setDate(oneDayAgo.getDate() - 1)

  const emailStats = await db
    .selectFrom('email_send_log')
    .where('organizationId', '=', organizationId)
    .where('createdAt', '>=', oneDayAgo)
    .select('status')
    .select(sql<number>`count(*)::int`.as('count'))
    .groupBy('status')
    .execute()

  // Get bounce count (last 24 hours)
  const bounceCount = await db
    .selectFrom('bounce_log')
    .where('organizationId', '=', organizationId)
    .where('createdAt', '>=', oneDayAgo)
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()

  // Get server error count (last 24 hours)
  const serverErrorCount = await db
    .selectFrom('server_connection_log')
    .where('organizationId', '=', organizationId)
    .where('createdAt', '>=', oneDayAgo)
    .where('status', '=', 'failed')
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()

  return {
    levelStats,
    categoryStats,
    emailStats,
    bounceCount: bounceCount?.count ?? 0,
    serverErrorCount: serverErrorCount?.count ?? 0,
  }
}

export const getTotalLogCount = async (organizationId: string) => {
  const result = await db
    .selectFrom('log')
    .where('organizationId', '=', organizationId)
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()

  return result?.count ?? 0
}

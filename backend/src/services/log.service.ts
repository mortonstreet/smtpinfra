import * as logRepository from '@/repositories/log.repository'
import {
  GetLogsRequest,
  GetEmailSendLogsRequest,
  GetServerConnectionLogsRequest,
  GetBounceLogsRequest,
  LogStatsResponse,
  CombinedLog,
  InsertDBLog,
  InsertDBEmailSendLog,
  InsertDBServerConnectionLog,
  InsertDBBounceLog,
  PaginatedResponse,
} from '@shared/types/src'
import logger from '@/lib/logger'

// =====================================================
// General Logs
// =====================================================

export const getLogs = async (
  organizationId: string,
  params: GetLogsRequest,
) => {
  const result = await logRepository.findLogs(organizationId, params)

  return {
    data: result.data,
    pagination: {
      page: result.page,
      limit: result.limit,
      total: result.total,
      totalPages: result.totalPages,
      hasNextPage: result.page < result.totalPages,
      hasPrevPage: result.page > 1,
    },
  }
}

export const getLogById = async (organizationId: string, id: string) => {
  const log = await logRepository.findLogById(id)

  if (!log) {
    throw new Error('Log not found')
  }

  if (log.organizationId !== organizationId) {
    throw new Error('Unauthorized')
  }

  return log
}

export const createLog = async (data: Omit<InsertDBLog, 'id'>) => {
  return logRepository.createLog(data)
}

// =====================================================
// Email Send Logs
// =====================================================

export const getEmailSendLogs = async (
  organizationId: string,
  params: GetEmailSendLogsRequest,
) => {
  const result = await logRepository.findEmailSendLogs(organizationId, params)

  return {
    data: result.data,
    pagination: {
      page: result.page,
      limit: result.limit,
      total: result.total,
      totalPages: result.totalPages,
      hasNextPage: result.page < result.totalPages,
      hasPrevPage: result.page > 1,
    },
  }
}

export const getEmailSendLogById = async (
  organizationId: string,
  id: string,
) => {
  const log = await logRepository.findEmailSendLogById(id)

  if (!log) {
    throw new Error('Email send log not found')
  }

  if (log.organizationId !== organizationId) {
    throw new Error('Unauthorized')
  }

  return log
}

export const createEmailSendLog = async (
  data: Omit<InsertDBEmailSendLog, 'id'>,
) => {
  return logRepository.createEmailSendLog(data)
}

// =====================================================
// Server Connection Logs
// =====================================================

export const getServerConnectionLogs = async (
  organizationId: string,
  params: GetServerConnectionLogsRequest,
) => {
  const result = await logRepository.findServerConnectionLogs(
    organizationId,
    params,
  )

  return {
    data: result.data,
    pagination: {
      page: result.page,
      limit: result.limit,
      total: result.total,
      totalPages: result.totalPages,
      hasNextPage: result.page < result.totalPages,
      hasPrevPage: result.page > 1,
    },
  }
}

export const getServerConnectionLogById = async (
  organizationId: string,
  id: string,
) => {
  const log = await logRepository.findServerConnectionLogById(id)

  if (!log) {
    throw new Error('Server connection log not found')
  }

  if (log.organizationId !== organizationId) {
    throw new Error('Unauthorized')
  }

  return log
}

export const createServerConnectionLog = async (
  data: Omit<InsertDBServerConnectionLog, 'id'>,
) => {
  return logRepository.createServerConnectionLog(data)
}

// =====================================================
// Bounce Logs
// =====================================================

export const getBounceLogs = async (
  organizationId: string,
  params: GetBounceLogsRequest,
) => {
  const result = await logRepository.findBounceLogs(organizationId, params)

  return {
    data: result.data,
    pagination: {
      page: result.page,
      limit: result.limit,
      total: result.total,
      totalPages: result.totalPages,
      hasNextPage: result.page < result.totalPages,
      hasPrevPage: result.page > 1,
    },
  }
}

export const getBounceLogById = async (organizationId: string, id: string) => {
  const log = await logRepository.findBounceLogById(id)

  if (!log) {
    throw new Error('Bounce log not found')
  }

  if (log.organizationId !== organizationId) {
    throw new Error('Unauthorized')
  }

  return log
}

export const createBounceLog = async (data: Omit<InsertDBBounceLog, 'id'>) => {
  return logRepository.createBounceLog(data)
}

// =====================================================
// Stats
// =====================================================

export const getLogStats = async (
  organizationId: string,
): Promise<LogStatsResponse> => {
  const stats = await logRepository.getLogStats(organizationId)
  const totalLogs = await logRepository.getTotalLogCount(organizationId)

  // Convert level stats to object
  const logsByLevel = {
    info: 0,
    warning: 0,
    error: 0,
  }
  for (const stat of stats.levelStats) {
    if (
      stat.level === 'info' ||
      stat.level === 'warning' ||
      stat.level === 'error'
    ) {
      logsByLevel[stat.level] = stat.count
    }
  }

  // Convert category stats to object
  const logsByCategory: Record<string, number> = {}
  for (const stat of stats.categoryStats) {
    logsByCategory[stat.category] = stat.count
  }

  // Convert email stats
  const recentActivity = {
    emailsSent: 0,
    emailsFailed: 0,
    bounces: stats.bounceCount,
    serverErrors: stats.serverErrorCount,
  }
  for (const stat of stats.emailStats) {
    if (stat.status === 'sent' || stat.status === 'delivered') {
      recentActivity.emailsSent += stat.count
    } else if (stat.status === 'failed') {
      recentActivity.emailsFailed += stat.count
    }
  }

  return {
    totalLogs,
    logsByLevel,
    logsByCategory,
    recentActivity,
  }
}

// =====================================================
// Cleanup
// =====================================================

export const cleanupOldLogs = async (
  organizationId: string,
  olderThanDays: number,
) => {
  const [logsDeleted, emailLogsDeleted, serverLogsDeleted, bounceLogsDeleted] =
    await Promise.all([
      logRepository.deleteOldLogs(organizationId, olderThanDays),
      logRepository.deleteOldEmailSendLogs(organizationId, olderThanDays),
      logRepository.deleteOldServerConnectionLogs(
        organizationId,
        olderThanDays,
      ),
      logRepository.deleteOldBounceLogs(organizationId, olderThanDays),
    ])

  const totalDeleted =
    logsDeleted + emailLogsDeleted + serverLogsDeleted + bounceLogsDeleted

  logger.info(
    {
      organizationId,
      olderThanDays,
      logsDeleted,
      emailLogsDeleted,
      serverLogsDeleted,
      bounceLogsDeleted,
      totalDeleted,
    },
    'Cleaned up old logs',
  )

  return {
    deletedCount: totalDeleted,
    message: `Deleted ${totalDeleted} logs older than ${olderThanDays} days`,
  }
}

// =====================================================
// Export
// =====================================================

export const exportLogs = async (
  organizationId: string,
  type: 'all' | 'email' | 'server' | 'bounce',
  startDate?: string,
  endDate?: string,
) => {
  const baseOptions = {
    page: 1,
    limit: 10000, // Export up to 10k records
    sortOrder: 'desc' as const,
    startDate,
    endDate,
  }

  let data: unknown[] = []
  let filename = 'logs'

  switch (type) {
    case 'email': {
      const result = await logRepository.findEmailSendLogs(organizationId, {
        ...baseOptions,
      })
      data = result.data
      filename = 'email_send_logs'
      break
    }
    case 'server': {
      const result = await logRepository.findServerConnectionLogs(
        organizationId,
        { ...baseOptions },
      )
      data = result.data
      filename = 'server_connection_logs'
      break
    }
    case 'bounce': {
      const result = await logRepository.findBounceLogs(organizationId, {
        ...baseOptions,
      })
      data = result.data
      filename = 'bounce_logs'
      break
    }
    default: {
      const result = await logRepository.findLogs(organizationId, {
        ...baseOptions,
      })
      data = result.data
      filename = 'general_logs'
    }
  }

  // Convert to CSV
  if (data.length === 0) {
    return {
      filename: `${filename}.csv`,
      data: '',
      contentType: 'text/csv',
    }
  }

  const escapeCsvValue = (value: unknown) => {
    if (value === null || value === undefined) return ''

    const str =
      typeof value === 'object' ? JSON.stringify(value) : String(value)
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`
    }

    return str
  }

  const headers = Object.keys(data[0] as object)
  const csvRows = [
    headers.join(','),
    ...data.map((row) =>
      headers
        .map((header) => {
          const value = (row as Record<string, unknown>)[header]
          return escapeCsvValue(value)
        })
        .join(','),
    ),
  ]

  return {
    filename: `${filename}.csv`,
    data: csvRows.join('\n'),
    contentType: 'text/csv',
  }
}

// =====================================================
// Helpers for logging from other services
// =====================================================

export const logEmailSent = async (
  organizationId: string,
  data: {
    inboxId?: string
    campaignId?: string
    toEmail: string
    subject?: string
    provider?: string
    messageId?: string
  },
) => {
  return createEmailSendLog({
    organizationId,
    status: 'sent',
    sentAt: new Date(),
    ...data,
  })
}

export const logEmailFailed = async (
  organizationId: string,
  data: {
    inboxId?: string
    campaignId?: string
    toEmail: string
    subject?: string
    errorMessage: string
  },
) => {
  return createEmailSendLog({
    organizationId,
    status: 'failed',
    sentAt: new Date(),
    ...data,
  })
}

export const logServerConnection = async (
  organizationId: string,
  data: {
    serverId?: string
    connectionType: string
    status: 'success' | 'failed'
    responseTime?: number
    errorMessage?: string
    metadata?: Record<string, unknown>
  },
) => {
  return createServerConnectionLog({
    organizationId,
    ...data,
  })
}

export const logBounce = async (
  organizationId: string,
  data: {
    inboxId?: string
    emailSendLogId?: string
    bounceType: 'hard' | 'soft'
    bounceCode?: string
    bounceMessage?: string
    recipientEmail: string
    /**
     * Receiver, reason and reputation scope, as classified by
     * `bounce-classification.service`.
     *
     * This parameter was missing, and that omission was the whole bug.
     * `createBounceLog` has always accepted `metadata` — it takes
     * `Omit<InsertDBBounceLog, 'id'>` — so the hand-written type here was the
     * only thing discarding it, silently, on the one path that writes bounces
     * in production.
     *
     * Three services group by `metadata->>'receiver'` and `->>'reason'`
     * (`infrastructure-alert.service.ts`, `bounce-attribution.service.ts`), so
     * every per-provider bounce figure read zero while a third of outbound was
     * being rejected. The only writer that ever populated it was the one-shot
     * backfill CLI, which is why historical charts looked right and live ones
     * did not.
     */
    metadata?: Record<string, unknown>
  },
) => {
  return createBounceLog({
    organizationId,
    ...data,
  })
}

export const logSystemEvent = async (
  organizationId: string,
  level: 'info' | 'warn' | 'error',
  category: string,
  message: string,
  metadata?: Record<string, unknown>,
) => {
  return createLog({
    organizationId,
    level,
    category,
    message,
    metadata: metadata ?? {},
  })
}

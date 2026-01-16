import { AuthRequestHandler } from '@/types/handlers'
import * as logService from '@/services/log.service'
import {
  GetLogsRequest,
  GetEmailSendLogsRequest,
  GetServerConnectionLogsRequest,
  GetBounceLogsRequest,
  GetLogRequest,
  ExportLogsRequest,
  DeleteOldLogsRequest,
} from '@shared/types/src'

// Request types with organizationId
type WithOrganization<T> = T & { organizationId: string }

// =====================================================
// General Logs
// =====================================================

export const getLogs: AuthRequestHandler<
  WithOrganization<GetLogsRequest>
> = async (req, res) => {
  const { organizationId, ...params } = req.validated
  const result = await logService.getLogs(organizationId, params)
  res.json(result)
}

export const getLogById: AuthRequestHandler<
  WithOrganization<GetLogRequest>
> = async (req, res) => {
  const { organizationId, id } = req.validated
  const log = await logService.getLogById(organizationId, id)
  res.json(log)
}

// =====================================================
// Email Send Logs
// =====================================================

export const getEmailSendLogs: AuthRequestHandler<
  WithOrganization<GetEmailSendLogsRequest>
> = async (req, res) => {
  const { organizationId, ...params } = req.validated
  const result = await logService.getEmailSendLogs(organizationId, params)
  res.json(result)
}

export const getEmailSendLogById: AuthRequestHandler<
  WithOrganization<GetLogRequest>
> = async (req, res) => {
  const { organizationId, id } = req.validated
  const log = await logService.getEmailSendLogById(organizationId, id)
  res.json(log)
}

// =====================================================
// Server Connection Logs
// =====================================================

export const getServerConnectionLogs: AuthRequestHandler<
  WithOrganization<GetServerConnectionLogsRequest>
> = async (req, res) => {
  const { organizationId, ...params } = req.validated
  const result = await logService.getServerConnectionLogs(
    organizationId,
    params,
  )
  res.json(result)
}

export const getServerConnectionLogById: AuthRequestHandler<
  WithOrganization<GetLogRequest>
> = async (req, res) => {
  const { organizationId, id } = req.validated
  const log = await logService.getServerConnectionLogById(organizationId, id)
  res.json(log)
}

// =====================================================
// Bounce Logs
// =====================================================

export const getBounceLogs: AuthRequestHandler<
  WithOrganization<GetBounceLogsRequest>
> = async (req, res) => {
  const { organizationId, ...params } = req.validated
  const result = await logService.getBounceLogs(organizationId, params)
  res.json(result)
}

export const getBounceLogById: AuthRequestHandler<
  WithOrganization<GetLogRequest>
> = async (req, res) => {
  const { organizationId, id } = req.validated
  const log = await logService.getBounceLogById(organizationId, id)
  res.json(log)
}

// =====================================================
// Stats
// =====================================================

export const getLogStats: AuthRequestHandler<{
  organizationId: string
}> = async (req, res) => {
  const { organizationId } = req.validated
  const stats = await logService.getLogStats(organizationId)
  res.json(stats)
}

// =====================================================
// Export
// =====================================================

export const exportLogs: AuthRequestHandler<
  WithOrganization<ExportLogsRequest>
> = async (req, res) => {
  const { organizationId, type, startDate, endDate, format } = req.validated
  const result = await logService.exportLogs(
    organizationId,
    type,
    startDate,
    endDate,
  )

  res.setHeader('Content-Type', result.contentType)
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${result.filename}"`,
  )
  res.send(result.data)
}

// =====================================================
// Cleanup
// =====================================================

export const cleanupLogs: AuthRequestHandler<
  WithOrganization<DeleteOldLogsRequest>
> = async (req, res) => {
  const { organizationId, olderThanDays } = req.validated
  const result = await logService.cleanupOldLogs(organizationId, olderThanDays)
  res.json(result)
}

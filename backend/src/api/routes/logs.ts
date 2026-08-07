import { Router } from 'express'
import {
  getLogs,
  getLogById,
  getEmailSendLogs,
  getEmailSendLogById,
  getServerConnectionLogs,
  getServerConnectionLogById,
  getBounceLogs,
  getBounceLogById,
  getLogStats,
  exportLogs,
  cleanupLogs,
} from '@/api/controllers/log.controller'
import { authenticatedRoute } from './utils'
import {
  withClerkAuth,
  validateMemberOfOrganization,
} from '../middlewares/auth'
import { validateAndMerge } from '../middlewares/validationMiddleware'
import { z } from 'zod'
import {
  GetLogsRequestSchema,
  GetEmailSendLogsRequestSchema,
  GetServerConnectionLogsRequestSchema,
  GetBounceLogsRequestSchema,
  GetLogRequestSchema,
  ExportLogsRequestSchema,
  DeleteOldLogsRequestSchema,
} from '@shared/types/src'

const router = Router()

// Add organizationId to all schemas
const withOrganizationId = <T extends z.ZodRawShape>(schema: z.ZodObject<T>) =>
  schema.extend({
    organizationId: z.string(),
  })

// =====================================================
// General Logs
// =====================================================

// GET /api/v1/logs?organizationId=...
router.get(
  '/',
  withClerkAuth,
  validateAndMerge(withOrganizationId(GetLogsRequestSchema)),
  validateMemberOfOrganization,
  authenticatedRoute(getLogs),
)

// GET /api/v1/logs/stats?organizationId=...
router.get(
  '/stats',
  withClerkAuth,
  validateAndMerge(z.object({ organizationId: z.string() })),
  validateMemberOfOrganization,
  authenticatedRoute(getLogStats),
)

// GET /api/v1/logs/export?organizationId=...
router.get(
  '/export',
  withClerkAuth,
  validateAndMerge(withOrganizationId(ExportLogsRequestSchema)),
  validateMemberOfOrganization,
  authenticatedRoute(exportLogs),
)

// DELETE /api/v1/logs/cleanup?organizationId=...
router.delete(
  '/cleanup',
  withClerkAuth,
  validateAndMerge(withOrganizationId(DeleteOldLogsRequestSchema)),
  validateMemberOfOrganization,
  authenticatedRoute(cleanupLogs),
)

// =====================================================
// Email Send Logs
// =====================================================

// GET /api/v1/logs/email?organizationId=...
router.get(
  '/email',
  withClerkAuth,
  validateAndMerge(withOrganizationId(GetEmailSendLogsRequestSchema)),
  validateMemberOfOrganization,
  authenticatedRoute(getEmailSendLogs),
)

// GET /api/v1/logs/email/:id?organizationId=...
router.get(
  '/email/:id',
  withClerkAuth,
  validateAndMerge(withOrganizationId(GetLogRequestSchema)),
  validateMemberOfOrganization,
  authenticatedRoute(getEmailSendLogById),
)

// =====================================================
// Server Connection Logs
// =====================================================

// GET /api/v1/logs/server?organizationId=...
router.get(
  '/server',
  withClerkAuth,
  validateAndMerge(withOrganizationId(GetServerConnectionLogsRequestSchema)),
  validateMemberOfOrganization,
  authenticatedRoute(getServerConnectionLogs),
)

// GET /api/v1/logs/server/:id?organizationId=...
router.get(
  '/server/:id',
  withClerkAuth,
  validateAndMerge(withOrganizationId(GetLogRequestSchema)),
  validateMemberOfOrganization,
  authenticatedRoute(getServerConnectionLogById),
)

// =====================================================
// Bounce Logs
// =====================================================

// GET /api/v1/logs/bounces?organizationId=...
router.get(
  '/bounces',
  withClerkAuth,
  validateAndMerge(withOrganizationId(GetBounceLogsRequestSchema)),
  validateMemberOfOrganization,
  authenticatedRoute(getBounceLogs),
)

// GET /api/v1/logs/bounces/:id?organizationId=...
router.get(
  '/bounces/:id',
  withClerkAuth,
  validateAndMerge(withOrganizationId(GetLogRequestSchema)),
  validateMemberOfOrganization,
  authenticatedRoute(getBounceLogById),
)

// GET /api/v1/logs/:id?organizationId=...
router.get(
  '/:id',
  withClerkAuth,
  validateAndMerge(withOrganizationId(GetLogRequestSchema)),
  validateMemberOfOrganization,
  authenticatedRoute(getLogById),
)

export default router

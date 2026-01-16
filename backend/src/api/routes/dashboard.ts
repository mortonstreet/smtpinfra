import { Router } from 'express'
import { validateAndMerge } from '../middlewares/validationMiddleware'
import { authenticatedRoute } from './utils'
import {
  withBetterAuth,
  validateMemberOfOrganization,
} from '../middlewares/auth'
import {
  GetDashboardOverviewRequestSchema,
  GetDashboardTimelineRequestSchema,
  GetDashboardCampaignsRequestSchema,
  GetDashboardInfrastructureRequestSchema,
  ExportDashboardRequestSchema,
} from '@shared/types/src'
import {
  getOverviewController,
  getTimelineController,
  getCampaignsController,
  getInfrastructureController,
  exportDashboardController,
} from '@/api/controllers/dashboard.controller'

const router = Router()

// GET /api/dashboard/:organizationId/overview
router.get(
  '/:organizationId/overview',
  withBetterAuth,
  validateAndMerge(GetDashboardOverviewRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getOverviewController),
)

// GET /api/dashboard/:organizationId/timeline
router.get(
  '/:organizationId/timeline',
  withBetterAuth,
  validateAndMerge(GetDashboardTimelineRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getTimelineController),
)

// GET /api/dashboard/:organizationId/campaigns
router.get(
  '/:organizationId/campaigns',
  withBetterAuth,
  validateAndMerge(GetDashboardCampaignsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getCampaignsController),
)

// GET /api/dashboard/:organizationId/infrastructure
router.get(
  '/:organizationId/infrastructure',
  withBetterAuth,
  validateAndMerge(GetDashboardInfrastructureRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getInfrastructureController),
)

// GET /api/dashboard/:organizationId/export
router.get(
  '/:organizationId/export',
  withBetterAuth,
  validateAndMerge(ExportDashboardRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(exportDashboardController),
)

export default router

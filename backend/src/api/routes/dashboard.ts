import { Router } from 'express'
import { validateAndMerge } from '../middlewares/validationMiddleware'
import { authenticatedRoute } from './utils'
import {
  withClerkAuth,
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
  withClerkAuth,
  validateAndMerge(GetDashboardOverviewRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getOverviewController),
)

// GET /api/dashboard/:organizationId/timeline
router.get(
  '/:organizationId/timeline',
  withClerkAuth,
  validateAndMerge(GetDashboardTimelineRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getTimelineController),
)

// GET /api/dashboard/:organizationId/campaigns
router.get(
  '/:organizationId/campaigns',
  withClerkAuth,
  validateAndMerge(GetDashboardCampaignsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getCampaignsController),
)

// GET /api/dashboard/:organizationId/infrastructure
router.get(
  '/:organizationId/infrastructure',
  withClerkAuth,
  validateAndMerge(GetDashboardInfrastructureRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getInfrastructureController),
)

// GET /api/dashboard/:organizationId/export
router.get(
  '/:organizationId/export',
  withClerkAuth,
  validateAndMerge(ExportDashboardRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(exportDashboardController),
)

export default router

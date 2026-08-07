import { Router } from 'express'
import { withClerkAuth } from '../middlewares/auth'
import { validateAndMerge } from '../middlewares/validationMiddleware'
import { authenticatedRoute } from './utils'
import * as campaignController from '../controllers/campaign.controller'
import {
  GetCampaignsRequestSchema,
  GetCampaignRequestSchema,
  CreateCampaignRequestSchema,
  UpdateCampaignRequestSchema,
  DeleteCampaignRequestSchema,
  DuplicateCampaignRequestSchema,
  StartCampaignRequestSchema,
  PauseCampaignRequestSchema,
  ResumeCampaignRequestSchema,
  StopCampaignRequestSchema,
  GetSequencesRequestSchema,
  SaveSequencesRequestSchema,
  DeleteSequenceRequestSchema,
  GetCampaignInboxesRequestSchema,
  AssignInboxesRequestSchema,
  RemoveInboxRequestSchema,
  UpdateScheduleRequestSchema,
  UpdateSettingsRequestSchema,
  AssignListRequestSchema,
  GetCampaignLeadsRequestSchema,
  PauseLeadRequestSchema,
  ResumeLeadRequestSchema,
  GetCampaignStatsRequestSchema,
  GetSequenceStatsRequestSchema,
  GetVariantStatsRequestSchema,
  GetTimelineStatsRequestSchema,
  SpintaxPreviewRequestSchema,
  SpintaxValidateRequestSchema,
} from '@shared/types/src'

const router = Router()

// =====================
// Campaign CRUD
// =====================

// List campaigns
router.get(
  '/',
  withClerkAuth,
  validateAndMerge(GetCampaignsRequestSchema),
  authenticatedRoute(campaignController.getCampaigns),
)

// Create campaign
router.post(
  '/',
  withClerkAuth,
  validateAndMerge(CreateCampaignRequestSchema),
  authenticatedRoute(campaignController.createCampaign),
)

// Get campaign by ID
router.get(
  '/:campaignId',
  withClerkAuth,
  validateAndMerge(GetCampaignRequestSchema),
  authenticatedRoute(campaignController.getCampaign),
)

// Update campaign
router.patch(
  '/:campaignId',
  withClerkAuth,
  validateAndMerge(UpdateCampaignRequestSchema),
  authenticatedRoute(campaignController.updateCampaign),
)

// Delete campaign
router.delete(
  '/:campaignId',
  withClerkAuth,
  validateAndMerge(DeleteCampaignRequestSchema),
  authenticatedRoute(campaignController.deleteCampaign),
)

// Duplicate campaign
router.post(
  '/:campaignId/duplicate',
  withClerkAuth,
  validateAndMerge(DuplicateCampaignRequestSchema),
  authenticatedRoute(campaignController.duplicateCampaign),
)

// =====================
// Campaign Status
// =====================

router.post(
  '/:campaignId/start',
  withClerkAuth,
  validateAndMerge(StartCampaignRequestSchema),
  authenticatedRoute(campaignController.startCampaign),
)

router.post(
  '/:campaignId/pause',
  withClerkAuth,
  validateAndMerge(PauseCampaignRequestSchema),
  authenticatedRoute(campaignController.pauseCampaign),
)

router.post(
  '/:campaignId/resume',
  withClerkAuth,
  validateAndMerge(ResumeCampaignRequestSchema),
  authenticatedRoute(campaignController.resumeCampaign),
)

router.post(
  '/:campaignId/stop',
  withClerkAuth,
  validateAndMerge(StopCampaignRequestSchema),
  authenticatedRoute(campaignController.stopCampaign),
)

// =====================
// Sequences
// =====================

router.get(
  '/:campaignId/sequences',
  withClerkAuth,
  validateAndMerge(GetSequencesRequestSchema),
  authenticatedRoute(campaignController.getSequences),
)

router.post(
  '/:campaignId/sequences',
  withClerkAuth,
  validateAndMerge(SaveSequencesRequestSchema),
  authenticatedRoute(campaignController.saveSequences),
)

router.delete(
  '/:campaignId/sequences/:sequenceId',
  withClerkAuth,
  validateAndMerge(DeleteSequenceRequestSchema),
  authenticatedRoute(campaignController.deleteSequence),
)

// =====================
// Campaign Inboxes
// =====================

router.get(
  '/:campaignId/inboxes',
  withClerkAuth,
  validateAndMerge(GetCampaignInboxesRequestSchema),
  authenticatedRoute(campaignController.getCampaignInboxes),
)

router.post(
  '/:campaignId/inboxes',
  withClerkAuth,
  validateAndMerge(AssignInboxesRequestSchema),
  authenticatedRoute(campaignController.assignInboxes),
)

router.delete(
  '/:campaignId/inboxes/:inboxId',
  withClerkAuth,
  validateAndMerge(RemoveInboxRequestSchema),
  authenticatedRoute(campaignController.removeInbox),
)

// =====================
// Schedule & Settings
// =====================

router.patch(
  '/:campaignId/schedule',
  withClerkAuth,
  validateAndMerge(UpdateScheduleRequestSchema),
  authenticatedRoute(campaignController.updateSchedule),
)

router.patch(
  '/:campaignId/settings',
  withClerkAuth,
  validateAndMerge(UpdateSettingsRequestSchema),
  authenticatedRoute(campaignController.updateSettings),
)

router.post(
  '/:campaignId/list',
  withClerkAuth,
  validateAndMerge(AssignListRequestSchema),
  authenticatedRoute(campaignController.assignList),
)

// =====================
// Campaign Leads
// =====================

router.get(
  '/:campaignId/leads',
  withClerkAuth,
  validateAndMerge(GetCampaignLeadsRequestSchema),
  authenticatedRoute(campaignController.getCampaignLeads),
)

router.post(
  '/:campaignId/leads/:leadId/pause',
  withClerkAuth,
  validateAndMerge(PauseLeadRequestSchema),
  authenticatedRoute(campaignController.pauseLead),
)

router.post(
  '/:campaignId/leads/:leadId/resume',
  withClerkAuth,
  validateAndMerge(ResumeLeadRequestSchema),
  authenticatedRoute(campaignController.resumeLead),
)

// =====================
// Analytics
// =====================

router.get(
  '/:campaignId/stats',
  withClerkAuth,
  validateAndMerge(GetCampaignStatsRequestSchema),
  authenticatedRoute(campaignController.getCampaignStats),
)

router.get(
  '/:campaignId/stats/sequences',
  withClerkAuth,
  validateAndMerge(GetSequenceStatsRequestSchema),
  authenticatedRoute(campaignController.getSequenceStats),
)

router.get(
  '/:campaignId/stats/variants',
  withClerkAuth,
  validateAndMerge(GetVariantStatsRequestSchema),
  authenticatedRoute(campaignController.getVariantStats),
)

router.get(
  '/:campaignId/stats/timeline',
  withClerkAuth,
  validateAndMerge(GetTimelineStatsRequestSchema),
  authenticatedRoute(campaignController.getTimelineStats),
)

// =====================
// Spintax
// =====================

router.post(
  '/spintax/preview',
  withClerkAuth,
  validateAndMerge(SpintaxPreviewRequestSchema),
  authenticatedRoute(campaignController.previewSpintax),
)

router.post(
  '/spintax/validate',
  withClerkAuth,
  validateAndMerge(SpintaxValidateRequestSchema),
  authenticatedRoute(campaignController.validateSpintax),
)

// =====================
// Campaign Validation
// =====================

router.get(
  '/:campaignId/validation',
  withClerkAuth,
  validateAndMerge(GetCampaignRequestSchema),
  authenticatedRoute(campaignController.getCampaignValidation),
)

// =====================
// Campaign Import
// =====================

router.post(
  '/:campaignId/leads/import',
  withClerkAuth,
  authenticatedRoute(campaignController.importLeadsForCampaign),
)

export default router

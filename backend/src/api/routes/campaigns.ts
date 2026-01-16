import { Router } from 'express'
import { withBetterAuth } from '../middlewares/auth'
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
  withBetterAuth,
  validateAndMerge(GetCampaignsRequestSchema),
  authenticatedRoute(campaignController.getCampaigns),
)

// Create campaign
router.post(
  '/',
  withBetterAuth,
  validateAndMerge(CreateCampaignRequestSchema),
  authenticatedRoute(campaignController.createCampaign),
)

// Get campaign by ID
router.get(
  '/:campaignId',
  withBetterAuth,
  validateAndMerge(GetCampaignRequestSchema),
  authenticatedRoute(campaignController.getCampaign),
)

// Update campaign
router.patch(
  '/:campaignId',
  withBetterAuth,
  validateAndMerge(UpdateCampaignRequestSchema),
  authenticatedRoute(campaignController.updateCampaign),
)

// Delete campaign
router.delete(
  '/:campaignId',
  withBetterAuth,
  validateAndMerge(DeleteCampaignRequestSchema),
  authenticatedRoute(campaignController.deleteCampaign),
)

// Duplicate campaign
router.post(
  '/:campaignId/duplicate',
  withBetterAuth,
  validateAndMerge(DuplicateCampaignRequestSchema),
  authenticatedRoute(campaignController.duplicateCampaign),
)

// =====================
// Campaign Status
// =====================

router.post(
  '/:campaignId/start',
  withBetterAuth,
  validateAndMerge(StartCampaignRequestSchema),
  authenticatedRoute(campaignController.startCampaign),
)

router.post(
  '/:campaignId/pause',
  withBetterAuth,
  validateAndMerge(PauseCampaignRequestSchema),
  authenticatedRoute(campaignController.pauseCampaign),
)

router.post(
  '/:campaignId/resume',
  withBetterAuth,
  validateAndMerge(ResumeCampaignRequestSchema),
  authenticatedRoute(campaignController.resumeCampaign),
)

router.post(
  '/:campaignId/stop',
  withBetterAuth,
  validateAndMerge(StopCampaignRequestSchema),
  authenticatedRoute(campaignController.stopCampaign),
)

// =====================
// Sequences
// =====================

router.get(
  '/:campaignId/sequences',
  withBetterAuth,
  validateAndMerge(GetSequencesRequestSchema),
  authenticatedRoute(campaignController.getSequences),
)

router.post(
  '/:campaignId/sequences',
  withBetterAuth,
  validateAndMerge(SaveSequencesRequestSchema),
  authenticatedRoute(campaignController.saveSequences),
)

router.delete(
  '/:campaignId/sequences/:sequenceId',
  withBetterAuth,
  validateAndMerge(DeleteSequenceRequestSchema),
  authenticatedRoute(campaignController.deleteSequence),
)

// =====================
// Campaign Inboxes
// =====================

router.get(
  '/:campaignId/inboxes',
  withBetterAuth,
  validateAndMerge(GetCampaignInboxesRequestSchema),
  authenticatedRoute(campaignController.getCampaignInboxes),
)

router.post(
  '/:campaignId/inboxes',
  withBetterAuth,
  validateAndMerge(AssignInboxesRequestSchema),
  authenticatedRoute(campaignController.assignInboxes),
)

router.delete(
  '/:campaignId/inboxes/:inboxId',
  withBetterAuth,
  validateAndMerge(RemoveInboxRequestSchema),
  authenticatedRoute(campaignController.removeInbox),
)

// =====================
// Schedule & Settings
// =====================

router.patch(
  '/:campaignId/schedule',
  withBetterAuth,
  validateAndMerge(UpdateScheduleRequestSchema),
  authenticatedRoute(campaignController.updateSchedule),
)

router.patch(
  '/:campaignId/settings',
  withBetterAuth,
  validateAndMerge(UpdateSettingsRequestSchema),
  authenticatedRoute(campaignController.updateSettings),
)

router.post(
  '/:campaignId/list',
  withBetterAuth,
  validateAndMerge(AssignListRequestSchema),
  authenticatedRoute(campaignController.assignList),
)

// =====================
// Campaign Leads
// =====================

router.get(
  '/:campaignId/leads',
  withBetterAuth,
  validateAndMerge(GetCampaignLeadsRequestSchema),
  authenticatedRoute(campaignController.getCampaignLeads),
)

router.post(
  '/:campaignId/leads/:leadId/pause',
  withBetterAuth,
  validateAndMerge(PauseLeadRequestSchema),
  authenticatedRoute(campaignController.pauseLead),
)

router.post(
  '/:campaignId/leads/:leadId/resume',
  withBetterAuth,
  validateAndMerge(ResumeLeadRequestSchema),
  authenticatedRoute(campaignController.resumeLead),
)

// =====================
// Analytics
// =====================

router.get(
  '/:campaignId/stats',
  withBetterAuth,
  validateAndMerge(GetCampaignStatsRequestSchema),
  authenticatedRoute(campaignController.getCampaignStats),
)

router.get(
  '/:campaignId/stats/sequences',
  withBetterAuth,
  validateAndMerge(GetSequenceStatsRequestSchema),
  authenticatedRoute(campaignController.getSequenceStats),
)

router.get(
  '/:campaignId/stats/variants',
  withBetterAuth,
  validateAndMerge(GetVariantStatsRequestSchema),
  authenticatedRoute(campaignController.getVariantStats),
)

router.get(
  '/:campaignId/stats/timeline',
  withBetterAuth,
  validateAndMerge(GetTimelineStatsRequestSchema),
  authenticatedRoute(campaignController.getTimelineStats),
)

// =====================
// Spintax
// =====================

router.post(
  '/spintax/preview',
  withBetterAuth,
  validateAndMerge(SpintaxPreviewRequestSchema),
  authenticatedRoute(campaignController.previewSpintax),
)

router.post(
  '/spintax/validate',
  withBetterAuth,
  validateAndMerge(SpintaxValidateRequestSchema),
  authenticatedRoute(campaignController.validateSpintax),
)

// =====================
// Campaign Validation
// =====================

router.get(
  '/:campaignId/validation',
  withBetterAuth,
  validateAndMerge(GetCampaignRequestSchema),
  authenticatedRoute(campaignController.getCampaignValidation),
)

// =====================
// Campaign Import
// =====================

router.post(
  '/:campaignId/leads/import',
  withBetterAuth,
  authenticatedRoute(campaignController.importLeadsForCampaign),
)

export default router

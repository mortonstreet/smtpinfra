import { Router } from 'express'
import { validateAndMerge } from '../middlewares/validationMiddleware'
import { authenticatedRoute } from './utils'
import {
  withBetterAuth,
  validateMemberOfOrganization,
} from '../middlewares/auth'
import {
  GetThreadsRequestSchema,
  GetThreadRequestSchema,
  UpdateThreadRequestSchema,
  GetEmailsRequestSchema,
  GetEmailRequestSchema,
  UpdateEmailRequestSchema,
  BulkUpdateEmailsRequestSchema,
  SendReplyRequestSchema,
  GetDraftsRequestSchema,
  CreateDraftRequestSchema,
  UpdateDraftRequestSchema,
  DeleteDraftRequestSchema,
  GetUniboxStatsRequestSchema,
  SearchEmailsRequestSchema,
} from '@shared/types/src'
import {
  getThreadsController,
  getThreadController,
  updateThreadController,
  getEmailsController,
  getEmailController,
  updateEmailController,
  bulkUpdateEmailsController,
  sendReplyController,
  getDraftsController,
  createDraftController,
  updateDraftController,
  deleteDraftController,
  getUniboxStatsController,
  searchEmailsController,
} from '../controllers/unibox.controller'

const router = Router()

// Thread routes
router.get(
  '/threads',
  withBetterAuth,
  validateAndMerge(GetThreadsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getThreadsController),
)

router.get(
  '/threads/:threadId',
  withBetterAuth,
  validateAndMerge(GetThreadRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getThreadController),
)

router.patch(
  '/threads/:threadId',
  withBetterAuth,
  validateAndMerge(UpdateThreadRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(updateThreadController),
)

// Email routes
router.get(
  '/emails',
  withBetterAuth,
  validateAndMerge(GetEmailsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getEmailsController),
)

router.get(
  '/emails/:emailId',
  withBetterAuth,
  validateAndMerge(GetEmailRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getEmailController),
)

router.patch(
  '/emails/:emailId',
  withBetterAuth,
  validateAndMerge(UpdateEmailRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(updateEmailController),
)

router.post(
  '/emails/bulk',
  withBetterAuth,
  validateAndMerge(BulkUpdateEmailsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(bulkUpdateEmailsController),
)

// Reply route
router.post(
  '/reply',
  withBetterAuth,
  validateAndMerge(SendReplyRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(sendReplyController),
)

// Draft routes
router.get(
  '/drafts',
  withBetterAuth,
  validateAndMerge(GetDraftsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getDraftsController),
)

router.post(
  '/drafts',
  withBetterAuth,
  validateAndMerge(CreateDraftRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(createDraftController),
)

router.patch(
  '/drafts/:draftId',
  withBetterAuth,
  validateAndMerge(UpdateDraftRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(updateDraftController),
)

router.delete(
  '/drafts/:draftId',
  withBetterAuth,
  validateAndMerge(DeleteDraftRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(deleteDraftController),
)

// Stats route
router.get(
  '/stats',
  withBetterAuth,
  validateAndMerge(GetUniboxStatsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getUniboxStatsController),
)

// Search route
router.get(
  '/search',
  withBetterAuth,
  validateAndMerge(SearchEmailsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(searchEmailsController),
)

export default router

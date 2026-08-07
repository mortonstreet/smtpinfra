import { Router } from 'express'
import { validateAndMerge } from '../middlewares/validationMiddleware'
import { authenticatedRoute } from './utils'
import {
  withClerkAuth,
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
  withClerkAuth,
  validateAndMerge(GetThreadsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getThreadsController),
)

router.get(
  '/threads/:threadId',
  withClerkAuth,
  validateAndMerge(GetThreadRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getThreadController),
)

router.patch(
  '/threads/:threadId',
  withClerkAuth,
  validateAndMerge(UpdateThreadRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(updateThreadController),
)

// Email routes
router.get(
  '/emails',
  withClerkAuth,
  validateAndMerge(GetEmailsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getEmailsController),
)

router.get(
  '/emails/:emailId',
  withClerkAuth,
  validateAndMerge(GetEmailRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getEmailController),
)

router.patch(
  '/emails/:emailId',
  withClerkAuth,
  validateAndMerge(UpdateEmailRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(updateEmailController),
)

router.post(
  '/emails/bulk',
  withClerkAuth,
  validateAndMerge(BulkUpdateEmailsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(bulkUpdateEmailsController),
)

// Reply route
router.post(
  '/reply',
  withClerkAuth,
  validateAndMerge(SendReplyRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(sendReplyController),
)

// Draft routes
router.get(
  '/drafts',
  withClerkAuth,
  validateAndMerge(GetDraftsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getDraftsController),
)

router.post(
  '/drafts',
  withClerkAuth,
  validateAndMerge(CreateDraftRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(createDraftController),
)

router.patch(
  '/drafts/:draftId',
  withClerkAuth,
  validateAndMerge(UpdateDraftRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(updateDraftController),
)

router.delete(
  '/drafts/:draftId',
  withClerkAuth,
  validateAndMerge(DeleteDraftRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(deleteDraftController),
)

// Stats route
router.get(
  '/stats',
  withClerkAuth,
  validateAndMerge(GetUniboxStatsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(getUniboxStatsController),
)

// Search route
router.get(
  '/search',
  withClerkAuth,
  validateAndMerge(SearchEmailsRequestSchema),
  validateMemberOfOrganization,
  authenticatedRoute(searchEmailsController),
)

export default router

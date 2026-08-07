import { Router } from 'express'
import { withClerkAuth } from '../middlewares/auth'
import { authenticatedRoute } from './utils'
import * as leadController from '../controllers/lead.controller'

const router = Router()

// Lead routes
router.get('/', withClerkAuth, authenticatedRoute(leadController.getLeads))
router.get(
  '/search',
  withClerkAuth,
  authenticatedRoute(leadController.searchByEmail),
)
router.post(
  '/bulk',
  withClerkAuth,
  authenticatedRoute(leadController.bulkAction),
)

router.get(
  '/:leadId',
  withClerkAuth,
  authenticatedRoute(leadController.getLead),
)
router.get(
  '/:leadId/activity',
  withClerkAuth,
  authenticatedRoute(leadController.getLeadWithActivity),
)
router.patch(
  '/:leadId',
  withClerkAuth,
  authenticatedRoute(leadController.updateLead),
)
router.delete(
  '/:leadId',
  withClerkAuth,
  authenticatedRoute(leadController.deleteLead),
)

// Tags
router.post(
  '/:leadId/tags',
  withClerkAuth,
  authenticatedRoute(leadController.addTags),
)
router.delete(
  '/:leadId/tags',
  withClerkAuth,
  authenticatedRoute(leadController.removeTags),
)

// Block/Unsubscribe
router.post(
  '/:leadId/block',
  withClerkAuth,
  authenticatedRoute(leadController.blockLead),
)
router.post(
  '/:leadId/unsubscribe',
  withClerkAuth,
  authenticatedRoute(leadController.unsubscribeLead),
)

export default router

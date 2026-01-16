import { Router } from 'express'
import { withBetterAuth } from '../middlewares/auth'
import { authenticatedRoute } from './utils'
import * as leadController from '../controllers/lead.controller'

const router = Router()

// Lead routes
router.get('/', withBetterAuth, authenticatedRoute(leadController.getLeads))
router.get(
  '/search',
  withBetterAuth,
  authenticatedRoute(leadController.searchByEmail),
)
router.post(
  '/bulk',
  withBetterAuth,
  authenticatedRoute(leadController.bulkAction),
)

router.get(
  '/:leadId',
  withBetterAuth,
  authenticatedRoute(leadController.getLead),
)
router.get(
  '/:leadId/activity',
  withBetterAuth,
  authenticatedRoute(leadController.getLeadWithActivity),
)
router.patch(
  '/:leadId',
  withBetterAuth,
  authenticatedRoute(leadController.updateLead),
)
router.delete(
  '/:leadId',
  withBetterAuth,
  authenticatedRoute(leadController.deleteLead),
)

// Tags
router.post(
  '/:leadId/tags',
  withBetterAuth,
  authenticatedRoute(leadController.addTags),
)
router.delete(
  '/:leadId/tags',
  withBetterAuth,
  authenticatedRoute(leadController.removeTags),
)

// Block/Unsubscribe
router.post(
  '/:leadId/block',
  withBetterAuth,
  authenticatedRoute(leadController.blockLead),
)
router.post(
  '/:leadId/unsubscribe',
  withBetterAuth,
  authenticatedRoute(leadController.unsubscribeLead),
)

export default router

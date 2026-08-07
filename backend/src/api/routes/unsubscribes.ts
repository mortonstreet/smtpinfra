import { Router } from 'express'
import { withClerkAuth } from '../middlewares/auth'
import { authenticatedRoute } from './utils'
import * as blocklistController from '../controllers/blocklist.controller'

const router = Router()

// Unsubscribe list routes
router.get(
  '/',
  withClerkAuth,
  authenticatedRoute(blocklistController.getUnsubscribeList),
)
router.post(
  '/',
  withClerkAuth,
  authenticatedRoute(blocklistController.addToUnsubscribeList),
)
router.delete(
  '/:id',
  withClerkAuth,
  authenticatedRoute(blocklistController.removeFromUnsubscribeList),
)

export default router

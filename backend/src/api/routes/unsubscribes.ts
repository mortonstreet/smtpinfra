import { Router } from 'express'
import { withBetterAuth } from '../middlewares/auth'
import { authenticatedRoute } from './utils'
import * as blocklistController from '../controllers/blocklist.controller'

const router = Router()

// Unsubscribe list routes
router.get(
  '/',
  withBetterAuth,
  authenticatedRoute(blocklistController.getUnsubscribeList),
)
router.post(
  '/',
  withBetterAuth,
  authenticatedRoute(blocklistController.addToUnsubscribeList),
)
router.delete(
  '/:id',
  withBetterAuth,
  authenticatedRoute(blocklistController.removeFromUnsubscribeList),
)

export default router

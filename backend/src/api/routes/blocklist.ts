import { Router } from 'express'
import { withClerkAuth } from '../middlewares/auth'
import { authenticatedRoute } from './utils'
import * as blocklistController from '../controllers/blocklist.controller'

const router = Router()

// Block list routes
router.get(
  '/',
  withClerkAuth,
  authenticatedRoute(blocklistController.getBlockList),
)
router.post(
  '/',
  withClerkAuth,
  authenticatedRoute(blocklistController.addToBlockList),
)
router.post(
  '/bulk',
  withClerkAuth,
  authenticatedRoute(blocklistController.bulkAddToBlockList),
)
router.delete(
  '/:id',
  withClerkAuth,
  authenticatedRoute(blocklistController.removeFromBlockList),
)

export default router

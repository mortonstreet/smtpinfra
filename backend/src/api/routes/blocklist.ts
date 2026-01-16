import { Router } from 'express'
import { withBetterAuth } from '../middlewares/auth'
import { authenticatedRoute } from './utils'
import * as blocklistController from '../controllers/blocklist.controller'

const router = Router()

// Block list routes
router.get(
  '/',
  withBetterAuth,
  authenticatedRoute(blocklistController.getBlockList),
)
router.post(
  '/',
  withBetterAuth,
  authenticatedRoute(blocklistController.addToBlockList),
)
router.post(
  '/bulk',
  withBetterAuth,
  authenticatedRoute(blocklistController.bulkAddToBlockList),
)
router.delete(
  '/:id',
  withBetterAuth,
  authenticatedRoute(blocklistController.removeFromBlockList),
)

export default router

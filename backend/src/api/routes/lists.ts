import { Router } from 'express'
import { withBetterAuth } from '../middlewares/auth'
import { authenticatedRoute } from './utils'
import * as listController from '../controllers/list.controller'
import * as leadController from '../controllers/lead.controller'

const router = Router()

// List routes
router.get('/', withBetterAuth, authenticatedRoute(listController.getLists))
router.post('/', withBetterAuth, authenticatedRoute(listController.createList))
router.get(
  '/search',
  withBetterAuth,
  authenticatedRoute(listController.searchLists),
)
router.get(
  '/tags',
  withBetterAuth,
  authenticatedRoute(leadController.getAllTags),
)

router.get(
  '/:listId',
  withBetterAuth,
  authenticatedRoute(listController.getList),
)
router.get(
  '/:listId/stats',
  withBetterAuth,
  authenticatedRoute(listController.getListWithStats),
)
router.patch(
  '/:listId',
  withBetterAuth,
  authenticatedRoute(listController.updateList),
)
router.delete(
  '/:listId',
  withBetterAuth,
  authenticatedRoute(listController.deleteList),
)

// List leads routes
router.get(
  '/:listId/leads',
  withBetterAuth,
  authenticatedRoute(leadController.getLeads),
)
router.post(
  '/:listId/leads',
  withBetterAuth,
  authenticatedRoute(leadController.createLead),
)

// Export route
router.get(
  '/:listId/export',
  withBetterAuth,
  authenticatedRoute(leadController.exportLeads),
)

// CSV Import routes
router.post(
  '/:listId/import/upload',
  withBetterAuth,
  authenticatedRoute(leadController.uploadCsv),
)
router.post(
  '/:listId/import/preview',
  withBetterAuth,
  authenticatedRoute(leadController.previewImport),
)
router.post(
  '/:listId/import/execute',
  withBetterAuth,
  authenticatedRoute(leadController.executeImport),
)
router.get(
  '/:listId/import/:importId',
  withBetterAuth,
  authenticatedRoute(leadController.getImportStatus),
)
router.delete(
  '/:listId/import/:importId',
  withBetterAuth,
  authenticatedRoute(leadController.cancelImport),
)

export default router

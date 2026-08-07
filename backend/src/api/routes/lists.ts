import { Router } from 'express'
import { withClerkAuth } from '../middlewares/auth'
import { authenticatedRoute } from './utils'
import * as listController from '../controllers/list.controller'
import * as leadController from '../controllers/lead.controller'

const router = Router()

// List routes
router.get('/', withClerkAuth, authenticatedRoute(listController.getLists))
router.post('/', withClerkAuth, authenticatedRoute(listController.createList))
router.get(
  '/search',
  withClerkAuth,
  authenticatedRoute(listController.searchLists),
)
router.get(
  '/tags',
  withClerkAuth,
  authenticatedRoute(leadController.getAllTags),
)

router.get(
  '/:listId',
  withClerkAuth,
  authenticatedRoute(listController.getList),
)
router.get(
  '/:listId/stats',
  withClerkAuth,
  authenticatedRoute(listController.getListWithStats),
)
router.patch(
  '/:listId',
  withClerkAuth,
  authenticatedRoute(listController.updateList),
)
router.delete(
  '/:listId',
  withClerkAuth,
  authenticatedRoute(listController.deleteList),
)

// List leads routes
router.get(
  '/:listId/leads',
  withClerkAuth,
  authenticatedRoute(leadController.getLeads),
)
router.post(
  '/:listId/leads',
  withClerkAuth,
  authenticatedRoute(leadController.createLead),
)

// Export route
router.get(
  '/:listId/export',
  withClerkAuth,
  authenticatedRoute(leadController.exportLeads),
)

// CSV Import routes
router.post(
  '/:listId/import/upload',
  withClerkAuth,
  authenticatedRoute(leadController.uploadCsv),
)
router.post(
  '/:listId/import/preview',
  withClerkAuth,
  authenticatedRoute(leadController.previewImport),
)
router.post(
  '/:listId/import/execute',
  withClerkAuth,
  authenticatedRoute(leadController.executeImport),
)
router.get(
  '/:listId/import/:importId',
  withClerkAuth,
  authenticatedRoute(leadController.getImportStatus),
)
router.delete(
  '/:listId/import/:importId',
  withClerkAuth,
  authenticatedRoute(leadController.cancelImport),
)

export default router

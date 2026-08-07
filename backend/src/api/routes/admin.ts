import { Router } from 'express'
import { withClerkAuth } from '../middlewares/auth'
import { adminOnlyRoute } from './utils'
import {
  getAdminStats,
  getAdminUsers,
  getAdminOrganizations,
  addOrganizationCredits,
} from '@/api/controllers/admin.controller'
import { validateAndMerge } from '@/api/middlewares/validationMiddleware'
import {
  AddOrganizationCreditsRequestSchema,
  AddOrganizationCreditsRequest,
} from '@shared/types/src'

const router = Router()

router.get('/stats', withClerkAuth, adminOnlyRoute<{}>(getAdminStats))
router.get('/users', withClerkAuth, adminOnlyRoute<{}>(getAdminUsers))
router.get(
  '/organizations',
  withClerkAuth,
  adminOnlyRoute<{}>(getAdminOrganizations),
)
router.post(
  '/organizations/:organizationId/credits',
  withClerkAuth,
  validateAndMerge(AddOrganizationCreditsRequestSchema),
  adminOnlyRoute<AddOrganizationCreditsRequest>(addOrganizationCredits),
)

export default router

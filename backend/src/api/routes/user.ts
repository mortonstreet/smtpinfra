import { Router } from 'express'
import {
  getUser,
  getAccount,
  getCurrentSession,
} from '@/api/controllers/user.controller'
import { authenticatedRoute } from './utils'
import { withClerkAuth } from '../middlewares/auth'

const router = Router()

router.get('/me', withClerkAuth, authenticatedRoute<{}>(getUser))

router.get('/session', withClerkAuth, authenticatedRoute<{}>(getCurrentSession))

router.get('/account', withClerkAuth, authenticatedRoute<{}>(getAccount))

export default router

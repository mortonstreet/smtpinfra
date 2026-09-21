import { Router } from 'express'
import adminRoutes from './admin'
import organizationRoutes from './organization'
import userRoutes from './user'
import notificationRoutes from './notification'
import pusherRoutes from './pusher'
import settingsRoutes from './settings'
import reputationRoutes from './reputation'
import logRoutes from './logs'
import dashboardRoutes from './dashboard'
import uniboxRoutes from './unibox'
import listsRoutes from './lists'
import leadsRoutes from './leads'
import blocklistRoutes from './blocklist'
import unsubscribesRoutes from './unsubscribes'
import campaignsRoutes from './campaigns'
import serversRoutes from './servers'
import infrastructureRoutes from './infrastructure'
import publicApiRoutes from './public-api'

const router = Router()

router.get('/health', (req, res) => {
  res.json({ status: 'ok' })
})

router.use('/admin', adminRoutes)
router.use('/organization', organizationRoutes)
router.use('/user', userRoutes)
router.use('/notifications', notificationRoutes)
router.use('/pusher', pusherRoutes)
router.use('/workspaces', settingsRoutes)
router.use('/reputation', reputationRoutes)
router.use('/logs', logRoutes)
router.use('/dashboard', dashboardRoutes)
router.use('/unibox', uniboxRoutes)
router.use('/lists', listsRoutes)
router.use('/leads', leadsRoutes)
router.use('/blocklist', blocklistRoutes)
router.use('/unsubscribes', unsubscribesRoutes)
router.use('/campaigns', campaignsRoutes)
router.use('/infrastructure', infrastructureRoutes)
router.use('/infrastructure', serversRoutes)

// API-key authenticated surface for programmatic use. Mounted last so it never
// shadows a session-authenticated route above it.
router.use('/public', publicApiRoutes)

// Sentry test route - only available in development
if (process.env.NODE_ENV === 'development') {
  router.use('/sentry', (req, res) => {
    throw new Error('Testing sentry error')
  })
}

export const apiRoutes = router

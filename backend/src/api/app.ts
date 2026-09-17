import express from 'express'
import compression from 'compression'
import cors from 'cors'
import { clerkMiddleware } from '@clerk/express'
import { errorHandler } from './middlewares/errorHandler'
import { requestLogger } from './middlewares/requestLogger'
import { initializeAuth } from './middlewares/auth'
import { apiRoutes } from './routes'
import authRoutes from './routes/auth'
import webhookRoutes from './routes/webhooks'
import publicUnsubscribeRoutes from './routes/public-unsubscribe'
import bodyParser from 'body-parser'
import { config } from '@/config'
import Sentry from '@/lib/sentry'
import { resolveUrlForwarding } from '@/services/url-forwarding.service'

const app = express()

// Middleware
// Unibox thread detail returns up to 50 messages with full bodyHtml/bodyText.
// Bounce notices embed the original message, so these responses reach several
// megabytes uncompressed.
app.use(compression())

app.use(
  cors({
    origin: config.corsOrigin,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Cookie',
      'X-Requested-With',
    ],
    exposedHeaders: ['Set-Cookie'],
  }),
)

// better-auth's toNodeHandler reads the raw request stream, so it must be
// mounted BEFORE any body-parsing middleware. If express.json() runs first it
// consumes the body and auth POSTs (e.g. send-verification-otp) hang then 500.
app.use('/api/webhooks', webhookRoutes)

// One-click unsubscribe. Mounted before the auth middleware because the
// caller is a recipient's mail client, not a logged-in user, and at /u/ so the
// link is short enough to sit comfortably in a header.
app.use('/u', express.json(), publicUnsubscribeRoutes)
app.use('/api/u', express.json(), publicUnsubscribeRoutes)
app.use('/api/auth', authRoutes)

// Populates the Clerk auth state that getAuth() reads inside withClerkAuth.
// Mounted after the webhook route so it never touches that raw body, and it
// only reads headers/cookies — unauthenticated requests still fall through to
// the route's own 401.
app.use(
  clerkMiddleware({
    secretKey: config.clerk.secretKey,
    publishableKey: config.clerk.publishableKey,
    authorizedParties: config.clerk.authorizedParties,
  }),
)

app.use(express.json())
app.use(requestLogger)
app.use(bodyParser.json())

// Health check endpoint
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

app.use(async (req, res, next) => {
  if (req.path.startsWith('/api') || !['GET', 'HEAD'].includes(req.method)) {
    return next()
  }

  try {
    const forwarding = await resolveUrlForwarding(
      req.headers.host,
      req.originalUrl,
    )
    if (!forwarding) return next()

    return res.redirect(308, forwarding.location)
  } catch (error) {
    return next(error)
  }
})

// Routes
app.use('/api', apiRoutes)

Sentry.setupExpressErrorHandler(app)

// Error handling
app.use(errorHandler)

export { app }

/**
 * `/api/v1/public` — the API-key authenticated surface.
 *
 * Thin by design: parse, delegate, map errors. Every handler takes its deps
 * from `createPublicApiRouter`, so the whole router can be mounted in a test
 * over fakes and driven with real HTTP requests — which is the point of the
 * exercise. `publicApiRouter` is the production instance, wired to the real
 * database and the real provider clients.
 */

import { Router, type ErrorRequestHandler, type RequestHandler } from 'express'
import { z } from 'zod'
import {
  PublicApiError,
  getCampaignStats,
  getDomainRegistrationSummary,
  launchCampaign,
  listDomainRegistrations,
  provisionServer,
  setCampaignStatus,
  syncDomainRegistrations,
  type PublicApiDeps,
} from '@/services/public-api.service'
import { defaultDeps } from '@/services/public-api.deps'
import {
  withPublicApiKey,
  type PublicApiRequest,
} from '@/api/middlewares/publicApiAuth'

const provisionSchema = z.object({
  name: z.string().min(1).max(63),
  serverType: z.string().optional(),
  location: z.string().optional(),
  image: z.string().optional(),
  sshKeyIds: z.array(z.union([z.string(), z.number()])).optional(),
  role: z.enum(['mail', 'dns']).optional(),
})

const sequenceSchema = z.object({
  subject: z.string().min(1),
  email_body: z.string().min(1),
  seq_delay_details: z.object({ delay_in_days: z.number() }).optional(),
})

// Smartlead accepts arbitrary extra fields on a lead and uses them for merge
// tags, so unknown keys are kept — but every value has to be a string, which is
// what its lead type declares and what the merge-tag substitution assumes.
const leadSchema = z
  .object({
    email: z.string().email(),
    first_name: z.string().optional(),
    last_name: z.string().optional(),
    company_name: z.string().optional(),
  })
  .catchall(z.string())

const launchSchema = z.object({
  name: z.string().min(1),
  sequences: z.array(sequenceSchema).min(1),
  leads: z.array(leadSchema).default([]),
  inboxEmails: z.array(z.string().email()).optional(),
  dailySendingLimit: z.number().int().positive().max(1000).optional(),
  timezone: z.string().optional(),
  // Defaults to false: creating a campaign is cheap and reversible, starting
  // one puts mail on the wire. Sending must be asked for explicitly.
  start: z.boolean().default(false),
})

const statusSchema = z.object({
  status: z.enum(['start', 'pause', 'stop']),
})

const riskLevelSchema = z.enum([
  'expired',
  'critical',
  'warning',
  'ok',
  'unknown',
])

const registrationQuerySchema = z.object({
  risk: z
    .string()
    .optional()
    .transform((v) =>
      v
        ? v
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined,
    )
    .pipe(z.array(riskLevelSchema).optional()),
  registrar: z.string().trim().optional(),
  /** 'all' includes the parked names the registrar also holds. */
  scope: z.enum(['in', 'out', 'all']).default('in'),
})

/**
 * `auth` is a parameter for the same reason `deps` is. The real middleware
 * resolves a key against the `api_key` table, which means a database; a test
 * that wants to exercise routing and orchestration should not have to stand one
 * up to get past the front door.
 */
export function createPublicApiRouter(
  deps: PublicApiDeps = defaultDeps,
  auth: RequestHandler = withPublicApiKey,
) {
  const router = Router()

  router.use(auth)

  const orgOf = (req: unknown) => (req as PublicApiRequest).organizationId

  /** Surfaces the auth result, so a caller can check a key without side effects. */
  router.get('/whoami', (req, res) => {
    res.json({ organizationId: orgOf(req) })
  })

  router.post('/servers', async (req, res, next) => {
    try {
      const body = provisionSchema.parse(req.body)
      const result = await provisionServer(deps, {
        organizationId: orgOf(req),
        ...body,
      })
      res.status(201).json(result)
    } catch (error) {
      next(error)
    }
  })

  router.post('/campaigns', async (req, res, next) => {
    try {
      const body = launchSchema.parse(req.body)
      const result = await launchCampaign(deps, {
        organizationId: orgOf(req),
        ...body,
      })
      res.status(201).json(result)
    } catch (error) {
      next(error)
    }
  })

  /**
   * Registrar expiry state, served from storage.
   *
   * Reading the stored rows rather than calling the registrar means this stays
   * fast and keeps answering when the registrar API is down — which is exactly
   * when someone is most likely to be asking whether a domain is about to
   * lapse.
   */
  router.get('/domains/registrations', async (req, res, next) => {
    try {
      const { risk, registrar, scope } = registrationQuerySchema.parse(
        req.query,
      )
      const registrations = await listDomainRegistrations(deps, orgOf(req), {
        riskLevels: risk,
        registrar,
        inScope: scope === 'all' ? undefined : scope === 'in',
      })
      res.json({ registrations, count: registrations.length })
    } catch (error) {
      next(error)
    }
  })

  router.get('/domains/registrations/summary', async (req, res, next) => {
    try {
      res.json(await getDomainRegistrationSummary(deps, orgOf(req)))
    } catch (error) {
      next(error)
    }
  })

  router.post('/domains/registrations/sync', async (req, res, next) => {
    try {
      res.json(await syncDomainRegistrations(deps, orgOf(req)))
    } catch (error) {
      next(error)
    }
  })

  router.patch('/campaigns/:campaignId/status', async (req, res, next) => {
    try {
      const { status } = statusSchema.parse(req.body)
      const campaignId = Number(req.params.campaignId)
      if (!Number.isInteger(campaignId)) {
        return res.status(400).json({
          error: {
            code: 'BAD_REQUEST',
            message: 'campaignId must be an integer',
          },
        })
      }
      res.json(await setCampaignStatus(deps, orgOf(req), campaignId, status))
    } catch (error) {
      next(error)
    }
  })

  router.get('/campaigns/:campaignId/stats', async (req, res, next) => {
    try {
      const campaignId = Number(req.params.campaignId)
      if (!Number.isInteger(campaignId)) {
        return res.status(400).json({
          error: {
            code: 'BAD_REQUEST',
            message: 'campaignId must be an integer',
          },
        })
      }
      res.json(await getCampaignStats(deps, orgOf(req), campaignId))
    } catch (error) {
      next(error)
    }
  })

  // Local error mapping so a PublicApiError keeps its status and code instead
  // of being flattened to a 500 by the global handler.
  const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
    if (error instanceof PublicApiError) {
      res
        .status(error.status)
        .json({ error: { code: error.code, message: error.message } })
      return
    }
    if (error instanceof z.ZodError) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request body failed validation',
          details: error.issues,
        },
      })
      return
    }
    next(error)
  }

  router.use(errorHandler)

  return router
}

export default createPublicApiRouter()

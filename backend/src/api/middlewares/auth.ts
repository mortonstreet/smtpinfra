import { Express, Request, Response, NextFunction } from 'express'
import passport from 'passport'
import { Strategy as JwtStrategy, ExtractJwt } from 'passport-jwt'
import { config } from '@/config'
import logger from '@/lib/logger'
import { findById } from '@/repositories/user.repository'
import { fromNodeHeaders } from 'better-auth/node'
import { getAuth } from '@clerk/express'
import { auth } from '@/lib/better-auth'
import {
  findUserByClerkId,
  findOrganizationByClerkId,
} from '@/repositories/clerk-sync.repository'
import { AuthRequest } from '@/types/handlers'
import {
  doesMemberHaveRole,
  isMemberOfOrganization,
} from '@/services/organization.service'
import { OrganizationRole } from '@shared/types/src/organization'
import { getLastActiveOrganization } from '@/repositories/auth.repository'

export const withAuth = passport.authenticate('jwt', { session: false })

export function initializeAuth(app: Express) {
  app.use(passport.initialize())

  passport.use(
    new JwtStrategy(
      {
        jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
        secretOrKey: config.jwt.secret,
      },
      async (payload, done) => {
        try {
          const user = await findById(payload.id)
          if (!user) {
            return done(null, false)
          }
          return done(null, user)
        } catch (error) {
          return done(error, false)
        }
      },
    ),
  )

  return passport
}

export const withApiKeyAuth = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const apiKey = req.headers.authorization
  if (!apiKey || apiKey !== config.webhookApiKey) {
    logger.error('Unauthorized request')
    return res.status(401).json({ error: 'Unauthorized' })
  }
  next()
}

export const withBetterAuth = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const result = await auth.api.getSession({
    headers: fromNodeHeaders(req.headers),
  })

  if (!result) {
    return res.status(401).json({ error: 'Unauthorized' })
  }

  // better-auth returns { user, session } — pull out the inner session object
  // so req.session.activeOrganizationId etc. work as expected.
  const sessionObj = (result as any).session ?? result
  const userObj = (result as any).user ?? result

  // If the session was created before the user had an org (activeOrganizationId
  // is null), fall back to a live lookup so stale sessions still work.
  if (!sessionObj.activeOrganizationId) {
    const orgId = await getLastActiveOrganization(userObj.id)
    if (orgId) {
      sessionObj.activeOrganizationId = orgId
    }
  }

  ;(req as any).user = userObj
  ;(req as any).session = sessionObj

  next()
}

/**
 * Clerk equivalent of `withBetterAuth`.
 *
 * Deliberately produces the same shape the Better Auth middleware did —
 * `req.user` as the local DBUser row and `req.session.activeOrganizationId` as
 * a local organization UUID — so controllers and route files need no changes.
 * Clerk ids never leak past this boundary: everything downstream still queries
 * on local ids.
 */
export const withClerkAuth = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  let clerkUserId: string | null = null
  let clerkOrgId: string | null | undefined = null

  try {
    const auth = getAuth(req)
    clerkUserId = auth.userId
    clerkOrgId = auth.orgId
  } catch (error) {
    // getAuth throws only if clerkMiddleware is missing from the chain; that is
    // a wiring bug, not a client error, so surface it rather than sending 401.
    logger.error({ error }, 'Clerk middleware is not configured')
    return res.status(500).json({ error: 'Auth is not configured' })
  }

  if (!clerkUserId) {
    return res.status(401).json({ error: 'Unauthorized' })
  }

  const user = await findUserByClerkId(clerkUserId)

  if (!user) {
    // Authenticated with Clerk but not provisioned locally yet. The user.created
    // webhook normally lands first; a 401 here keeps a half-provisioned account
    // from reading data, and retrying once the webhook arrives succeeds.
    logger.warn({ clerkUserId }, 'No local user for authenticated Clerk user')
    return res.status(401).json({ error: 'Unauthorized' })
  }

  let activeOrganizationId: string | null = null

  if (clerkOrgId) {
    const organization = await findOrganizationByClerkId(clerkOrgId)
    activeOrganizationId = organization?.id ?? null

    if (!organization) {
      logger.warn(
        { clerkOrgId, userId: user.id },
        'Active Clerk organization has no local organization',
      )
    }
  }

  // No org selected in Clerk (personal account, or a session predating org
  // selection) — fall back to the member's last active org so existing
  // org-scoped routes keep working.
  if (!activeOrganizationId) {
    activeOrganizationId = (await getLastActiveOrganization(user.id)) ?? null
  }

  ;(req as any).user = user
  ;(req as any).session = { userId: user.id, activeOrganizationId }

  next()
}

export const validateMemberOfOrganization = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const authReq = req as AuthRequest<{ organizationId: string }>
  const { organizationId } = req.validated
  const isMember = await isMemberOfOrganization(authReq.user.id, organizationId)
  if (!isMember) {
    return res.status(401).json({ error: 'Unauthorized' })
  }
  next()
}

export const validateMemberOfOrganizationIs =
  (roles: OrganizationRole[]) =>
  async (req: Request, res: Response, next: NextFunction) => {
    const authReq = req as AuthRequest<{ organizationId: string }>
    const { organizationId } = req.validated
    const hasRole = await doesMemberHaveRole(
      authReq.user.id,
      organizationId,
      roles,
    )
    if (!hasRole) {
      return res.status(401).json({ error: 'Unauthorized' })
    }
    next()
  }

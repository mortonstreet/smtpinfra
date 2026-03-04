import { Express, Request, Response, NextFunction } from 'express'
import passport from 'passport'
import { Strategy as JwtStrategy, ExtractJwt } from 'passport-jwt'
import { config } from '@/config'
import logger from '@/lib/logger'
import { findById } from '@/repositories/user.repository'
import { fromNodeHeaders } from 'better-auth/node'
import { auth } from '@/lib/better-auth'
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

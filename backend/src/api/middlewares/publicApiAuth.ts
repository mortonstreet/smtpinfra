/**
 * Per-organization API key authentication for the public API.
 *
 * The existing `withApiKeyAuth` compares against a single shared
 * `config.webhookApiKey`, which is right for webhooks and wrong for a customer
 * API: one key for every organization, no revocation, no attribution, and a
 * non-constant-time `!==` on the secret.
 *
 * The `api_key` table and `validateApiKey()` have existed the whole time —
 * hashed storage, prefix lookup, expiry — with nothing wired to them. This is
 * that wiring.
 */

import type { Request, Response, NextFunction } from 'express'
import { validateApiKey } from '@/services/settings.service'
import logger from '@/lib/logger'

export interface PublicApiRequest extends Request {
  organizationId: string
}

/**
 * Accepts `Authorization: Bearer sk_live_…` or a bare `X-API-Key`.
 *
 * On success the resolved organization is attached to the request and every
 * downstream handler scopes its work to it. A handler must never read an
 * organization id from the body or the query — that is how one customer's key
 * ends up operating on another customer's servers.
 */
export async function withPublicApiKey(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const header = req.headers.authorization
  const bearer = header?.startsWith('Bearer ') ? header.slice(7) : undefined
  const raw = bearer ?? (req.headers['x-api-key'] as string | undefined)

  if (!raw) {
    return res.status(401).json({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Provide an API key via Authorization: Bearer or X-API-Key',
      },
    })
  }

  try {
    const result = await validateApiKey(raw.trim())
    if (!result.valid || !result.organizationId) {
      return res
        .status(401)
        .json({ error: { code: 'UNAUTHORIZED', message: 'Invalid API key' } })
    }

    ;(req as PublicApiRequest).organizationId = result.organizationId
    next()
  } catch (error) {
    logger.error({ err: error }, 'public-api: key validation failed')
    return res.status(500).json({
      error: { code: 'INTERNAL', message: 'Could not validate API key' },
    })
  }
}

import { createHmac, timingSafeEqual } from 'node:crypto'
import { config } from '@/config'

/**
 * One-click unsubscribe links (RFC 8058).
 *
 * Google requires `List-Unsubscribe` and `List-Unsubscribe-Post` on bulk mail,
 * but the reason this matters is simpler than compliance: audited 2026-09-16,
 * not one of 13,757 messages sent in a week offered any way to opt out, so the
 * only lever a recipient had was the Report Spam button. That is precisely the
 * signal behind Gmail's "unsolicited mail" verdict, which accounted for 96% of
 * rejections.
 *
 * The token is a signed payload rather than a database row so the endpoint can
 * stay unauthenticated, do no lookup before validating, and survive a replay
 * without leaking whether an address exists.
 */

const SEPARATOR = '.'

export interface UnsubscribeToken {
  organizationId: string
  email: string
  campaignId?: string
}

const sign = (payload: string): string =>
  createHmac('sha256', config.jwt.secret).update(payload).digest('base64url')

export const createUnsubscribeToken = (token: UnsubscribeToken): string => {
  const payload = Buffer.from(
    JSON.stringify({
      o: token.organizationId,
      e: token.email.toLowerCase(),
      c: token.campaignId ?? null,
    }),
  ).toString('base64url')

  return `${payload}${SEPARATOR}${sign(payload)}`
}

export const verifyUnsubscribeToken = (
  token: string,
): UnsubscribeToken | null => {
  const [payload, signature] = token.split(SEPARATOR)
  if (!payload || !signature) return null

  const expected = sign(payload)
  // Constant-time compare; Buffers must match in length first.
  if (
    expected.length !== signature.length ||
    !timingSafeEqual(Buffer.from(expected), Buffer.from(signature))
  ) {
    return null
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as { o?: string; e?: string; c?: string | null }

    if (!decoded.o || !decoded.e) return null

    return {
      organizationId: decoded.o,
      email: decoded.e,
      campaignId: decoded.c ?? undefined,
    }
  } catch {
    return null
  }
}

/**
 * Headers to attach to outbound mail.
 *
 * The URL must be on a domain the recipient already associates with the
 * sender. A link pointing somewhere unrelated is itself a spam heuristic, so
 * this builds it from the sending domain rather than a shared platform host.
 */
export const buildUnsubscribeHeaders = (args: {
  organizationId: string
  recipientEmail: string
  sendingDomain: string
  campaignId?: string
}): Record<string, string> => {
  const token = createUnsubscribeToken({
    organizationId: args.organizationId,
    email: args.recipientEmail,
    campaignId: args.campaignId,
  })

  const url = `https://${args.sendingDomain}/u/${token}`

  return {
    'List-Unsubscribe': `<${url}>`,
    // Signals RFC 8058 support: the receiver POSTs and never shows the link.
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  }
}

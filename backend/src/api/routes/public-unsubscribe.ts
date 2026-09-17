import { Router } from 'express'
import { verifyUnsubscribeToken } from '@/services/unsubscribe-link.service'
import * as unsubscribeRepository from '@/repositories/unsubscribe.repository'
import logger from '@/lib/logger'

/**
 * Public one-click unsubscribe (RFC 8058).
 *
 * Deliberately unauthenticated - the recipient is not a user, and requiring a
 * login to stop mail is what pushes people to the Report Spam button instead.
 * The token is HMAC-signed, so a forged or tampered one is rejected before any
 * database access, and the response never reveals whether an address existed.
 */
const router = Router()

const suppress = async (token: string): Promise<boolean> => {
  const payload = verifyUnsubscribeToken(token)
  if (!payload) return false

  try {
    await unsubscribeRepository.create({
      organizationId: payload.organizationId,
      email: payload.email,
      campaignId: payload.campaignId ?? null,
      reason: 'one_click_unsubscribe',
    })
  } catch {
    // Already suppressed. From the recipient's point of view that is success.
  }

  logger.info(
    { organizationId: payload.organizationId, campaignId: payload.campaignId },
    'Recipient unsubscribed via one-click link',
  )
  return true
}

/**
 * The mail client POSTs here without ever showing the link to the user.
 * Must answer 2xx quickly; Gmail treats a failure as the sender not honouring
 * unsubscribes.
 */
router.post('/:token', async (req, res) => {
  const ok = await suppress(req.params.token)
  if (!ok) return res.status(400).json({ error: 'Invalid unsubscribe link' })
  return res.status(200).json({ status: 'unsubscribed' })
})

/** Same token, opened in a browser. */
router.get('/:token', async (req, res) => {
  const ok = await suppress(req.params.token)

  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  return res.status(ok ? 200 : 400).send(
    `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${ok ? 'Unsubscribed' : 'Link not valid'}</title>
<style>
  :root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, sans-serif; }
  body { display:grid; place-items:center; min-height:100vh; margin:0; padding:16px; }
  main { max-width:32rem; text-align:center; }
  h1 { font-size:1.25rem; margin:0 0 .5rem; }
  p { margin:0; opacity:.75; line-height:1.5; }
</style></head><body><main>
<h1>${ok ? 'You have been unsubscribed' : 'This link is not valid'}</h1>
<p>${
      ok
        ? 'You will not receive further messages from this sender. No further action is needed.'
        : 'The link may be incomplete or has already been replaced. No changes were made.'
    }</p>
</main></body></html>`,
  )
})

export default router

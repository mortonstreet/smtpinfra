import { Request, Response } from 'express'
import { verifyWebhook, type WebhookEvent } from '@clerk/express/webhooks'
import { config } from '@/config'
import * as clerkSyncService from '@/services/clerk-sync.service'
import logger from '@/lib/logger'

const supportedEvents = new Set<WebhookEvent['type']>([
  'user.created',
  'user.updated',
  'user.deleted',
  'organization.created',
  'organization.updated',
  'organization.deleted',
  'organizationMembership.created',
  'organizationMembership.updated',
  'organizationMembership.deleted',
  'organizationInvitation.created',
  'organizationInvitation.accepted',
  'organizationInvitation.revoked',
])

export const handleClerkWebhook = async (req: Request, res: Response) => {
  if (!config.clerk.webhookSecret) {
    logger.error('CLERK_WEBHOOK_SECRET is not configured')
    return res.status(500).json({ error: 'Webhook secret is not configured' })
  }

  let event: WebhookEvent
  try {
    event = await verifyWebhook(req, {
      signingSecret: config.clerk.webhookSecret,
    })
  } catch (error) {
    logger.warn({ error }, 'Unable to verify Clerk webhook')
    return res.status(400).json({ error: 'Webhook verification failed' })
  }

  const objectId =
    typeof event.data === 'object' && event.data && 'id' in event.data
      ? event.data.id
      : undefined

  if (!supportedEvents.has(event.type)) {
    logger.info(
      { clerkEventType: event.type, clerkObjectId: objectId },
      'Ignoring unsupported Clerk webhook event',
    )
    return res.status(200).json({ received: true, ignored: true })
  }

  logger.info(
    { clerkEventType: event.type, clerkObjectId: objectId },
    'Received Clerk webhook event',
  )

  // Persistence is deliberately outside the verification try//catch: a failed
  // write must answer 5xx so Clerk retries, while a bad signature stays a 400.
  try {
    await clerkSyncService.applyWebhookEvent(event)
  } catch (error) {
    logger.error(
      { error, clerkEventType: event.type, clerkObjectId: objectId },
      'Failed to apply Clerk webhook event',
    )
    return res.status(500).json({ error: 'Failed to process webhook event' })
  }

  return res.status(200).json({ received: true, processed: true })
}

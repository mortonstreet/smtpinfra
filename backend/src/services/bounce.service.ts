import * as campaignRepository from '@/repositories/campaign.repository'
import * as leadActivityRepository from '@/repositories/leadactivity.repository'
import * as unsubscribeRepository from '@/repositories/unsubscribe.repository'
import * as logService from '@/services/log.service'
import * as uniboxRepository from '@/repositories/unibox.repository'
import {
  ParsedBounce,
  shouldSuppressRecipient,
} from '@/services/bounce-classification.service'
import logger from '@/lib/logger'

export interface RecordBounceInput {
  organizationId: string
  inboxId: string
  threadId: string
  bounce: ParsedBounce
  receivedAt: Date
}

export interface RecordBounceResult {
  bounceLogged: boolean
  emailMarkedBounced: boolean
  recipientSuppressed: boolean
  threadArchived: boolean
}

/**
 * Closes the bounce feedback loop: writes `bounce_log`, flips the originating
 * send to `bounced`, records lead activity, and suppresses the recipient when
 * the address itself is dead.
 *
 * Before this existed nothing wrote `bounce_log` and nothing ever set
 * `email.status = 'bounced'`, so campaign bounce rate, the dashboard, and the
 * reputation penalty all read a hardcoded zero while a third of outbound was
 * being rejected.
 */
export const recordBounce = async (
  input: RecordBounceInput,
): Promise<RecordBounceResult> => {
  const { organizationId, inboxId, threadId, bounce, receivedAt } = input

  const result: RecordBounceResult = {
    bounceLogged: false,
    emailMarkedBounced: false,
    recipientSuppressed: false,
    threadArchived: false,
  }

  // Without a recipient there is nothing to attribute the bounce to, but the
  // bounce itself is still worth counting against the mailbox.
  const sentEmail = bounce.recipientEmail
    ? await campaignRepository.findSentEmailForBounce(
        organizationId,
        bounce.recipientEmail,
        inboxId,
        receivedAt,
      )
    : undefined

  try {
    await logService.logBounce(organizationId, {
      inboxId,
      bounceType: bounce.bounceType,
      bounceCode: bounce.bounceCode ?? undefined,
      bounceMessage: bounce.bounceMessage ?? undefined,
      recipientEmail: bounce.recipientEmail ?? 'unknown',
      // All four, not the two the backfill CLI writes. `reputationScope` is the
      // most valuable field the classifier produces — it is what separates "the
      // receiver blamed our IP" from "the receiver blamed this domain", and
      // those have opposite remedies. Discarding it meant every bounce looked
      // alike to everything downstream.
      metadata: {
        receiver: bounce.receiver,
        reason: bounce.reason,
        reputationScope: bounce.reputationScope,
        receiverCode: bounce.receiverCode,
      },
    })
    result.bounceLogged = true
  } catch (error) {
    logger.error(
      { error, organizationId, inboxId },
      'Failed to write bounce_log',
    )
  }

  if (sentEmail) {
    try {
      await campaignRepository.updateEmail(sentEmail.id, {
        status: 'bounced',
        bouncedAt: receivedAt,
        bounceType: bounce.bounceType,
      })
      result.emailMarkedBounced = true

      await leadActivityRepository.logBounced(
        sentEmail.leadId,
        sentEmail.campaignId,
        bounce.bounceType,
      )
    } catch (error) {
      logger.error(
        { error, emailId: sentEmail.id },
        'Failed to mark send as bounced',
      )
    }
  }

  // Only a dead address is suppressed. A spam block or a rate limit is an
  // infrastructure fault that is expected to recover, and suppressing on it
  // would silently burn the list.
  if (bounce.recipientEmail && shouldSuppressRecipient(bounce)) {
    try {
      await unsubscribeRepository.create({
        organizationId,
        email: bounce.recipientEmail,
        campaignId: sentEmail?.campaignId ?? null,
        reason: 'hard_bounce',
      })
      result.recipientSuppressed = true
    } catch (error) {
      // A duplicate suppression is not a failure — the address is already out.
      logger.debug(
        { error, recipient: bounce.recipientEmail },
        'Recipient already suppressed',
      )
    }
  }

  // A bounce is not a conversation. Every DSN from one relay shares the same
  // MAILER-DAEMON contact address, so they collapse into a single thread that
  // grows without bound - one had 26,862 messages and 40MB of bodies before
  // this. Archiving keeps them out of the Inbox view and its unread counts
  // while leaving them reachable under Archived.
  try {
    await uniboxRepository.archiveThreadAsBounce(organizationId, threadId)
    result.threadArchived = true
  } catch (error) {
    logger.error({ error, threadId }, 'Failed to archive bounce thread')
  }

  logger.info(
    {
      organizationId,
      inboxId,
      threadId,
      reason: bounce.reason,
      bounceType: bounce.bounceType,
      bounceCode: bounce.bounceCode,
      receiver: bounce.receiver,
      ...result,
    },
    'Recorded bounce',
  )

  return result
}

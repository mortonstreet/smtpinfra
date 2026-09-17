import { Worker, Job } from 'bullmq'
import { ImapSyncEvent, ImapSyncEventType, QueueName } from '@/types/queues'
import { config } from '@/config'
import { setRequestContext } from '@/lib/context'
import logger from '@/lib/logger'
import Sentry from '@/lib/sentry'
import { db } from '@/lib/db'
import * as uniboxRepository from '@/repositories/unibox.repository'
import {
  isBounceMessage,
  parseBounce,
} from '@/services/bounce-classification.service'
import { recordBounce } from '@/services/bounce.service'
import { pushNewEmail, pushThreadUpdated } from '@/clients/pusher.client'
import type { NewEmailPayload, ThreadUpdatedPayload } from '@shared/types/src'
import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'

// Types for IMAP credentials
interface ImapCredentials {
  host: string
  port: number
  user: string
  password: string
  tls?: boolean
}

// Shape of server.imapConfig
interface ServerImapConfig {
  host: string
  port: number
  username: string // Dovecot master user
  password: string
  secure?: boolean
  tls?: boolean
}

interface ParsedEmail {
  messageId: string
  inReplyTo?: string
  from: string // plain email address only
  fromName?: string // display name if present
  to: string
  subject: string
  text: string
  html?: string
  date: Date
}

function normalizeEmailAddress(value: string): string {
  return (
    value.match(/<([^>]+)>/)?.[1] ??
    value.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ??
    value
  )
    .trim()
    .toLowerCase()
}

function getMessageIdCandidates(messageId: string | undefined): string[] {
  if (!messageId) return []

  const values = new Set<string>()
  const tokens = messageId.match(/<[^>]+>|[^\s]+/g) ?? [messageId]

  for (const token of tokens) {
    const trimmed = token.trim()
    if (!trimmed) continue

    values.add(trimmed)

    const withoutAngles = trimmed.replace(/^<|>$/g, '')
    if (withoutAngles) {
      values.add(withoutAngles)
      values.add(`<${withoutAngles}>`)
    }
  }

  return Array.from(values)
}

function getExternalContact(
  email: ParsedEmail,
  organizationInboxEmails: Set<string>,
): { email: string; name?: string } {
  const fromEmail = normalizeEmailAddress(email.from)
  const toEmail = normalizeEmailAddress(email.to)

  if (organizationInboxEmails.has(fromEmail) && toEmail) {
    return { email: toEmail }
  }

  return { email: fromEmail, name: email.fromName }
}

/**
 * Fetch emails from an IMAP server using imapflow
 */
async function fetchEmailsFromImap(
  credentials: ImapCredentials,
  since: Date,
): Promise<ParsedEmail[]> {
  const client = new ImapFlow({
    host: credentials.host,
    port: credentials.port,
    secure: credentials.tls !== false,
    auth: {
      user: credentials.user,
      pass: credentials.password,
    },
    tls: {
      rejectUnauthorized: false, // Allow self-signed certs (Dovecot default)
    },
    logger: false,
  })

  const emails: ParsedEmail[] = []

  try {
    await client.connect()

    const lock = await client.getMailboxLock('INBOX')
    try {
      for await (const message of client.fetch(
        { since },
        { envelope: true, source: true },
      )) {
        try {
          if (!message.source || !message.envelope) {
            continue
          }

          const parsed = await simpleParser(message.source)

          const fromAddr = message.envelope.from?.[0]
          const toAddr = message.envelope.to?.[0]

          if (!fromAddr) continue

          const parsedHtml =
            typeof parsed.html === 'string' ? parsed.html : undefined

          const fromEmail = fromAddr.address ?? ''
          const toEmail = toAddr?.address ?? ''

          emails.push({
            messageId:
              message.envelope.messageId ?? `${Date.now()}-${message.uid}`,
            inReplyTo: message.envelope.inReplyTo ?? undefined,
            from: fromEmail,
            fromName: fromAddr.name || undefined,
            to: toEmail,
            subject: message.envelope.subject ?? '(no subject)',
            text: parsed.text ?? parsedHtml?.replace(/<[^>]*>/g, '') ?? '',
            html: parsedHtml,
            date: message.envelope.date ?? new Date(),
          })
        } catch (parseErr) {
          logger.warn(
            { error: parseErr, uid: message.uid },
            'Failed to parse email message',
          )
        }
      }
    } finally {
      lock.release()
    }

    await client.logout()
  } catch (error) {
    logger.error(
      { error, host: credentials.host },
      'IMAP connection/fetch error',
    )
    try {
      await client.logout()
    } catch {}
    throw error
  }

  return emails
}

/**
 * Create a new conversation thread for a standalone email.
 */
async function createThreadForEmail(
  organizationId: string,
  contactEmail: string,
  contactName: string | undefined,
  original: { campaignId?: string; leadId?: string } | null,
): Promise<string> {
  const thread = await uniboxRepository.createThread({
    organizationId,
    contactEmail,
    contactName: contactName ?? null,
    lastEmailAt: new Date(),
    emailCount: 0,
    unreadCount: 0,
    campaignIds: original?.campaignId ? [original.campaignId] : [],
    leadId: original?.leadId ?? null,
  })

  return thread.id
}

/**
 * Link email to campaign/lead if it's a reply
 */
async function findOriginalEmail(
  organizationId: string,
  inReplyTo: string | undefined,
): Promise<{ threadId?: string; campaignId?: string; leadId?: string } | null> {
  if (!inReplyTo) return null

  const messageIds = getMessageIdCandidates(inReplyTo)
  if (messageIds.length === 0) return null

  // Prefer the mirrored unibox message because it carries the exact thread.
  const uniboxEmail = await db
    .selectFrom('inbound_email')
    .where('organizationId', '=', organizationId)
    .where('messageId', 'in', messageIds)
    .select(['threadId', 'campaignId', 'leadId'])
    .executeTakeFirst()

  if (uniboxEmail) {
    return {
      threadId: uniboxEmail.threadId,
      campaignId: uniboxEmail.campaignId ?? undefined,
      leadId: uniboxEmail.leadId ?? undefined,
    }
  }

  // Fall back to the campaign email table for metadata if the sent message
  // was not mirrored into unibox.
  const sentEmail = await db
    .selectFrom('email')
    .where('organizationId', '=', organizationId)
    .where('messageId', 'in', messageIds)
    .select(['campaignId', 'leadId'])
    .executeTakeFirst()

  if (sentEmail) {
    return {
      campaignId: sentEmail.campaignId ?? undefined,
      leadId: sentEmail.leadId ?? undefined,
    }
  }

  return null
}

/**
 * Update lead status when they reply
 */
async function updateLeadStatusOnReply(leadId: string) {
  await db
    .updateTable('lead')
    .set({
      status: 'replied',
      updatedAt: new Date(),
    })
    .where('id', '=', leadId)
    .execute()

  logger.info({ leadId }, 'Updated lead status to replied')
}

/**
 * Process emails from a single inbox
 */
async function processInboxSync(organizationId: string, inboxId: string) {
  logger.info({ organizationId, inboxId }, 'Processing inbox IMAP sync')

  // Get inbox with credentials
  const inbox = await db
    .selectFrom('inbox')
    .where('id', '=', inboxId)
    .where('organizationId', '=', organizationId)
    .selectAll()
    .executeTakeFirst()

  if (!inbox) {
    logger.warn({ inboxId }, 'Inbox not found')
    return
  }

  // Get server IMAP master config
  const server = await db
    .selectFrom('server')
    .where('id', '=', inbox.serverId)
    .select(['imapConfig'])
    .executeTakeFirst()

  if (!server?.imapConfig) {
    logger.debug({ inboxId }, 'Server has no IMAP config, skipping')
    return
  }

  const imapConfig = server.imapConfig as ServerImapConfig

  // Build credentials using Dovecot master user: targetInbox*masterUser
  // Trim credentials defensively (form inputs can introduce leading/trailing whitespace)
  const credentials: ImapCredentials = {
    host: imapConfig.host.trim(),
    port: imapConfig.port,
    user: `${inbox.email}*${imapConfig.username.trim()}`,
    password: imapConfig.password.trim(),
    tls: imapConfig.tls ?? imapConfig.secure ?? true,
  }

  // Get last sync time from stats
  const stats = inbox.stats as { lastImapSyncAt?: string }
  const lastSyncAt = stats?.lastImapSyncAt
    ? new Date(stats.lastImapSyncAt)
    : new Date(Date.now() - 24 * 60 * 60 * 1000) // Default to 24 hours ago

  // Fetch new emails
  const emails = await fetchEmailsFromImap(credentials, lastSyncAt)
  const organizationInboxEmails = new Set(
    (
      await db
        .selectFrom('inbox')
        .where('organizationId', '=', organizationId)
        .select('email')
        .execute()
    ).map((i) => normalizeEmailAddress(i.email)),
  )

  logger.info({ inboxId, count: emails.length }, 'Fetched emails from IMAP')

  // Process each email
  for (const email of emails) {
    try {
      // Dedup: skip if we already stored this message ID
      if (email.messageId) {
        const existing = await db
          .selectFrom('inbound_email')
          .where('organizationId', '=', organizationId)
          .where('messageId', '=', email.messageId)
          .select('id')
          .executeTakeFirst()
        if (existing) {
          logger.debug(
            { messageId: email.messageId },
            'Skipping duplicate email',
          )
          continue
        }
      }

      // Check if this is a reply to a message we already know about.
      const original = await findOriginalEmail(organizationId, email.inReplyTo)
      const existingThread = original?.threadId
        ? await uniboxRepository.findThreadById(
            organizationId,
            original.threadId,
          )
        : null

      const contact = getExternalContact(email, organizationInboxEmails)

      // Store direction at write time so the unibox never has to derive it by
      // lowercasing fromAddress against the inbox table on every read.
      const direction = organizationInboxEmails.has(
        normalizeEmailAddress(email.from),
      )
        ? 'outbound'
        : 'inbound'
      const threadId =
        existingThread?.id ??
        (await createThreadForEmail(
          organizationId,
          contact.email,
          contact.name,
          original,
        ))

      // Create preview (first 200 chars of text)
      const bodyPreview = email.text.substring(0, 200).replace(/\s+/g, ' ')

      // A delivery status notification is not a reply. File it as read so it
      // stays out of the unread inbox, and route it to the bounce pipeline
      // instead of the lead-reply path.
      const isBounce = isBounceMessage({
        fromAddress: email.from,
        subject: email.subject,
        bodyText: email.text,
      })

      // Create inbound email record
      const inboundEmail = await uniboxRepository.createEmail({
        organizationId,
        inboxId,
        threadId,
        fromAddress: email.from,
        toAddress: email.to,
        subject: email.subject,
        bodyPreview,
        bodyHtml: email.html ?? null,
        bodyText: email.text,
        messageId: email.messageId,
        inReplyTo: email.inReplyTo ?? null,
        campaignId: original?.campaignId ?? null,
        leadId: original?.leadId ?? null,
        isRead: isBounce,
        isStarred: false,
        isArchived: false,
        direction,
        receivedAt: email.date,
      })

      // Update thread stats
      const thread = await uniboxRepository.incrementThreadCounts(
        organizationId,
        threadId,
        !isBounce,
      )

      if (isBounce) {
        await recordBounce({
          organizationId,
          inboxId,
          threadId,
          bounce: parseBounce({
            fromAddress: email.from,
            subject: email.subject,
            bodyText: email.text,
          }),
          receivedAt: email.date,
        })

        // Skip the reply path and the "new email" notification entirely.
        continue
      }

      // Update lead status and thread leadId if this is a campaign reply
      if (original?.leadId) {
        await updateLeadStatusOnReply(original.leadId)
        // Backfill thread campaign/lead metadata if not yet set
        const currentThread = await db
          .selectFrom('email_thread')
          .where('id', '=', threadId)
          .select(['campaignIds', 'leadId'])
          .executeTakeFirst()
        const nextCampaignIds = original.campaignId
          ? Array.from(
              new Set([
                ...(currentThread?.campaignIds ?? []),
                original.campaignId,
              ]),
            )
          : (currentThread?.campaignIds ?? [])

        if (
          !currentThread?.leadId ||
          nextCampaignIds.length !== (currentThread.campaignIds ?? []).length
        ) {
          await db
            .updateTable('email_thread')
            .set({
              leadId: currentThread?.leadId ?? original.leadId,
              campaignIds: nextCampaignIds,
              updatedAt: new Date(),
            })
            .where('id', '=', threadId)
            .execute()
        }
      }

      // Send real-time notification
      const newEmailPayload: NewEmailPayload = {
        threadId,
        emailId: inboundEmail.id,
        fromAddress: email.from,
        subject: email.subject,
        bodyPreview,
        receivedAt: email.date.toISOString(),
        inboxId,
      }
      await pushNewEmail(organizationId, newEmailPayload)

      // Send thread updated notification
      if (thread) {
        const threadUpdatedPayload: ThreadUpdatedPayload = {
          threadId,
          unreadCount: thread.unreadCount,
          lastEmailAt: thread.lastEmailAt.toISOString(),
          emailCount: thread.emailCount,
        }
        await pushThreadUpdated(organizationId, threadUpdatedPayload)
      }

      logger.info(
        { emailId: inboundEmail.id, from: email.from, threadId },
        'Processed inbound email',
      )
    } catch (error) {
      logger.error(
        { error, messageId: email.messageId },
        'Failed to process email',
      )
      Sentry.captureException(error, {
        extra: { messageId: email.messageId, from: email.from },
      })
    }
  }

  // Update last sync time
  await db
    .updateTable('inbox')
    .set({
      stats: {
        ...stats,
        lastImapSyncAt: new Date().toISOString(),
      },
      updatedAt: new Date(),
    })
    .where('id', '=', inboxId)
    .execute()

  logger.info(
    { inboxId, processed: emails.length },
    'Inbox IMAP sync completed',
  )
}

/**
 * Process IMAP sync for all inboxes
 */
async function processAllInboxesSync(organizationId?: string) {
  logger.info({ organizationId }, 'Processing all inboxes IMAP sync')

  // Get all active inboxes whose server has IMAP master config
  let query = db
    .selectFrom('inbox')
    .innerJoin('server', 'server.id', 'inbox.serverId')
    .where('inbox.status', '=', 'active')
    .where('server.imapConfig', 'is not', null)
    .select(['inbox.id as id', 'inbox.organizationId as organizationId'])

  if (organizationId) {
    query = query.where('inbox.organizationId', '=', organizationId)
  }

  const inboxes = await query.execute()

  logger.info({ count: inboxes.length }, 'Found inboxes to sync')

  // Process each inbox with a small delay
  for (const inbox of inboxes) {
    try {
      await processInboxSync(inbox.organizationId, inbox.id)
      // Small delay between inboxes
      await new Promise((resolve) => setTimeout(resolve, 2000))
    } catch (error) {
      logger.error({ error, inboxId: inbox.id }, 'Failed to sync inbox')
      Sentry.captureException(error, {
        extra: { inboxId: inbox.id },
      })
    }
  }

  logger.info({ count: inboxes.length }, 'All inboxes IMAP sync completed')
}

export class ImapSyncWorker {
  private worker: Worker<ImapSyncEvent>

  constructor() {
    this.worker = new Worker<ImapSyncEvent>(
      QueueName.IMAP_SYNC,
      async (job: Job<ImapSyncEvent>) => {
        setRequestContext('jobId', job.id)

        try {
          await Sentry.withScope(async (scope) => {
            scope.setContext('job', {
              id: job.id,
              name: job.name,
              data: job.data,
            })

            logger.info(
              { jobId: job.id, type: job.data.type },
              'Processing IMAP sync job',
            )

            switch (job.data.type) {
              case ImapSyncEventType.SYNC_ALL_INBOXES:
                await processAllInboxesSync(job.data.organizationId)
                break

              case ImapSyncEventType.SYNC_INBOX:
                await processInboxSync(
                  job.data.organizationId,
                  job.data.inboxId,
                )
                break

              default:
                // TypeScript exhaustiveness check
                const _exhaustive: never = job.data
                throw new Error(
                  `Unknown event type: ${(_exhaustive as ImapSyncEvent).type}`,
                )
            }
          })
        } catch (error) {
          logger.error(
            { error, jobId: job.id },
            'Failed to process IMAP sync job',
          )
          Sentry.captureException(error, {
            extra: {
              jobId: job.id,
              jobName: job.name,
              jobData: job.data,
            },
          })
          throw error
        }
      },
      {
        connection: {
          url: config.redis.url,
          ...(config.redis.useTLS && {
            tls: {
              rejectUnauthorized: false,
            },
          }),
        },
        concurrency: 3, // Process up to 3 inbox syncs concurrently
      },
    )

    // Event listeners for monitoring
    this.worker.on('completed', (job) => {
      logger.info(
        { jobId: job.id, type: job.data.type },
        'IMAP sync job completed',
      )
    })

    this.worker.on('failed', (job, error) => {
      logger.error(
        { jobId: job?.id, type: job?.data.type, error: error.message },
        'IMAP sync job failed',
      )
    })
  }

  async close() {
    await this.worker.close()
  }
}

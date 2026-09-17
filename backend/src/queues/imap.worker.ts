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
import { decryptInboxCredentials } from '@/lib/inbox-credentials'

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
  /** Which IMAP folder the message was read from. */
  folder: string
  /**
   * Whether the mailbox sent or received this message. Reading only INBOX made
   * the unibox blind to everything the mailbox sent — including mail sent by
   * external tools straight through SMTP — so direction is recorded explicitly
   * rather than inferred later.
   */
  direction: 'inbound' | 'outbound'
  /** Landed in a junk/spam folder — a direct deliverability signal. */
  isSpam: boolean
}

/**
 * Folders worth syncing, by role.
 *
 * INBOX alone cannot answer "what did this mailbox actually do": replies and
 * OOO land there, but anything the mailbox *sent* lives in Sent, and mail that
 * was filtered lives in Junk. Names vary by server, so each role lists the
 * common spellings and only those that exist are opened.
 */
const SYNC_FOLDERS: Array<{
  candidates: string[]
  direction: 'inbound' | 'outbound'
  isSpam: boolean
}> = [
  { candidates: ['INBOX'], direction: 'inbound', isSpam: false },
  {
    candidates: ['Sent', 'INBOX.Sent', 'Sent Messages', 'Sent Items'],
    direction: 'outbound',
    isSpam: false,
  },
  {
    candidates: ['Junk', 'INBOX.Junk', 'Spam', 'INBOX.spam'],
    direction: 'inbound',
    isSpam: true,
  },
]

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

    // Resolve folder names once: servers differ on Sent/Junk naming, and
    // opening one that does not exist aborts the whole sync for that mailbox.
    const available = new Set((await client.list()).map((box) => box.path))

    for (const folder of SYNC_FOLDERS) {
      const path = folder.candidates.find((candidate) =>
        available.has(candidate),
      )
      if (!path) continue

      const lock = await client.getMailboxLock(path)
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
              folder: path,
              direction: folder.direction,
              isSpam: folder.isSpam,
            })
          } catch (parseErr) {
            logger.warn(
              { error: parseErr, uid: message.uid, folder: path },
              'Failed to parse email message',
            )
          }
        }
      } finally {
        lock.release()
      }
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

const asRecord = (value: unknown): Record<string, unknown> | null => {
  if (!value) return null
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown
      return parsed && typeof parsed === 'object'
        ? (parsed as Record<string, unknown>)
        : null
    } catch {
      return null
    }
  }
  return typeof value === 'object' ? (value as Record<string, unknown>) : null
}

const trimmed = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined

/**
 * Work out how to log into a mailbox over IMAP.
 *
 * Prefers a Dovecot master user when one is actually configured, since a single
 * credential keeps working across per-mailbox password rotations. Falls back to
 * the mailbox's own credentials, which is what most servers have: the master
 * user path was the only option before, and on a server without a master passdb
 * it could never authenticate.
 */
function resolveInboxImapCredentials(
  inbox: { email: string; imapCredentials: unknown; smtpCredentials: unknown },
  server: { imapConfig: unknown; smtpConfig: unknown; hostname: string },
): ImapCredentials | null {
  const masterConfig = asRecord(server.imapConfig)
  const serverSmtp = asRecord(server.smtpConfig)
  const inboxImap = asRecord(decryptInboxCredentials(inbox.imapCredentials))
  const inboxSmtp = asRecord(decryptInboxCredentials(inbox.smtpCredentials))

  const host =
    trimmed(masterConfig?.host) ??
    trimmed(inboxImap?.host) ??
    trimmed(serverSmtp?.host) ??
    trimmed(server.hostname)

  if (!host) return null

  const port = Number(masterConfig?.port ?? inboxImap?.port ?? 993)
  const tls = (masterConfig?.tls ??
    masterConfig?.secure ??
    inboxImap?.tls ??
    true) as boolean

  const masterUser = trimmed(masterConfig?.username)
  const masterPassword = trimmed(masterConfig?.password)

  if (masterUser && masterPassword) {
    return {
      host,
      port,
      user: `${inbox.email}*${masterUser}`,
      password: masterPassword,
      tls,
    }
  }

  const password =
    trimmed(inboxImap?.password) ??
    trimmed(inboxImap?.pass) ??
    trimmed(inboxSmtp?.password) ??
    trimmed(inboxSmtp?.pass)

  if (!password) return null

  const user =
    trimmed(inboxImap?.username) ??
    trimmed(inboxImap?.user) ??
    trimmed(inboxSmtp?.username) ??
    inbox.email

  return { host, port, user, password, tls }
}

/**
 * Process emails from a single inbox
 *
 * Exported so a single mailbox can be synced on demand (CLI, backfill) without
 * standing up the whole queue worker.
 */
export async function processInboxSync(
  organizationId: string,
  inboxId: string,
) {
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

  const server = await db
    .selectFrom('server')
    .where('id', '=', inbox.serverId)
    .select(['imapConfig', 'smtpConfig', 'hostname'])
    .executeTakeFirst()

  if (!server) {
    logger.warn({ inboxId }, 'Server not found for inbox, skipping IMAP sync')
    return
  }

  const credentials = resolveInboxImapCredentials(inbox, server)

  if (!credentials) {
    // Previously this returned silently at debug level whenever the server had
    // no master IMAP config — which was every server, so the sync did nothing
    // for every mailbox and looked like it was simply finding no mail. A sync
    // that cannot run must say so.
    logger.warn(
      { inboxId, email: inbox.email },
      'No usable IMAP credentials for inbox, skipping sync',
    )
    return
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
        folder: email.folder,
        direction: email.direction,
        isSpam: email.isSpam,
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
/**
 * How many mailboxes to sync at once. Dovecot limits connections per user per
 * IP rather than in total, so distinct mailboxes do not contend; this is about
 * keeping memory bounded while parsing message sources.
 */
const ALL_INBOX_SYNC_CONCURRENCY = 8

/**
 * Guards against overlapping full syncs. The schedule fires every five minutes
 * regardless of whether the previous run finished, and a slow cycle otherwise
 * stacks runs until the process runs out of memory and restarts.
 */
let allInboxSyncInFlight = false

async function processAllInboxesSync(organizationId?: string) {
  if (allInboxSyncInFlight) {
    logger.warn(
      { organizationId },
      'Skipping IMAP sync: previous full sync is still running',
    )
    return
  }

  allInboxSyncInFlight = true
  try {
    return await runAllInboxesSync(organizationId)
  } finally {
    allInboxSyncInFlight = false
  }
}

async function runAllInboxesSync(organizationId?: string) {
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

  // Sync with bounded concurrency and no fixed delay. Running sequentially with
  // a two-second pause per mailbox cost over 12 minutes of pure sleeping for
  // 360 inboxes, so a cycle outlasted the five-minute schedule and runs stacked
  // on top of each other, each holding its own IMAP connections.
  const started = Date.now()
  let cursor = 0
  let failed = 0

  await Promise.all(
    Array.from({ length: ALL_INBOX_SYNC_CONCURRENCY }, async () => {
      while (cursor < inboxes.length) {
        const inbox = inboxes[cursor++]
        try {
          await processInboxSync(inbox.organizationId, inbox.id)
        } catch (error) {
          failed++
          logger.error({ error, inboxId: inbox.id }, 'Failed to sync inbox')
          Sentry.captureException(error, {
            extra: { inboxId: inbox.id },
          })
        }
      }
    }),
  )

  logger.info(
    { count: inboxes.length, failed, durationMs: Date.now() - started },
    'All inboxes IMAP sync completed',
  )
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

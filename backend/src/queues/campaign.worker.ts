import { Worker, Queue } from 'bullmq'
import {
  CampaignEvent,
  CampaignEventType,
  ProcessCampaignEvent,
  SendEmailEvent,
  QueueName,
} from '@/types/queues'
import { config } from '@/config'
import { setRequestContext } from '@/lib/context'
import logger from '@/lib/logger'
import Sentry from '@/lib/sentry'
import * as campaignRepository from '@/repositories/campaign.repository'
import * as inboxRepository from '@/repositories/inbox.repository'
import * as campaignService from '@/services/campaign.service'
import * as spintaxService from '@/services/spintax.service'
import * as smtpSendService from '@/services/smtp-send.service'
import * as uniboxService from '@/services/unibox.service'
import { db } from '@/lib/db'
import {
  CampaignSettings,
  CampaignSchedule,
  DBLead,
  DBInbox,
} from '@shared/db/src/types'

// Create the campaign queue
export const campaignQueue = new Queue<CampaignEvent>(
  QueueName.CAMPAIGN_SENDING,
  {
    connection: {
      url: config.redis.url,
      ...(config.redis.useTLS && {
        tls: {
          rejectUnauthorized: false,
        },
      }),
    },
  },
)

/**
 * Add a campaign processing job
 */
export const addCampaignProcessingJob = async (
  campaignId: string,
  batchSize: number = 50,
) => {
  await campaignQueue.add(
    CampaignEventType.PROCESS_CAMPAIGN,
    {
      type: CampaignEventType.PROCESS_CAMPAIGN,
      campaignId,
      batchSize,
    },
    {
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 5000,
      },
    },
  )
}

/**
 * Add an email sending job
 */
export const addEmailSendingJob = async (event: SendEmailEvent) => {
  await campaignQueue.add(CampaignEventType.SEND_EMAIL, event, {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 2000,
    },
  })
}

/**
 * Schedule recurring campaign processing for all active campaigns
 */
export const scheduleActiveCampaignProcessing = async () => {
  // This job runs every minute to check for active campaigns
  await campaignQueue.add(
    CampaignEventType.PROCESS_CAMPAIGN,
    {
      type: CampaignEventType.PROCESS_CAMPAIGN,
      campaignId: 'all', // Special value to process all active campaigns
      batchSize: 50,
    },
    {
      repeat: {
        every: 60000, // Every minute
      },
      jobId: 'campaign-processing-scheduler',
      removeOnComplete: 10,
      removeOnFail: 5,
    },
  )
}

/**
 * Process a campaign batch - find leads to send and queue individual emails
 */
const processCampaignBatch = async (event: ProcessCampaignEvent) => {
  logger.info({ campaignId: event.campaignId }, 'Processing campaign batch')

  // Handle "all" campaigns case
  if (event.campaignId === 'all') {
    const activeCampaigns = await db
      .selectFrom('campaign')
      .where('status', '=', 'active')
      .select(['id'])
      .execute()

    for (const campaign of activeCampaigns) {
      await addCampaignProcessingJob(campaign.id, event.batchSize)
    }
    return
  }

  // Get campaign
  const campaign = await campaignRepository.findById(event.campaignId)
  if (!campaign) {
    logger.warn({ campaignId: event.campaignId }, 'Campaign not found')
    return
  }

  if (campaign.status !== 'active') {
    logger.info(
      { campaignId: event.campaignId, status: campaign.status },
      'Campaign not active, skipping',
    )
    return
  }

  // Parse schedule and settings
  let schedule: CampaignSchedule
  let settings: CampaignSettings
  try {
    schedule =
      typeof campaign.schedule === 'string'
        ? JSON.parse(campaign.schedule)
        : (campaign.schedule as CampaignSchedule)
    settings =
      typeof campaign.settings === 'string'
        ? JSON.parse(campaign.settings)
        : (campaign.settings as CampaignSettings)
  } catch (parseError) {
    logger.error(
      { parseError, campaignId: event.campaignId },
      'Failed to parse campaign schedule or settings',
    )
    return
  }

  // Check if within sending window
  if (!campaignService.isWithinSendingWindow(schedule)) {
    logger.info(
      { campaignId: event.campaignId },
      'Outside sending window, skipping',
    )
    return
  }

  // Get leads ready to send
  const leadsToSend = await campaignRepository.findLeadsToSend(
    event.campaignId,
    event.batchSize,
  )

  if (leadsToSend.length === 0) {
    logger.info({ campaignId: event.campaignId }, 'No leads to send')

    // Check if campaign is complete
    const stats = await campaignRepository.getCampaignStats(event.campaignId)
    if (stats.queued === 0) {
      logger.info({ campaignId: event.campaignId }, 'Campaign completed')
      await campaignRepository.updateStatus(event.campaignId, 'completed', {
        completedAt: new Date(),
      })
    }
    return
  }

  logger.info(
    { campaignId: event.campaignId, leadsCount: leadsToSend.length },
    'Found leads to send',
  )

  // Get sequences
  const sequences = await campaignRepository.findSequencesByCampaignId(
    event.campaignId,
  )

  // Process each lead
  for (const campaignLead of leadsToSend) {
    // Get the current sequence step
    const sequence = sequences[campaignLead.currentStep]
    if (!sequence) {
      logger.warn(
        { campaignLeadId: campaignLead.id, step: campaignLead.currentStep },
        'Sequence step not found',
      )
      continue
    }

    // Select an inbox
    const inboxId = await campaignService.getNextInboxForSending(
      event.campaignId,
      settings,
      campaign.organizationId,
    )
    if (!inboxId) {
      logger.info(
        { campaignId: event.campaignId },
        'No available inbox (throttled or blocked by the bounce-rate guard)',
      )
      break
    }

    // Get inbox and lead details
    const [inbox, lead] = await Promise.all([
      db
        .selectFrom('inbox')
        .where('id', '=', inboxId)
        .selectAll()
        .executeTakeFirst(),
      db
        .selectFrom('lead')
        .where('id', '=', campaignLead.leadId)
        .selectAll()
        .executeTakeFirst(),
    ])

    if (!inbox || !lead) {
      logger.warn(
        { inboxId, leadId: campaignLead.leadId },
        'Inbox or lead not found',
      )
      continue
    }

    // Select variant based on weights
    const variantId = campaignService.selectVariant(
      sequence.variants.map((v) => ({ id: v.id, weight: v.weight })),
    )
    const variant = sequence.variants.find((v) => v.id === variantId)
    if (!variant) {
      logger.warn({ variantId }, 'Variant not found')
      continue
    }

    // Build merge field data
    const mergeData = spintaxService.buildMergeFieldData(
      {
        email: lead.email,
        firstName: lead.firstName,
        lastName: lead.lastName,
        company: lead.company,
        phone: lead.phone,
        website: lead.website,
        location: lead.location,
        customFields: lead.customFields as Record<string, string>,
      },
      {
        email: inbox.email,
        displayName: inbox.displayName,
      },
    )

    // Render subject and body
    const renderedSubject = spintaxService.renderEmail(
      variant.subject,
      mergeData,
    )
    const renderedBody = spintaxService.renderEmail(variant.body, mergeData)

    // Queue email for sending
    await addEmailSendingJob({
      type: CampaignEventType.SEND_EMAIL,
      campaignId: event.campaignId,
      campaignLeadId: campaignLead.id,
      sequenceId: sequence.id,
      variantId: variant.id,
      inboxId: inbox.id,
      leadId: lead.id,
      toAddress: lead.email,
      subject: renderedSubject,
      body: renderedBody,
      trackOpens: settings.trackOpens,
      trackClicks: settings.trackClicks,
    })

    // Update campaign lead status
    await campaignRepository.updateCampaignLead(campaignLead.id, {
      status: 'in_progress',
    })
  }
}

/**
 * Send an individual email
 */
const sendEmail = async (event: SendEmailEvent) => {
  logger.info(
    { campaignId: event.campaignId, leadId: event.leadId },
    'Sending email',
  )

  let smtpSendSucceeded = false

  try {
    // Fetch campaign and inbox in parallel
    const [campaign, inbox] = await Promise.all([
      campaignRepository.findById(event.campaignId),
      db
        .selectFrom('inbox')
        .where('id', '=', event.inboxId)
        .selectAll()
        .executeTakeFirst(),
    ])

    if (!inbox) {
      throw new Error(`Inbox ${event.inboxId} not found`)
    }

    // Fetch the server for its SMTP host/port (inbox only stores username/password)
    const server = await db
      .selectFrom('server')
      .where('id', '=', inbox.serverId)
      .selectAll()
      .executeTakeFirst()

    if (!server) {
      throw new Error(`Server for inbox ${event.inboxId} not found`)
    }

    // Merge server SMTP host/port with inbox username/password
    const resolvedInbox = smtpSendService.mergeInboxWithServer(
      inbox as DBInbox,
      server,
    )

    // Send via SMTP using per-inbox credentials
    const sendResult = await smtpSendService.sendEmail(
      resolvedInbox,
      {
        from: `"${inbox.displayName}" <${inbox.email}>`,
        to: event.toAddress,
        subject: event.subject,
        html: event.body,
      },
      server,
    )

    if (!sendResult.success) {
      throw new Error(sendResult.error ?? 'SMTP send failed')
    }
    smtpSendSucceeded = true

    const smtpConfig =
      typeof server.smtpConfig === 'string'
        ? (JSON.parse(server.smtpConfig) as Record<string, unknown>)
        : (server.smtpConfig as Record<string, unknown>)

    if (sendResult.host && sendResult.host !== smtpConfig?.host) {
      await db
        .updateTable('server')
        .set({
          smtpConfig: {
            ...smtpConfig,
            host: sendResult.host,
          },
          updatedAt: new Date(),
        })
        .where('id', '=', server.id)
        .execute()
    }

    try {
      await inboxRepository.incrementDailySendStats(event.inboxId, {
        campaign: true,
      })
    } catch (error) {
      logger.error(
        { error, inboxId: event.inboxId, campaignId: event.campaignId },
        'Failed to update inbox sent stats',
      )
    }

    // Create email record
    const email = await campaignRepository.createEmail({
      organizationId: campaign!.organizationId,
      campaignId: event.campaignId,
      sequenceId: event.sequenceId,
      variantId: event.variantId,
      leadId: event.leadId,
      inboxId: event.inboxId,
      toAddress: event.toAddress,
      subject: event.subject,
      body: event.body,
      status: 'sent',
      messageId: sendResult.messageId,
      sentAt: new Date(),
    })

    try {
      await uniboxService.recordSentEmail({
        organizationId: campaign!.organizationId,
        inboxId: event.inboxId,
        fromAddress: resolvedInbox.email,
        toAddress: event.toAddress,
        subject: event.subject,
        body: event.body,
        messageId: sendResult.messageId,
        campaignId: event.campaignId,
        leadId: event.leadId,
      })
    } catch (error) {
      logger.error(
        { error, campaignId: event.campaignId, leadId: event.leadId },
        'Failed to mirror sent email to unibox',
      )
    }

    logger.info(
      { emailId: email.id, campaignId: event.campaignId },
      'Email sent successfully',
    )

    // Get campaign lead and sequences
    const [campaignLead, sequences] = await Promise.all([
      campaignRepository.findCampaignLeadById(event.campaignId, event.leadId),
      campaignRepository.findSequencesByCampaignId(event.campaignId),
    ])

    if (campaignLead) {
      // Check if there's a next step
      const nextStepIndex = campaignLead.currentStep + 1
      if (nextStepIndex < sequences.length) {
        // Calculate next send time
        const nextSendAt = campaignService.calculateNextSendTime(
          campaignLead.currentStep,
          sequences.map((s) => ({
            delayDays: s.delayDays,
            delayHours: s.delayHours,
          })),
        )

        // Update campaign lead for next step
        await campaignRepository.updateCampaignLead(campaignLead.id, {
          currentStep: nextStepIndex,
          nextSendAt,
        })
      } else {
        // Mark lead as completed
        await campaignRepository.updateCampaignLead(campaignLead.id, {
          status: 'completed',
          completedAt: new Date(),
        })
      }
    }

    // Update stats
    const stats = await campaignRepository.getCampaignStats(event.campaignId)
    await campaignRepository.updateStats(event.campaignId, stats)
  } catch (error) {
    logger.error(
      { error, campaignId: event.campaignId, leadId: event.leadId },
      'Failed to send email',
    )

    if (!smtpSendSucceeded) {
      try {
        await inboxRepository.incrementDailySendStats(event.inboxId, {
          failed: true,
        })
      } catch (statsError) {
        logger.error(
          {
            error: statsError,
            inboxId: event.inboxId,
            campaignId: event.campaignId,
          },
          'Failed to update inbox failed stats',
        )
      }

      // Create failed email record
      await campaignRepository.createEmail({
        organizationId: (await campaignRepository.findById(event.campaignId))!
          .organizationId,
        campaignId: event.campaignId,
        sequenceId: event.sequenceId,
        variantId: event.variantId,
        leadId: event.leadId,
        inboxId: event.inboxId,
        toAddress: event.toAddress,
        subject: event.subject,
        body: event.body,
        status: 'failed',
      })
    }

    throw error
  }
}

/**
 * Campaign sending worker
 */
export class CampaignWorker {
  private worker: Worker<CampaignEvent>

  constructor() {
    this.worker = new Worker<CampaignEvent>(
      QueueName.CAMPAIGN_SENDING,
      async (job) => {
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
              'Processing campaign job',
            )

            switch (job.data.type) {
              case CampaignEventType.PROCESS_CAMPAIGN:
                await processCampaignBatch(job.data)
                break
              case CampaignEventType.SEND_EMAIL:
                await sendEmail(job.data)
                break
              default:
                throw new Error(
                  `Unknown campaign event type: ${(job.data as any).type}`,
                )
            }
          })
        } catch (error) {
          logger.error(
            { error, jobId: job.id },
            'Failed to process campaign job',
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
        concurrency: 10, // Process up to 10 jobs concurrently
      },
    )
  }

  async close() {
    await this.worker.close()
  }
}

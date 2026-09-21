import {
  reputationQueue,
  scheduleRecurringScoreCalculation,
  scheduleRecurringBlacklistCheck,
  scheduleRecurringDomainDnsCheck,
  scheduleDailyDeliverabilitySnapshot,
  scheduleDailyDomainRegistrationSync,
  scheduleRblResultIngest,
  scheduleDmarcReportIngest,
  scheduleDailyRblReputationDigest,
  scheduleRecurringWarmupStatsSync,
  scheduleRecurringSmartleadMailboxSync,
  removeScheduledReputationJobs,
  scheduleRecurringImapSync,
  removeScheduledImapSyncJobs,
} from '@/queues'
import { ReputationWorker } from '@/queues/reputation.worker'
import { ImapSyncWorker } from '@/queues/imap.worker'
import { ProvisioningWorker } from '@/queues/provisioning.worker'

import logger from '@/lib/logger'

export const startWorker = async () => {
  logger.info('Starting Worker services...')
  logger.info('Initializing Worker services...')
  let reputationWorker: ReputationWorker | null = null
  let imapSyncWorker: ImapSyncWorker | null = null
  let provisioningWorker: ProvisioningWorker | null = null

  try {
    reputationWorker = new ReputationWorker()
    logger.info('Initialized reputation worker')
  } catch (error) {
    logger.error({ error }, 'Failed to initialize reputation worker')
  }

  try {
    imapSyncWorker = new ImapSyncWorker()
    logger.info('Initialized IMAP sync worker')
  } catch (error) {
    logger.error({ error }, 'Failed to initialize IMAP sync worker')
  }

  try {
    provisioningWorker = new ProvisioningWorker()
    logger.info('Initialized provisioning worker')
  } catch (error) {
    logger.error({ error }, 'Failed to initialize provisioning worker')
  }

  // Schedule reputation queue jobs
  if (reputationWorker) {
    try {
      // Remove existing scheduled jobs to ensure clean state
      await removeScheduledReputationJobs()

      // Schedule recurring score calculation (every hour)
      await scheduleRecurringScoreCalculation()
      logger.info(
        'Scheduled recurring reputation score calculation (every hour)',
      )

      // Schedule recurring Smartlead warmup stats sync (every 15 minutes)
      await scheduleRecurringWarmupStatsSync()
      logger.info(
        'Scheduled recurring Smartlead warmup stats sync (every 15 minutes)',
      )

      // Schedule recurring Smartlead mailbox source-of-truth sync (hourly)
      await scheduleRecurringSmartleadMailboxSync()
      logger.info('Scheduled recurring Smartlead mailbox sync (hourly)')

      // Schedule recurring blacklist check for every IP (every 6 hours).
      // This was defined but never registered, so the only RBL coverage was
      // the daily digest and ip_address.reputationScore went stale for weeks.
      await scheduleRecurringBlacklistCheck()
      logger.info('Scheduled recurring blacklist check (every 6 hours)')

      // Re-verify SPF/DKIM/DMARC on every domain. Without this, broken
      // authentication records stay broken and keep reporting healthy.
      await scheduleRecurringDomainDnsCheck()
      logger.info('Scheduled recurring domain DNS check (every 6 hours)')

      // Daily deliverability rollup, so remediation has a trend to measure.
      await scheduleDailyDeliverabilitySnapshot()
      logger.info('Scheduled daily deliverability snapshot')

      // Pull registrar expiry state. Thirteen domains lapsed on 2026-09-10 and
      // nothing in the platform held a renewal date to notice with.
      await scheduleDailyDomainRegistrationSync()
      logger.info('Scheduled daily domain registration sync')

      // Join the Python monitor's 47 zones to listings, alerts and IP status.
      // Before this they drove nothing at all.
      await scheduleRblResultIngest()
      logger.info('Scheduled RBL result ingest (every 30 minutes)')

      // Open the DMARC report mailboxes. Every authenticated domain has
      // published `rua=mailto:dmarc@<domain>` for months with nothing behind
      // it, so receivers have been sending daily reports into a void.
      await scheduleDmarcReportIngest()
      logger.info('Scheduled DMARC report ingest (hourly at :35)')

      // Schedule daily full RBL monitor scan and Slack digest
      await scheduleDailyRblReputationDigest()
      logger.info('Scheduled daily RBL reputation Slack digest')
    } catch (error) {
      logger.error('Failed to schedule reputation jobs:', error)
    }
  } else {
    logger.warn(
      'Skipping reputation job scheduling because the worker failed to initialize',
    )
  }

  // Schedule IMAP sync jobs
  if (imapSyncWorker) {
    try {
      // Remove existing scheduled jobs to ensure clean state
      await removeScheduledImapSyncJobs()

      // Schedule recurring IMAP sync (every 5 minutes)
      await scheduleRecurringImapSync()
      logger.info('Scheduled recurring IMAP sync (every 5 minutes)')
    } catch (error) {
      logger.error('Failed to schedule IMAP sync jobs:', error)
    }
  } else {
    logger.warn(
      'Skipping IMAP sync scheduling because the worker failed to initialize',
    )
  }

  if (!reputationWorker && !imapSyncWorker && !provisioningWorker) {
    logger.warn(
      'No background workers could be initialized; API will continue without them',
    )
    return
  }

  const shutdown = async () => {
    logger.info('Shutting down Worker services...')

    if (reputationWorker) {
      await reputationWorker.close()
    }

    if (imapSyncWorker) {
      await imapSyncWorker.close()
    }

    if (provisioningWorker) {
      await provisioningWorker.close()
    }

    logger.info('Worker services stopped.')
    process.exit(0)
  }

  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)

  logger.info(
    'Worker is now processing events, internal tasks, and cleanup tasks...',
  )
}

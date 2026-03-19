import {
  reputationQueue,
  scheduleRecurringBlacklistCheck,
  scheduleRecurringScoreCalculation,
  scheduleRecurringWarmupStatsSync,
  removeScheduledReputationJobs,
  scheduleRecurringImapSync,
  removeScheduledImapSyncJobs,
} from '@/queues'
import { ReputationWorker } from '@/queues/reputation.worker'
import { ImapSyncWorker } from '@/queues/imap.worker'

import logger from '@/lib/logger'

logger.info('Starting Worker services...')

export const startWorker = async () => {
  logger.info('Initializing Worker services...')
  const reputationWorker = new ReputationWorker()
  const imapSyncWorker = new ImapSyncWorker()

  // Schedule reputation queue jobs
  try {
    // Remove existing scheduled jobs to ensure clean state
    await removeScheduledReputationJobs()

    // Schedule recurring blacklist check (every 6 hours)
    await scheduleRecurringBlacklistCheck()
    logger.info('Scheduled recurring blacklist check (every 6 hours)')

    // Schedule recurring score calculation (every hour)
    await scheduleRecurringScoreCalculation()
    logger.info('Scheduled recurring reputation score calculation (every hour)')

    // Schedule recurring Smartlead warmup stats sync (every 15 minutes)
    await scheduleRecurringWarmupStatsSync()
    logger.info(
      'Scheduled recurring Smartlead warmup stats sync (every 15 minutes)',
    )
  } catch (error) {
    logger.error('Failed to schedule reputation jobs:', error)
  }

  // Schedule IMAP sync jobs
  try {
    // Remove existing scheduled jobs to ensure clean state
    await removeScheduledImapSyncJobs()

    // Schedule recurring IMAP sync (every 5 minutes)
    await scheduleRecurringImapSync()
    logger.info('Scheduled recurring IMAP sync (every 5 minutes)')
  } catch (error) {
    logger.error('Failed to schedule IMAP sync jobs:', error)
  }

  const shutdown = async () => {
    logger.info('Shutting down Worker services...')
    await reputationWorker.close()
    await imapSyncWorker.close()
    logger.info('Worker services stopped.')
    process.exit(0)
  }

  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)

  logger.info(
    'Worker is now processing events, internal tasks, and cleanup tasks...',
  )
}

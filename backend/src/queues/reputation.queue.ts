import { Queue } from 'bullmq'
import {
  ReputationEvent,
  ReputationEventType,
  QueueName,
  CheckIpBlacklistEvent,
  CheckDomainDnsEvent,
  SyncWarmupStatsEvent,
  SyncAllWarmupStatsEvent,
  SyncSmartleadMailboxesEvent,
  SyncAllSmartleadMailboxesEvent,
  RegisterSmartleadInboxesEvent,
  DailyRblReputationDigestEvent,
} from '@/types/queues'
import { config } from '@/config'
import { buildQueueConnection } from '@/queues/connection'

export const reputationQueue = new Queue<ReputationEvent>(
  QueueName.REPUTATION,
  {
    connection: buildQueueConnection(),
  },
)

/**
 * Add a single IP blacklist check to the queue
 */
export const addIpBlacklistCheck = async (
  organizationId: string,
  ipAddressId: string,
) => {
  const event: CheckIpBlacklistEvent = {
    type: ReputationEventType.CHECK_IP_BLACKLIST,
    organizationId,
    ipAddressId,
  }

  await reputationQueue.add(event.type, event, {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 5000,
    },
    removeOnComplete: 100,
    removeOnFail: 50,
  })
}

/**
 * Add a domain DNS check to the queue
 */
export const addDomainDnsCheck = async (
  organizationId: string,
  domainId: string,
) => {
  const event: CheckDomainDnsEvent = {
    type: ReputationEventType.CHECK_DOMAIN_DNS,
    organizationId,
    domainId,
  }

  await reputationQueue.add(event.type, event, {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 5000,
    },
    removeOnComplete: 100,
    removeOnFail: 50,
  })
}

/**
 * Add warmup stats sync to the queue
 */
export const addWarmupStatsSync = async (
  organizationId: string,
  inboxId: string,
  provider: 'instantly' | 'smartlead',
) => {
  const event: SyncWarmupStatsEvent = {
    type: ReputationEventType.SYNC_WARMUP_STATS,
    organizationId,
    inboxId,
    provider,
  }

  await reputationQueue.add(event.type, event, {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 10000,
    },
    removeOnComplete: 100,
    removeOnFail: 50,
  })
}

/**
 * Schedule recurring warmup stats sync for all Smartlead-enabled inboxes.
 * Runs every 15 minutes.
 */
export const scheduleRecurringWarmupStatsSync = async () => {
  const event: SyncAllWarmupStatsEvent = {
    type: ReputationEventType.SYNC_ALL_WARMUP_STATS,
  }

  await reputationQueue.add(event.type, event, {
    repeat: {
      pattern: '*/15 * * * *', // Every 15 minutes
    },
    jobId: 'recurring-warmup-stats-sync',
    removeOnComplete: 10,
    removeOnFail: 5,
  })
}

/**
 * Add a Smartlead mailbox data sync to the queue.
 */
export const addSmartleadMailboxSync = async (event: {
  organizationId: string
  clientId?: string | null
  source: 'auto' | 'manual'
  runId: string
}) => {
  const queueEvent: SyncSmartleadMailboxesEvent = {
    type: ReputationEventType.SYNC_SMARTLEAD_MAILBOXES,
    organizationId: event.organizationId,
    clientId: event.clientId ?? null,
    source: event.source,
    runId: event.runId,
  }

  await reputationQueue.add(queueEvent.type, queueEvent, {
    attempts: 2,
    backoff: {
      type: 'exponential',
      delay: 15000,
    },
    removeOnComplete: 100,
    removeOnFail: 50,
  })
}

/**
 * Queue Smartlead registration for a selected set of inboxes.
 */
export const addSmartleadInboxRegistration = async (event: {
  organizationId: string
  inboxIds: string[]
  totalWarmupPerDay: number
  dailyRampUp: number
  replyRatePercent: number
  runId: string
}) => {
  const queueEvent: RegisterSmartleadInboxesEvent = {
    type: ReputationEventType.REGISTER_SMARTLEAD_INBOXES,
    organizationId: event.organizationId,
    inboxIds: event.inboxIds,
    totalWarmupPerDay: event.totalWarmupPerDay,
    dailyRampUp: event.dailyRampUp,
    replyRatePercent: event.replyRatePercent,
    runId: event.runId,
  }

  await reputationQueue.add(queueEvent.type, queueEvent, {
    attempts: 2,
    backoff: {
      type: 'exponential',
      delay: 15000,
    },
    removeOnComplete: 100,
    removeOnFail: 50,
  })
}

/**
 * Schedule recurring Smartlead mailbox sync for connected workspaces.
 * Runs hourly. Manual refreshes set a short skip window for automatic runs.
 */
export const scheduleRecurringSmartleadMailboxSync = async () => {
  const event: SyncAllSmartleadMailboxesEvent = {
    type: ReputationEventType.SYNC_ALL_SMARTLEAD_MAILBOXES,
    source: 'auto',
  }

  await reputationQueue.add(event.type, event, {
    repeat: {
      pattern: '0 * * * *',
    },
    jobId: 'recurring-smartlead-mailbox-sync',
    removeOnComplete: 10,
    removeOnFail: 5,
  })
}

/**
 * Schedule recurring blacklist check for all IPs
 * Runs every 6 hours
 */
export const scheduleRecurringBlacklistCheck = async () => {
  await reputationQueue.add(
    ReputationEventType.CHECK_ALL_BLACKLISTS,
    {
      type: ReputationEventType.CHECK_ALL_BLACKLISTS,
    },
    {
      repeat: {
        pattern: '0 */6 * * *', // Every 6 hours
      },
      jobId: 'recurring-blacklist-check',
      removeOnComplete: 10,
      removeOnFail: 5,
    },
  )
}

/**
 * Re-verify DNS authentication on every domain, every 6 hours.
 *
 * SPF/DKIM/DMARC were only ever checked on demand, so a domain could publish
 * an unusable key indefinitely and the dashboard would keep reporting it
 * healthy. This is the sweep that catches drift.
 */
export const scheduleRecurringDomainDnsCheck = async () => {
  await reputationQueue.add(
    ReputationEventType.CHECK_ALL_DOMAIN_DNS,
    { type: ReputationEventType.CHECK_ALL_DOMAIN_DNS },
    {
      repeat: { pattern: '30 */6 * * *' },
      jobId: 'recurring-domain-dns-check',
      removeOnComplete: 10,
      removeOnFail: 5,
    },
  )
}

/**
 * Pull registrar expiry state for every account, daily at 06:20 UTC.
 *
 * Daily rather than hourly because a renewal date moves once a year, and the
 * useful signal is "it is 14 days out", not "it is 14 days out, again, 23 more
 * times today". Scheduled after the DNS sweep so an operator looking at a
 * domain that just started failing SPF/DKIM/DMARC can see, on the same screen,
 * whether the registration lapsed — which is what it meant on 2026-09-10 and
 * took eleven days to work out.
 */
export const scheduleDailyDomainRegistrationSync = async () => {
  await reputationQueue.add(
    ReputationEventType.SYNC_DOMAIN_REGISTRATIONS,
    { type: ReputationEventType.SYNC_DOMAIN_REGISTRATIONS },
    {
      repeat: { pattern: '20 6 * * *' },
      jobId: 'recurring-domain-registration-sync',
      removeOnComplete: 10,
      removeOnFail: 5,
    },
  )
}

/**
 * Pull the monitor's zone results into listings and alerts, every 30 minutes.
 *
 * Reads what the Python scanner already wrote rather than querying any
 * blocklist itself, so it is cheap and can run often. Thirty minutes is chosen
 * against how fast a listing matters, not how fast one appears: a tier-1
 * listing is blocking mail from the moment it exists, and the value is in
 * noticing within the hour rather than at the next daily digest.
 */
export const scheduleRblResultIngest = async () => {
  await reputationQueue.add(
    ReputationEventType.INGEST_RBL_RESULTS,
    { type: ReputationEventType.INGEST_RBL_RESULTS },
    {
      repeat: { pattern: '*/30 * * * *' },
      jobId: 'recurring-rbl-result-ingest',
      removeOnComplete: 10,
      removeOnFail: 5,
    },
  )
}

/**
 * Poll the DMARC report mailboxes hourly.
 *
 * Hourly rather than daily because a report is a twenty-four hour window that
 * has already closed: waiting a further day to open it doubles the age of the
 * freshest signal available about who is sending as our domains. It is also
 * cheap — 74 IMAP sessions fetching from a bookmark, most of which find
 * nothing.
 *
 * Offset to :35 so it does not collide with the RBL ingest on the hour.
 */
export const scheduleDmarcReportIngest = async () => {
  await reputationQueue.add(
    ReputationEventType.INGEST_DMARC_REPORTS,
    { type: ReputationEventType.INGEST_DMARC_REPORTS },
    {
      repeat: { pattern: '35 * * * *' },
      jobId: 'recurring-dmarc-report-ingest',
      removeOnComplete: 10,
      removeOnFail: 5,
    },
  )
}

/** Daily deliverability rollup, 05:10 UTC - after the overnight send window. */
export const scheduleDailyDeliverabilitySnapshot = async () => {
  await reputationQueue.add(
    ReputationEventType.RECORD_DELIVERABILITY_SNAPSHOT,
    { type: ReputationEventType.RECORD_DELIVERABILITY_SNAPSHOT },
    {
      repeat: { pattern: '10 5 * * *' },
      jobId: 'recurring-deliverability-snapshot',
      removeOnComplete: 10,
      removeOnFail: 5,
    },
  )
}

/**
 * Schedule recurring reputation score calculation
 * Runs every hour
 */
export const scheduleRecurringScoreCalculation = async () => {
  await reputationQueue.add(
    ReputationEventType.CALCULATE_REPUTATION_SCORES,
    {
      type: ReputationEventType.CALCULATE_REPUTATION_SCORES,
    },
    {
      repeat: {
        pattern: '0 * * * *', // Every hour
      },
      jobId: 'recurring-score-calculation',
      removeOnComplete: 10,
      removeOnFail: 5,
    },
  )
}

/**
 * Schedule the daily infrastructure RBL scan and Slack reputation digest.
 */
export const scheduleDailyRblReputationDigest = async () => {
  const event: DailyRblReputationDigestEvent = {
    type: ReputationEventType.DAILY_RBL_REPUTATION_DIGEST,
  }

  await reputationQueue.add(event.type, event, {
    repeat: {
      pattern: config.reputation.dailyDigestCron,
    },
    jobId: 'recurring-rbl-reputation-digest',
    removeOnComplete: 10,
    removeOnFail: 5,
  })
}

/**
 * Remove all scheduled reputation jobs
 */
export const removeScheduledReputationJobs = async () => {
  const schedulers = await reputationQueue.getJobSchedulers()
  for (const scheduler of schedulers) {
    await reputationQueue.removeJobScheduler(scheduler.key)
  }
}

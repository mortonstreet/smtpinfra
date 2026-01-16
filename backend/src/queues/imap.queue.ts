import { Queue } from 'bullmq'
import {
  ImapSyncEvent,
  ImapSyncEventType,
  QueueName,
  SyncInboxEvent,
} from '@/types/queues'
import { config } from '@/config'

export const imapSyncQueue = new Queue<ImapSyncEvent>(QueueName.IMAP_SYNC, {
  connection: {
    url: config.redis.url,
    ...(config.redis.useTLS && {
      tls: {
        rejectUnauthorized: false,
      },
    }),
  },
})

/**
 * Add a single inbox IMAP sync to the queue
 */
export const addInboxSync = async (organizationId: string, inboxId: string) => {
  const event: SyncInboxEvent = {
    type: ImapSyncEventType.SYNC_INBOX,
    organizationId,
    inboxId,
  }

  await imapSyncQueue.add(event.type, event, {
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
 * Schedule recurring IMAP sync for all inboxes
 * Runs every 5 minutes
 */
export const scheduleRecurringImapSync = async () => {
  await imapSyncQueue.add(
    ImapSyncEventType.SYNC_ALL_INBOXES,
    {
      type: ImapSyncEventType.SYNC_ALL_INBOXES,
    },
    {
      repeat: {
        pattern: '*/5 * * * *', // Every 5 minutes
      },
      jobId: 'recurring-imap-sync',
      removeOnComplete: 10,
      removeOnFail: 5,
    },
  )
}

/**
 * Remove all scheduled IMAP sync jobs
 */
export const removeScheduledImapSyncJobs = async () => {
  const schedulers = await imapSyncQueue.getJobSchedulers()
  for (const scheduler of schedulers) {
    await imapSyncQueue.removeJobScheduler(scheduler.key)
  }
}

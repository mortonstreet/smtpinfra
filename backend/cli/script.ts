/**
 * CLI helper to trigger an immediate IMAP sync for all inboxes.
 * Usage: pnpm tsx cli/script.ts
 *
 * Requires DATABASE_URL and REDIS_URL env vars (reads from .env automatically).
 */
import '@/lib/load-env'
import { Queue } from 'bullmq'
import { ImapSyncEventType, QueueName } from '@/types/queues'
import { config } from '@/config'

const queue = new Queue(QueueName.IMAP_SYNC, {
  connection: {
    url: config.redis.url,
    ...(config.redis.useTLS && { tls: { rejectUnauthorized: false } }),
  },
})

async function main() {
  console.log('Enqueueing SYNC_ALL_INBOXES job...')
  await queue.add(
    ImapSyncEventType.SYNC_ALL_INBOXES,
    { type: ImapSyncEventType.SYNC_ALL_INBOXES },
    { removeOnComplete: 5, removeOnFail: 5 },
  )
  console.log('✓ Job enqueued. Check worker logs for results.')
  await queue.close()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

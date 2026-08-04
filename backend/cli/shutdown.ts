import { db } from '@/lib/db'
import { imapSyncQueue, provisioningQueue, reputationQueue } from '@/queues'

/**
 * Ends a CLI script cleanly.
 *
 * Importing any service pulls in `@/queues`, which instantiates EVERY queue at
 * module load — each with its own Redis connection — plus the Kysely pool. Those
 * open handles keep node alive, so a script that just returns from main() hangs
 * forever.
 *
 * Escaping that hang with process.exit() is not the answer either: in
 * development the logger writes through a pino-pretty transport running on a
 * worker thread, and exiting while it tears down trips a libuv assertion on
 * Windows (`!(handle->flags & UV_HANDLE_CLOSING)` in async.c), turning a
 * successful run into exit status 3221226505.
 *
 * So close the handles we own and let node exit on its own once the log
 * transport has drained. Only the failure path sets a code, via process.exitCode
 * rather than a forced exit.
 */
export async function shutdownCli(exitCode = 0): Promise<void> {
  await Promise.allSettled([
    provisioningQueue.close(),
    reputationQueue.close(),
    imapSyncQueue.close(),
    db.destroy(),
  ])

  if (exitCode !== 0) {
    process.exitCode = exitCode
  }
}

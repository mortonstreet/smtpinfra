import { config } from '@/config'

/**
 * Connection options shared by every BullMQ queue.
 *
 * Queues are constructed at module scope, so importing any service that
 * touches one opens a Redis connection whether or not the process will ever
 * enqueue anything. That is fine on the server, which has Redis. It is not
 * fine in the operator CLIs, which import those services for unrelated reasons
 * and typically run on a machine where Redis is not up.
 *
 * With the default settings an unreachable Redis retries forever, and ioredis
 * allocates an AggregateError per attempt. Over a long run that is not noise —
 * it is a leak. A 12-server provisioning run was killed by the OS for low
 * memory after ~35 minutes, having accumulated thousands of them, and the
 * failure looked like a hang rather than what it was.
 *
 * So CLIs opt into a bounded retry: the connection gives up instead of
 * spinning, and the command they were actually running survives. Server
 * behaviour is deliberately untouched — a production queue should reconnect
 * indefinitely.
 */
export const buildQueueConnection = () => {
  const base = {
    url: config.redis.url,
    ...(config.redis.useTLS && {
      tls: {
        rejectUnauthorized: false,
      },
    }),
  }

  if (!isCliContext()) return base

  return {
    ...base,
    // Nothing connects until a command is actually issued. A CLI that never
    // enqueues anything never opens a socket.
    lazyConnect: true,
    // Give up rather than retry forever. The number is small because any CLI
    // reaching this is already running without Redis and is not going to start
    // having it mid-run.
    retryStrategy: (attempts: number) => (attempts > 3 ? null : 200),
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
  }
}

/**
 * Whether this process is an operator CLI rather than the server.
 *
 * Set explicitly by the CLIs rather than inferred, so the server can never
 * accidentally acquire a connection that gives up.
 */
export const isCliContext = () => process.env.SMTPINFRA_CLI === '1'

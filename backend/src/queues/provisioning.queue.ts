import { Queue } from 'bullmq'
import {
  ProvisioningEvent,
  ProvisioningEventType,
  QueueName,
  ProvisionContaboMailServerEvent,
} from '@/types/queues'
import { config } from '@/config'

export const provisioningQueue = new Queue<ProvisioningEvent>(
  QueueName.PROVISIONING,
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
 * Queues a Contabo mail server provision. The instance has NOT been purchased at
 * this point — the worker runs preflight and then buys it. Retries are disabled
 * on purpose: a retried job would purchase a second non-refundable instance.
 * Recovery is a deliberate user action (reinstall the existing instance).
 */
export const addContaboMailServerProvision = async (
  organizationId: string,
  jobId: string,
) => {
  const event: ProvisionContaboMailServerEvent = {
    type: ProvisioningEventType.PROVISION_CONTABO_MAIL_SERVER,
    organizationId,
    jobId,
  }

  await provisioningQueue.add(event.type, event, {
    attempts: 1,
    removeOnComplete: 100,
    removeOnFail: 100,
  })
}

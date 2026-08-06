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

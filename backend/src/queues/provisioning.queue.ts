import { Queue } from 'bullmq'
import {
  ProvisioningEvent,
  ProvisioningEventType,
  QueueName,
  ProvisionContaboMailServerEvent,
} from '@/types/queues'
import { buildQueueConnection } from '@/queues/connection'

export const provisioningQueue = new Queue<ProvisioningEvent>(
  QueueName.PROVISIONING,
  {
    connection: buildQueueConnection(),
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

import { Worker, Job } from 'bullmq'
import {
  ProvisioningEvent,
  ProvisioningEventType,
  QueueName,
} from '@/types/queues'
import { config } from '@/config'
import { setRequestContext } from '@/lib/context'
import logger from '@/lib/logger'
import Sentry from '@/lib/sentry'
import { runContaboMailServerProvisioningJob } from '@/services/infrastructure.service'

export class ProvisioningWorker {
  private worker: Worker<ProvisioningEvent>

  constructor() {
    this.worker = new Worker<ProvisioningEvent>(
      QueueName.PROVISIONING,
      async (job: Job<ProvisioningEvent>) => {
        setRequestContext('jobId', job.id)

        try {
          await Sentry.withScope(async (scope) => {
            scope.setContext('job', {
              id: job.id,
              name: job.name,
              data: job.data,
            })

            logger.info(
              { jobId: job.id, type: job.data.type },
              'Processing provisioning job',
            )

            switch (job.data.type) {
              case ProvisioningEventType.PROVISION_CONTABO_MAIL_SERVER:
                await runContaboMailServerProvisioningJob(
                  job.data.organizationId,
                  job.data.jobId,
                )
                break

              default: {
                const _exhaustive: never = job.data.type
                throw new Error(`Unknown event type: ${String(_exhaustive)}`)
              }
            }
          })
        } catch (error) {
          logger.error(
            { error, jobId: job.id },
            'Failed to process provisioning job',
          )
          Sentry.captureException(error, {
            extra: {
              jobId: job.id,
              jobName: job.name,
              jobData: job.data,
            },
          })
          throw error
        }
      },
      {
        connection: {
          url: config.redis.url,
          ...(config.redis.useTLS && {
            tls: {
              rejectUnauthorized: false,
            },
          }),
        },
        // Provisioning is long-running (an instance can sit in `provisioning`
        // for many minutes) but low-volume, so keep concurrency small.
        concurrency: 2,
      },
    )

    this.worker.on('completed', (job) => {
      logger.info(
        { jobId: job.id, type: job.data.type },
        'Provisioning job completed',
      )
    })

    this.worker.on('failed', (job, error) => {
      logger.error(
        { jobId: job?.id, type: job?.data.type, error: error.message },
        'Provisioning job failed',
      )
    })
  }

  async close() {
    await this.worker.close()
  }
}

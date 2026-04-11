import { Worker, Job } from 'bullmq'
import { ReputationEvent, ReputationEventType, QueueName } from '@/types/queues'
import { config } from '@/config'
import { setRequestContext } from '@/lib/context'
import logger from '@/lib/logger'
import Sentry from '@/lib/sentry'
import { db } from '@/lib/db'
import * as blacklistService from '@/services/blacklist.service'
import * as reputationScoreService from '@/services/reputation-score.service'
import * as reputationRepository from '@/repositories/reputation.repository'
import * as inboxRepository from '@/repositories/inbox.repository'
import * as smartleadIntegration from '@/integrations/smartlead.integration'
import * as settingsService from '@/services/settings.service'
import { sql } from 'kysely'

/**
 * Sync warmup stats for every Smartlead-enabled inbox across all orgs.
 * Queued by the recurring scheduler every 15 minutes.
 */
async function processAllWarmupStatsSync() {
  logger.info('Syncing warmup stats for all Smartlead inboxes')

  // Find all inboxes where warmupConfig.provider = 'smartlead' and enabled = true.
  const inboxes = await db
    .selectFrom('inbox')
    .select(['id', 'organizationId', 'clientId', 'warmupConfig'])
    .where(sql<string>`"warmupConfig"->>'provider'`, '=', 'smartlead')
    .where(sql<string>`"warmupConfig"->>'enabled'`, '=', 'true')
    .execute()

  logger.info({ count: inboxes.length }, 'Found Smartlead inboxes to sync')

  for (const inbox of inboxes) {
    const cfg = inbox.warmupConfig as Record<string, unknown> | null
    if (!cfg?.enabled || cfg?.provider !== 'smartlead') continue

    try {
      await processWarmupStatsSync(inbox.organizationId, inbox.id, 'smartlead')
    } catch (err) {
      logger.error(
        { err, inboxId: inbox.id },
        'Failed to sync warmup stats for inbox',
      )
    }
  }
}

/**
 * Sync warmup stats from Smartlead into our warmup_stats table.
 */
async function processWarmupStatsSync(
  organizationId: string,
  inboxId: string,
  provider: string,
) {
  logger.info({ organizationId, inboxId, provider }, 'Syncing warmup stats')

  if (provider !== 'smartlead') {
    logger.info({ provider }, 'No sync needed for seed_pool provider')
    return
  }

  const inbox = await inboxRepository.findById(organizationId, inboxId)
  if (!inbox) {
    logger.warn({ inboxId }, 'Inbox not found for warmup stats sync')
    return
  }

  const warmupConfig = inbox.warmupConfig as Record<string, unknown> | null
  const accountId = warmupConfig?.smartleadAccountId as number | undefined

  if (!accountId) {
    logger.warn(
      { inboxId },
      'No Smartlead account ID stored on inbox — skipping sync',
    )
    return
  }

  const apiKey = await settingsService.getSmartleadApiKeyForClient(
    organizationId,
    (inbox as { clientId?: string | null }).clientId ?? null,
  )
  if (!apiKey) {
    logger.warn({ organizationId }, 'Smartlead integration not configured')
    return
  }

  const stats = await smartleadIntegration.getWarmupStats(apiKey, accountId, 7)

  for (const stat of stats) {
    const date = new Date(stat.date)
    if (isNaN(date.getTime())) continue

    await reputationRepository.upsertWarmupStats({
      inboxId,
      date,
      sent: stat.total_sent,
      inbox: stat.inbox_count,
      spam: stat.spam_count,
      replies: stat.reply_count,
      inboxRate: stat.inbox_rate,
    })
  }

  logger.info(
    { inboxId, statCount: stats.length },
    'Warmup stats synced from Smartlead',
  )
}

/**
 * Process blacklist check for a single IP
 */
async function processIpBlacklistCheck(
  organizationId: string,
  ipAddressId: string,
) {
  logger.info({ organizationId, ipAddressId }, 'Processing IP blacklist check')

  // Get IP address
  const ip = await reputationRepository.findIpAddressById(
    organizationId,
    ipAddressId,
  )
  if (!ip) {
    logger.warn({ ipAddressId }, 'IP address not found')
    return
  }

  // Check all blacklists
  const blacklistStatus = await blacklistService.checkAllBlacklists(ip.address)

  // Get current metrics (default if none)
  const metrics = reputationScoreService.getDefaultIpMetrics()

  // Calculate score
  const score = reputationScoreService.calculateIpReputationScore(
    blacklistStatus,
    metrics,
  )

  // Store result
  await reputationRepository.createIpReputation({
    ipAddressId,
    score,
    blacklistStatus,
    metrics,
    checkedAt: new Date(),
  })

  const isBlacklisted = blacklistStatus.some((status) => status.listed)
  await reputationRepository.updateIpAddressStatus(
    ipAddressId,
    isBlacklisted ? 'blacklisted' : 'active',
    score,
  )

  // Check if we need to create an alert
  const severity = blacklistService.getBlacklistSeverity(blacklistStatus)
  if (severity !== 'none') {
    const listedProviders = blacklistStatus
      .filter((b) => b.listed)
      .map((b) => b.provider)
      .join(', ')

    await reputationRepository.createAlert({
      organizationId,
      type: 'blacklist_added',
      severity,
      resourceType: 'ip',
      resourceId: ipAddressId,
      message: `IP ${ip.address} is listed on: ${listedProviders}`,
      details: { blacklistStatus },
    })

    logger.warn(
      { ip: ip.address, listedProviders },
      'IP listed on blacklist(s)',
    )
  }

  logger.info(
    {
      ip: ip.address,
      score,
      blacklistCount: blacklistStatus.filter((b) => b.listed).length,
    },
    'IP blacklist check completed',
  )
}

/**
 * Process blacklist check for all IPs
 */
async function processAllBlacklistChecks(organizationId?: string) {
  logger.info({ organizationId }, 'Processing all IP blacklist checks')

  // Get all IPs (optionally filtered by organization)
  let query = db.selectFrom('ip_address').selectAll()

  if (organizationId) {
    query = query.where('organizationId', '=', organizationId)
  }

  const ips = await query.execute()

  logger.info({ count: ips.length }, 'Found IPs to check')

  // Process each IP with a small delay to avoid overwhelming DNS servers
  for (const ip of ips) {
    try {
      await processIpBlacklistCheck(ip.organizationId, ip.id)
      // Small delay between checks
      await new Promise((resolve) => setTimeout(resolve, 1000))
    } catch (error) {
      logger.error({ error, ipId: ip.id }, 'Failed to check IP blacklist')
      Sentry.captureException(error, {
        extra: { ipId: ip.id, address: ip.address },
      })
    }
  }

  logger.info({ count: ips.length }, 'All IP blacklist checks completed')
}

/**
 * Process DNS check for a domain
 */
async function processDomainDnsCheck(organizationId: string, domainId: string) {
  logger.info({ organizationId, domainId }, 'Processing domain DNS check')

  const domain = await reputationRepository.findDomainById(
    organizationId,
    domainId,
  )
  if (!domain) {
    logger.warn({ domainId }, 'Domain not found')
    return
  }

  // Get DNS status from domain record
  const dnsStatus = domain.dnsStatus as {
    spf?: { valid?: boolean; verified?: boolean }
    dkim?: { valid?: boolean; verified?: boolean }
    dmarc?: { valid?: boolean; verified?: boolean }
  }

  const spfValid = dnsStatus?.spf?.valid ?? dnsStatus?.spf?.verified ?? false
  const dkimValid = dnsStatus?.dkim?.valid ?? dnsStatus?.dkim?.verified ?? false
  const dmarcValid =
    dnsStatus?.dmarc?.valid ?? dnsStatus?.dmarc?.verified ?? false

  const authStatus = {
    spf: {
      valid: spfValid,
      issues: spfValid ? [] : ['SPF record not found or invalid'],
    },
    dkim: {
      valid: dkimValid,
      issues: dkimValid ? [] : ['DKIM record not found or invalid'],
    },
    dmarc: {
      valid: dmarcValid,
      issues: dmarcValid ? [] : ['DMARC record not found or invalid'],
    },
  }

  // Store domain health
  await reputationRepository.createDomainHealth({
    domainId,
    authStatus,
    metrics: {},
    checkedAt: new Date(),
  })

  // Check for auth failures
  const authScore = reputationScoreService.calculateDomainAuthScore(authStatus)
  if (authScore < 100) {
    await reputationRepository.createAlert({
      organizationId,
      type: 'auth_failure',
      severity: authScore === 0 ? 'critical' : 'warning',
      resourceType: 'domain',
      resourceId: domainId,
      message: `Domain ${domain.name} has authentication issues (${authScore}% valid)`,
      details: { authStatus },
    })
  }

  logger.info({ domain: domain.name, authScore }, 'Domain DNS check completed')
}

/**
 * Calculate reputation scores for all IPs
 */
async function processScoreCalculation(organizationId?: string) {
  logger.info({ organizationId }, 'Processing reputation score calculation')

  // This would aggregate metrics from email send logs in production
  // For now, we just log that it ran
  logger.info('Reputation score calculation completed')
}

export class ReputationWorker {
  private worker: Worker<ReputationEvent>

  constructor() {
    this.worker = new Worker<ReputationEvent>(
      QueueName.REPUTATION,
      async (job: Job<ReputationEvent>) => {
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
              'Processing reputation job',
            )

            switch (job.data.type) {
              case ReputationEventType.CHECK_ALL_BLACKLISTS:
                await processAllBlacklistChecks(job.data.organizationId)
                break

              case ReputationEventType.CHECK_IP_BLACKLIST:
                await processIpBlacklistCheck(
                  job.data.organizationId,
                  job.data.ipAddressId,
                )
                break

              case ReputationEventType.CHECK_DOMAIN_DNS:
                await processDomainDnsCheck(
                  job.data.organizationId,
                  job.data.domainId,
                )
                break

              case ReputationEventType.SYNC_WARMUP_STATS:
                await processWarmupStatsSync(
                  job.data.organizationId,
                  job.data.inboxId,
                  job.data.provider,
                )
                break

              case ReputationEventType.SYNC_ALL_WARMUP_STATS:
                await processAllWarmupStatsSync()
                break

              case ReputationEventType.CALCULATE_REPUTATION_SCORES:
                await processScoreCalculation(job.data.organizationId)
                break

              default:
                // TypeScript exhaustiveness check
                const _exhaustive: never = job.data
                throw new Error(
                  `Unknown event type: ${(_exhaustive as ReputationEvent).type}`,
                )
            }
          })
        } catch (error) {
          logger.error(
            { error, jobId: job.id },
            'Failed to process reputation job',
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
        concurrency: 5, // Process up to 5 jobs concurrently
      },
    )

    // Event listeners for monitoring
    this.worker.on('completed', (job) => {
      logger.info(
        { jobId: job.id, type: job.data.type },
        'Reputation job completed',
      )
    })

    this.worker.on('failed', (job, error) => {
      logger.error(
        { jobId: job?.id, type: job?.data.type, error: error.message },
        'Reputation job failed',
      )
    })
  }

  async close() {
    await this.worker.close()
  }
}

import { Worker, Job } from 'bullmq'
import { ReputationEvent, ReputationEventType, QueueName } from '@/types/queues'
import { config } from '@/config'
import { setRequestContext } from '@/lib/context'
import logger from '@/lib/logger'
import Sentry from '@/lib/sentry'
import { db } from '@/lib/db'
import { recordDeliverabilitySnapshot } from '@/services/infrastructure-alert.service'
import * as blacklistService from '@/services/blacklist.service'
import * as reputationScoreService from '@/services/reputation-score.service'
import * as reputationModel from '@/services/reputation-model.service'
import { BLACKLIST_PROVIDERS } from '@shared/types/src'
import * as reputationRepository from '@/repositories/reputation.repository'
import * as reputationService from '@/services/reputation.service'
import * as inboxRepository from '@/repositories/inbox.repository'
import * as smartleadIntegration from '@/integrations/smartlead.integration'
import * as smartleadSyncService from '@/services/smartlead-sync.service'
import * as serverService from '@/services/server.service'
import * as settingsService from '@/services/settings.service'
import * as rblMonitorService from '@/services/rbl-monitor.service'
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
      if (
        await smartleadSyncService.shouldSkipAutoSmartleadSync(
          inbox.organizationId,
          (inbox as { clientId?: string | null }).clientId ?? null,
        )
      ) {
        logger.info(
          { inboxId: inbox.id },
          'Skipping automatic warmup stats sync after manual refresh',
        )
        continue
      }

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

  // Score from what was actually observed, and nothing else.
  //
  // This used to call `getDefaultIpMetrics()` — `deliveryRate: 100,
  // bounceRate: 0, complaintRate: 0` — and feed those fabricated numbers to
  // the scorer. Since this is the only caller that *writes* a score, every IP
  // reputation in production was computed from metrics nobody had measured,
  // and an IP burned at Gmail scored the same as a healthy one as long as it
  // was on no list.
  //
  // `reputation-model.service` takes observations that may be absent and
  // reports coverage alongside the score, so "we have not measured this" comes
  // out as a low score with `insufficient` confidence rather than as a 100.
  // The bounce and delivery terms stay unmeasured here until the send
  // telemetry that feeds them is populated; that is the honest state, and the
  // model says so instead of inventing it.
  const tierOneListed = blacklistStatus.filter(
    (status) =>
      status.listed === true &&
      BLACKLIST_PROVIDERS.find((p) => p.code === status.provider)
        ?.importance === 'critical',
  ).length
  const tierTwoListed = blacklistStatus.filter(
    (status) =>
      status.listed === true &&
      BLACKLIST_PROVIDERS.find((p) => p.code === status.provider)
        ?.importance === 'high',
  ).length

  // Only count the zones that actually answered. A lookup that errored is not
  // evidence of cleanliness, so if none answered the term stays unmeasured.
  const anyZoneAnswered = blacklistStatus.some((s) => s.listed !== null)
  const observedAt = new Date()

  const modelled = reputationModel.scoreReputation(
    {
      tierOneListings: anyZoneAnswered
        ? reputationModel.measured(tierOneListed, observedAt)
        : reputationModel.unmeasured(),
      tierTwoListings: anyZoneAnswered
        ? reputationModel.measured(tierTwoListed, observedAt)
        : reputationModel.unmeasured(),
    },
    observedAt,
  )

  const score = modelled.score
  const metrics = {
    totalSent: 0,
    deliveryRate: 0,
    bounceRate: 0,
    complaintRate: 0,
    avgResponseTime: 0,
  }

  logger.info(
    {
      ipAddressId,
      score,
      coverage: modelled.coverage,
      confidence: modelled.confidence,
      caps: modelled.caps.map((c) => c.name),
    },
    'Scored IP reputation',
  )

  // Store result
  await reputationRepository.createIpReputation({
    ipAddressId,
    score,
    blacklistStatus,
    metrics,
    checkedAt: new Date(),
  })

  const isBlacklisted = blacklistStatus.some((status) => status.listed === true)
  // A lookup that errored says nothing. If none of them answered, the only
  // honest move is to leave the previous status alone — flipping to 'active'
  // would publish "this IP is clean" on the strength of a DNS timeout, and
  // 'active' is what the estate reads to decide an IP is safe to send from.
  const anyAnswered = blacklistStatus.some((status) => status.listed !== null)

  if (anyAnswered) {
    await reputationRepository.updateIpAddressStatus(
      ipAddressId,
      isBlacklisted ? 'blacklisted' : 'active',
      score,
    )
  } else {
    logger.warn(
      {
        ip: ip.address,
        errors: blacklistStatus.map((s) => `${s.provider}:${s.errorCode}`),
      },
      'Every blacklist lookup failed; leaving IP status unchanged',
    )
  }

  // Check if we need to create an alert
  const severity = blacklistService.getBlacklistSeverity(blacklistStatus)
  if (severity !== 'none') {
    const listedProviders = blacklistStatus
      .filter((b) => b.listed === true)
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
      blacklistCount: blacklistStatus.filter((b) => b.listed === true).length,
      unansweredCount: blacklistStatus.filter((b) => b.listed === null).length,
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

  const result = await reputationService.triggerDnsCheck(
    organizationId,
    domainId,
  )
  if (!result) {
    logger.warn({ domainId }, 'Domain not found')
    return
  }

  logger.info(
    { domain: result.name, authScore: result.authScore },
    'Domain DNS check completed',
  )
}

/**
 * Re-verify DNS for every domain and shout about anything broken.
 *
 * Authentication records were only ever checked on demand, at provisioning or
 * when someone clicked a button. That is how 90 domains published unusable
 * DKIM keys for five weeks: nothing looked again, and the check that did run
 * only tested for a `v=DKIM1` prefix rather than a key that parses.
 */
/**
 * Pull registrar expiry state for each organization that has a registrar set up.
 *
 * One organization failing must not stop the rest: a missing or rejected
 * credential is a per-account problem, and the whole point of this sweep is
 * that it keeps running unattended for months. A thrown error here would mean
 * the next renewal goes unwatched for exactly the reason the last one did.
 */
/**
 * Pull the Python monitor's zone results into listings, alerts and IP status.
 *
 * Per-organization so one account's missing credentials or odd data cannot stop
 * the sweep for everyone else.
 */
/**
 * Poll the DMARC report mailboxes and ingest what they hold.
 *
 * Per-organization, and a failure in one does not stop the next: the service
 * already isolates per-mailbox failures, and this isolates per-org ones, so a
 * single unreachable host cannot silence the whole estate's reporting.
 */
async function processDmarcReportIngest(organizationId?: string) {
  const { ingestReports } = await import('@/services/dmarc.service')
  const { createDmarcDeps } = await import('@/services/dmarc.deps')

  const organizationIds = organizationId
    ? [organizationId]
    : (
        await db
          .selectFrom('ingest_mailbox')
          .select('organizationId')
          .where('role', '=', 'dmarc_rua')
          .where('active', '=', true)
          .distinct()
          .execute()
      ).map((row) => row.organizationId)

  for (const orgId of organizationIds) {
    try {
      const summary = await ingestReports(createDmarcDeps(), orgId)
      logger.info(
        { organizationId: orgId, ...summary },
        'DMARC report ingest complete',
      )
    } catch (err) {
      logger.error({ err, organizationId: orgId }, 'DMARC report ingest failed')
    }
  }
}

async function processRblResultIngest(organizationId?: string) {
  const service = await import('@/services/rbl-ingest.service')
  const wiring = await import('@/services/rbl-ingest.deps')

  // Retire targets we no longer own first, so a decommissioned server cannot
  // raise a critical alert about an IP that belongs to someone else now.
  try {
    const retired = await wiring.deactivateStaleTargets()
    if (retired.length) {
      logger.info(
        { count: retired.length, targets: retired.map((t) => t.value) },
        'Retired stale monitored targets',
      )
    }
  } catch (err) {
    logger.error({ err }, 'Failed to retire stale monitored targets')
  }

  const organizationIds = organizationId
    ? [organizationId]
    : (
        await db
          .selectFrom('monitored_targets')
          // The Python service owns this table and uses snake_case, so the
          // generated types keep the database's own column names here.
          .select('organization_id')
          .where('organization_id', 'is not', null)
          .distinct()
          .execute()
      )
        .map((r) => r.organization_id)
        .filter((id): id is string => Boolean(id))

  for (const orgId of organizationIds) {
    try {
      const summary = await service.ingestRblResults(
        {
          store: wiring.defaultStore,
          alerts: { reconcile: wiring.reconcileListingAlerts },
          clock: { now: () => new Date() },
          log: logger,
        },
        orgId,
      )

      if (summary.criticalTargets.length) {
        logger.warn(
          { organizationId: orgId, targets: summary.criticalTargets },
          'Tier-1 blocklist listings are open',
        )
      }
    } catch (err) {
      logger.error(
        { err, organizationId: orgId },
        'RBL ingest failed for organization',
      )
    }
  }
}

async function processDomainRegistrationSync(organizationId?: string) {
  const service = await import('@/services/domain-registration.service')
  const wiring = await import('@/services/domain-registration.deps')

  const organizationIds = organizationId
    ? [organizationId]
    : (
        await db
          .selectFrom('infrastructure_provider')
          .select('organizationId')
          .where('provider', '=', 'porkbun')
          .where('isActive', '=', true)
          .distinct()
          .execute()
      ).map((row) => row.organizationId)

  if (!organizationIds.length) {
    logger.info('No organizations with a registrar configured; skipping sync')
    return
  }

  for (const orgId of organizationIds) {
    try {
      const deps = await wiring.createDomainRegistrationDeps(orgId)
      const result = await service.syncRegistrations(deps, orgId)

      logger.info(
        {
          organizationId: orgId,
          fetched: result.fetched,
          expired: result.byRisk.expired,
          critical: result.byRisk.critical,
          alertsRaised: result.alertsRaised,
        },
        'Domain registration sync complete',
      )
    } catch (error) {
      logger.error(
        { organizationId: orgId, err: error },
        'Domain registration sync failed for organization',
      )
    }
  }
}

async function processAllDomainDnsChecks(organizationId?: string) {
  const domains = await db
    .selectFrom('domain')
    .$if(!!organizationId, (qb) =>
      qb.where('organizationId', '=', organizationId!),
    )
    .select(['id', 'name', 'organizationId'])
    .execute()

  logger.info({ count: domains.length }, 'Starting domain DNS sweep')

  const broken: { domain: string; issues: string[] }[] = []

  for (const domain of domains) {
    try {
      const result = await reputationService.triggerDnsCheck(
        domain.organizationId,
        domain.id,
      )
      if (!result) continue

      const auth = result.authStatus
      const issues = (['spf', 'dkim', 'dmarc'] as const)
        .filter((k) => !auth?.[k]?.valid)
        .map(
          (k) =>
            `${k.toUpperCase()}: ${auth?.[k]?.issues?.join('; ') || 'not verified'}`,
        )

      if (issues.length > 0) broken.push({ domain: domain.name, issues })
    } catch (error) {
      logger.error({ error, domain: domain.name }, 'Domain DNS check failed')
    }
  }

  if (broken.length > 0) {
    logger.error(
      {
        brokenCount: broken.length,
        total: domains.length,
        broken: broken.slice(0, 20),
      },
      'Domains are publishing broken authentication records - mail from these domains will fail verification at the receiver',
    )
  } else {
    logger.info(
      { total: domains.length },
      'All domains pass DNS authentication',
    )
  }

  return { checked: domains.length, broken: broken.length }
}

/** Write one day's deliverability rollup per organization. */
async function processDeliverabilitySnapshot(organizationId?: string) {
  const orgs = organizationId
    ? [{ id: organizationId }]
    : await db.selectFrom('organization').select(['id']).execute()

  const { runSendTelemetry } = await import('@/services/send-telemetry.service')
  const { createSendTelemetryDeps } = await import(
    '@/services/send-telemetry.deps'
  )

  for (const org of orgs) {
    // Project outbound mail into `email_send_log` and roll it up by provider
    // *before* the snapshot reads it.
    //
    // `provider_deliverability` has been modelled since the beginning with
    // zero rows: `upsertProviderDeliverability` existed, with the correct
    // conflict target, and had no caller anywhere in the codebase. This is
    // that caller. Ordering matters — the snapshot below reports on what this
    // writes, so running it after would report yesterday's state.
    // Classify new recipient domains first.
    //
    // Splitting classification into its own pass — which the pooler required,
    // since thousands of DNS lookups and bulk inserts cannot share a pass —
    // left the scheduled job calling only the projection. The CLI ran both;
    // this did not. Every newly-seen recipient would have projected as
    // `unknown` forever, and `reclassifyUnknownSends` would have found nothing
    // to correct because the cache never grew.
    //
    // Bounded per run: this is a nightly job, not a backfill, and a day's new
    // domains are a few thousand at most. Anything beyond the limit is picked
    // up tomorrow rather than holding a scheduled job open for hours.
    try {
      const { classifyRecipientDomainsPass } = await import(
        '@/services/send-telemetry.deps'
      )
      const classified = await classifyRecipientDomainsPass(org.id, {
        limit: 5000,
      })
      logger.info(
        { organizationId: org.id, ...classified },
        'Recipient domains classified',
      )
    } catch (error) {
      logger.error(
        { error, organizationId: org.id },
        'Recipient domain classification failed',
      )
    }

    try {
      const telemetry = await runSendTelemetry(
        createSendTelemetryDeps(),
        org.id,
        { lookbackDays: 7 },
      )
      logger.info(
        { organizationId: org.id, ...telemetry },
        'Send telemetry projected',
      )
    } catch (error) {
      logger.error(
        { error, organizationId: org.id },
        'Send telemetry projection failed',
      )
    }

    try {
      const { metrics } = await recordDeliverabilitySnapshot(org.id)
      logger.info(
        { organizationId: org.id, metrics },
        'Recorded deliverability snapshot',
      )
    } catch (error) {
      logger.error(
        { error, organizationId: org.id },
        'Deliverability snapshot failed',
      )
    }
  }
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

              case ReputationEventType.RECORD_DELIVERABILITY_SNAPSHOT:
                await processDeliverabilitySnapshot(job.data.organizationId)
                break

              case ReputationEventType.CHECK_ALL_DOMAIN_DNS:
                await processAllDomainDnsChecks(job.data.organizationId)
                break

              case ReputationEventType.SYNC_DOMAIN_REGISTRATIONS:
                await processDomainRegistrationSync(job.data.organizationId)
                break

              case ReputationEventType.INGEST_RBL_RESULTS:
                await processRblResultIngest(job.data.organizationId)
                break

              case ReputationEventType.INGEST_DMARC_REPORTS:
                await processDmarcReportIngest(job.data.organizationId)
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

              case ReputationEventType.SYNC_SMARTLEAD_MAILBOXES:
                await smartleadSyncService.syncSmartleadMailboxData({
                  organizationId: job.data.organizationId,
                  clientId: job.data.clientId,
                  source: job.data.source,
                  runId: job.data.runId,
                })
                break

              case ReputationEventType.SYNC_ALL_SMARTLEAD_MAILBOXES:
                await smartleadSyncService.syncAllSmartleadMailboxData({
                  organizationId: job.data.organizationId,
                  source: job.data.source,
                  runId: job.data.runId,
                })
                break

              case ReputationEventType.REGISTER_SMARTLEAD_INBOXES:
                await serverService.processQueuedSmartleadRegistration(job.data)
                break

              case ReputationEventType.CALCULATE_REPUTATION_SCORES:
                await processScoreCalculation(job.data.organizationId)
                break

              case ReputationEventType.DAILY_RBL_REPUTATION_DIGEST:
                await rblMonitorService.runDailyReputationDigest(
                  job.data.organizationId,
                )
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

import { randomUUID } from 'node:crypto'
import { db } from '@/lib/db'
import logger from '@/lib/logger'
import { getRedis } from '@/lib/redis'
import { config } from '@/config'
import * as inboxRepository from '@/repositories/inbox.repository'
import * as reputationRepository from '@/repositories/reputation.repository'
import * as settingsService from '@/services/settings.service'
import * as smartleadIntegration from '@/integrations/smartlead.integration'

const AUTO_SYNC_SKIP_MS = 15 * 60 * 1000
const SMARTLEAD_CALL_SPACING_MS = 250

type SmartleadSyncSource = 'auto' | 'manual'
type SmartleadSyncStatus =
  | 'queued'
  | 'syncing'
  | 'synced'
  | 'failed'
  | 'not_found'
  | 'skipped'

type InboxSyncTarget = {
  id: string
  organizationId: string
  clientId: string | null
  email: string
  warmupConfig: unknown | null
  sendingLimits: unknown
  stats: unknown
}

type SmartleadStats = {
  smartlead?: Record<string, unknown>
  [key: string]: unknown
}

export type SmartleadMailboxReconciliationSummary = {
  checkedAt: string
  scopeClientId: string | null
  localTotal: number
  smartleadLiveTotal: number
  matched: number
  missingFromSmartlead: number
  externalOnly: number
  duplicateSmartleadAccounts: number
  missingFromSmartleadSample: string[]
  externalOnlySample: string[]
  source: 'smartlead_api'
}

export type SmartleadMailboxSyncRequest = {
  organizationId: string
  clientId?: string | null
  source: SmartleadSyncSource
  runId?: string
}

function syncSkipKey(organizationId: string, clientId?: string | null) {
  return `smartlead:mailbox-sync:skip-auto:${organizationId}:${clientId ?? 'workspace'}`
}

function parseObject(value: unknown): Record<string, unknown> {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return parsed && typeof parsed === 'object'
        ? (parsed as Record<string, unknown>)
        : {}
    } catch {
      return {}
    }
  }
  return typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function parsePercent(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value !== 'string') return null
  const parsed = Number(value.replace('%', '').trim())
  return Number.isFinite(parsed) ? parsed : null
}

function getTodayDate() {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return today
}

function getAccountEmail(account: smartleadIntegration.SmartleadEmailAccount) {
  return account.from_email?.trim().toLowerCase()
}

function summarizeSmartleadMailboxPresence(
  targets: InboxSyncTarget[],
  accounts: smartleadIntegration.SmartleadEmailAccount[],
  checkedAt: string,
  scopeClientId: string | null,
) {
  const accountByEmail = new Map<
    string,
    smartleadIntegration.SmartleadEmailAccount
  >()
  let duplicateSmartleadAccounts = 0

  for (const account of accounts) {
    const email = getAccountEmail(account)
    if (!email) continue
    if (accountByEmail.has(email)) {
      duplicateSmartleadAccounts += 1
      continue
    }
    accountByEmail.set(email, account)
  }

  const localEmails = new Set(
    targets.map((target) => target.email.toLowerCase()),
  )
  const missingInboxes = targets.filter(
    (target) => !accountByEmail.has(target.email.toLowerCase()),
  )
  const externalOnlyAccounts = Array.from(accountByEmail.entries()).filter(
    ([email]) => !localEmails.has(email),
  )
  const summary: SmartleadMailboxReconciliationSummary = {
    checkedAt,
    scopeClientId,
    localTotal: targets.length,
    smartleadLiveTotal: accountByEmail.size,
    matched: targets.length - missingInboxes.length,
    missingFromSmartlead: missingInboxes.length,
    externalOnly: externalOnlyAccounts.length,
    duplicateSmartleadAccounts,
    missingFromSmartleadSample: missingInboxes
      .slice(0, 25)
      .map((target) => target.email),
    externalOnlySample: externalOnlyAccounts
      .slice(0, 25)
      .map(([email]) => email),
    source: 'smartlead_api',
  }

  return {
    accountByEmail,
    missingInboxes,
    externalOnlyAccounts,
    summary,
  }
}

async function delay(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

async function getClientIdsWithOwnSmartleadKey(organizationId: string) {
  const clients = await db
    .selectFrom('client')
    .select('id')
    .where('organizationId', '=', organizationId)
    .where('smartleadApiKey', 'is not', null)
    .where('smartleadIsActive', '=', true)
    .execute()

  return clients.map((client) => client.id)
}

async function getTargetInboxes(
  organizationId: string,
  clientId?: string | null,
): Promise<InboxSyncTarget[]> {
  let query = db
    .selectFrom('inbox')
    .select([
      'id',
      'organizationId',
      'clientId',
      'email',
      'warmupConfig',
      'sendingLimits',
      'stats',
    ])
    .where('organizationId', '=', organizationId)

  if (clientId) {
    query = query.where('clientId', '=', clientId)
  } else {
    const clientIdsWithOwnKey =
      await getClientIdsWithOwnSmartleadKey(organizationId)
    if (clientIdsWithOwnKey.length > 0) {
      query = query.where((eb) =>
        eb.or([
          eb('clientId', 'is', null),
          eb('clientId', 'not in', clientIdsWithOwnKey),
        ]),
      )
    }
  }

  return (await query.orderBy('email', 'asc').execute()) as InboxSyncTarget[]
}

function buildSyncState(
  source: SmartleadSyncSource,
  runId: string,
  status: SmartleadSyncStatus,
  overrides: Record<string, unknown> = {},
) {
  const now = new Date().toISOString()
  return {
    source,
    runId,
    status,
    updatedAt: now,
    ...overrides,
  }
}

async function updateSmartleadStats(
  inbox: InboxSyncTarget,
  smartlead: Record<string, unknown>,
) {
  const currentStats = parseObject(inbox.stats) as SmartleadStats
  await inboxRepository.update(inbox.organizationId, inbox.id, {
    stats: {
      ...currentStats,
      smartlead: {
        ...parseObject(currentStats.smartlead),
        ...smartlead,
      },
    },
  })
}

async function setSyncState(
  inbox: InboxSyncTarget,
  source: SmartleadSyncSource,
  runId: string,
  status: SmartleadSyncStatus,
  overrides: Record<string, unknown> = {},
) {
  await updateSmartleadStats(inbox, {
    sync: buildSyncState(source, runId, status, overrides),
  })
}

async function markInboxMissingFromSmartlead(
  inbox: InboxSyncTarget,
  source: SmartleadSyncSource,
  runId: string,
  completedAt: string,
  reconciliation: SmartleadMailboxReconciliationSummary,
) {
  const message = 'No matching Smartlead email account'
  const currentStats = parseObject(inbox.stats) as SmartleadStats
  const currentWarmupConfig = parseObject(inbox.warmupConfig)

  await inboxRepository.update(inbox.organizationId, inbox.id, {
    warmupConfig: {
      ...currentWarmupConfig,
      provider: 'smartlead',
      enabled: false,
      smartleadAccountId: null,
      smartleadMissing: true,
    },
    stats: {
      ...currentStats,
      smartlead: {
        ...parseObject(currentStats.smartlead),
        accountId: null,
        email: inbox.email,
        username: null,
        clientId: null,
        accountType: null,
        campaignCount: null,
        messagePerDay: null,
        dailySentCount: null,
        smtpSuccess: null,
        imapSuccess: null,
        smtpFailureError: null,
        imapFailureError: null,
        warmupStatus: null,
        warmupReputation: null,
        warmupTotalSent: null,
        warmupSpamCount: null,
        warmupReplyRate: null,
        warmupBlockedReason: null,
        liveAccountMissing: true,
        lastPresenceCheckedAt: completedAt,
        reconciliation,
        sync: buildSyncState(source, runId, 'not_found', {
          completedAt,
          error: message,
          lastPresenceCheckedAt: completedAt,
        }),
      },
    },
  })

  await inboxRepository.upsertIssue({
    organizationId: inbox.organizationId,
    inboxId: inbox.id,
    type: 'smartlead_not_found',
    severity: 'warning',
    message:
      'Mailbox exists in SMTP INFRA but is not present in Smartlead. It will not warm up or send through Smartlead until it is re-added or archived locally.',
    details: {
      source: 'smartlead',
      runId,
      email: inbox.email,
      checkedAt: completedAt,
      reconciliation,
    },
  })
}

async function markInboxPresentInSmartlead(
  inbox: InboxSyncTarget,
  account: smartleadIntegration.SmartleadEmailAccount,
  source: SmartleadSyncSource,
  runId: string,
  checkedAt: string,
  reconciliation: SmartleadMailboxReconciliationSummary,
) {
  const warmupStatus = account.warmup_details?.status ?? null
  const smartleadWarmupEnabled = warmupStatus
    ? warmupStatus === 'ACTIVE'
    : (account.warmup_enabled ?? false)
  const messagePerDay = Number(account.message_per_day ?? 0)
  const dailySent = Number(account.daily_sent_count ?? 0)
  const currentStats = parseObject(inbox.stats) as SmartleadStats
  const currentWarmupConfig = parseObject(inbox.warmupConfig)

  await inboxRepository.update(inbox.organizationId, inbox.id, {
    warmupConfig: {
      ...currentWarmupConfig,
      provider: 'smartlead',
      enabled: smartleadWarmupEnabled,
      smartleadAccountId: account.id,
      smartleadMissing: false,
    },
    stats: {
      ...currentStats,
      smartlead: {
        ...parseObject(currentStats.smartlead),
        accountId: account.id,
        email: account.from_email,
        username: account.username,
        clientId: account.client_id ?? null,
        accountType: account.type,
        campaignCount: Number(account.campaign_count ?? 0),
        messagePerDay: messagePerDay || null,
        dailySentCount: dailySent,
        smtpSuccess: account.is_smtp_success ?? null,
        imapSuccess: account.is_imap_success ?? null,
        smtpFailureError: account.smtp_failure_error ?? null,
        imapFailureError: account.imap_failure_error ?? null,
        warmupStatus,
        warmupReputation: parsePercent(
          account.warmup_details?.warmup_reputation,
        ),
        warmupBlockedReason: account.warmup_details?.blocked_reason ?? null,
        liveAccountMissing: false,
        lastPresenceCheckedAt: checkedAt,
        reconciliation,
        sync: buildSyncState(source, runId, 'synced', {
          completedAt: checkedAt,
          lastPresenceCheckedAt: checkedAt,
          presenceOnly: true,
        }),
      },
    },
  })

  await inboxRepository.resolveIssuesByType(inbox.organizationId, inbox.id, [
    'smartlead_not_found',
  ])
  await syncConnectionIssues(inbox, account)
}

export async function prepareSmartleadMailboxSync(
  organizationId: string,
  clientId?: string | null,
  source: SmartleadSyncSource = 'manual',
  options: { runId?: string; excludeInboxIds?: string[] } = {},
) {
  const runId = options.runId ?? randomUUID()
  const excluded = new Set(options.excludeInboxIds ?? [])
  const targets = (await getTargetInboxes(organizationId, clientId)).filter(
    (inbox) => !excluded.has(inbox.id),
  )

  if (targets.length === 0) {
    return {
      runId,
      queuedCount: 0,
      skipAutoUntil: null,
    }
  }

  const apiKey = await settingsService.getSmartleadApiKeyForClient(
    organizationId,
    clientId ?? null,
  )
  if (!apiKey) {
    throw new Error('Smartlead integration is not configured for this scope')
  }

  const requestedAt = new Date().toISOString()
  await Promise.all(
    targets.map((inbox) =>
      setSyncState(inbox, source, runId, 'queued', { requestedAt }),
    ),
  )

  let skipAutoUntil: string | null = null
  if (source === 'manual') {
    const skipUntil = Date.now() + AUTO_SYNC_SKIP_MS
    await getRedis().set(
      syncSkipKey(organizationId, clientId ?? null),
      String(skipUntil),
      'PX',
      AUTO_SYNC_SKIP_MS,
    )
    skipAutoUntil = new Date(skipUntil).toISOString()
  }

  return {
    runId,
    queuedCount: targets.length,
    skipAutoUntil,
  }
}

export async function shouldSkipAutoSmartleadSync(
  organizationId: string,
  clientId?: string | null,
) {
  return Boolean(await getRedis().get(syncSkipKey(organizationId, clientId)))
}

async function syncConnectionIssues(
  inbox: InboxSyncTarget,
  account: smartleadIntegration.SmartleadEmailAccount,
) {
  const failures: string[] = []

  if (account.is_smtp_success === false) {
    failures.push(account.smtp_failure_error || 'SMTP connection failed')
  }
  if (account.is_imap_success === false) {
    failures.push(account.imap_failure_error || 'IMAP connection failed')
  }

  if (failures.length > 0) {
    await inboxRepository.upsertIssue({
      organizationId: inbox.organizationId,
      inboxId: inbox.id,
      type: 'connection_failed',
      severity: 'error',
      message: failures.join('; '),
      details: {
        source: 'smartlead',
        smartleadAccountId: account.id,
        smtpSuccess: account.is_smtp_success,
        imapSuccess: account.is_imap_success,
      },
    })
  } else if (
    account.is_smtp_success === true &&
    account.is_imap_success === true
  ) {
    await inboxRepository.resolveIssuesByType(inbox.organizationId, inbox.id, [
      'connection_failed',
    ])
  }

  const blockedReason = account.warmup_details?.blocked_reason
  if (blockedReason) {
    await inboxRepository.upsertIssue({
      organizationId: inbox.organizationId,
      inboxId: inbox.id,
      type: 'warmup_blocked',
      severity: 'warning',
      message: `Smartlead warmup blocked: ${blockedReason}`,
      details: {
        source: 'smartlead',
        smartleadAccountId: account.id,
        blockedReason,
      },
    })
  } else {
    await inboxRepository.resolveIssuesByType(inbox.organizationId, inbox.id, [
      'warmup_blocked',
    ])
  }
}

async function syncInboxFromAccount(
  inbox: InboxSyncTarget,
  account: smartleadIntegration.SmartleadEmailAccount,
  apiKey: string,
  source: SmartleadSyncSource,
  runId: string,
  reconciliation: SmartleadMailboxReconciliationSummary,
) {
  const startedAt = new Date().toISOString()
  await setSyncState(inbox, source, runId, 'syncing', { startedAt })

  const warmupSummary = await smartleadIntegration.getWarmupStatsSummary(
    apiKey,
    account.id,
  )

  for (const stat of warmupSummary.daily_stats) {
    const date = new Date(stat.date)
    if (isNaN(date.getTime())) continue

    await reputationRepository.upsertWarmupStats({
      inboxId: inbox.id,
      date,
      sent: stat.total_sent,
      inbox: stat.inbox_count,
      spam: stat.spam_count,
      replies: stat.reply_count,
      inboxRate: stat.inbox_rate,
    })
  }

  const warmupStatus = account.warmup_details?.status ?? null
  const smartleadWarmupEnabled = warmupStatus
    ? warmupStatus === 'ACTIVE'
    : (account.warmup_enabled ?? false)
  const accountReputation = parsePercent(
    account.warmup_details?.warmup_reputation,
  )
  const warmupReputation =
    warmupSummary.reputation_score ?? accountReputation ?? null
  const messagePerDay = Number(account.message_per_day ?? 0)
  const dailySent = Number(account.daily_sent_count ?? 0)
  const existingWarmupConfig = parseObject(inbox.warmupConfig)
  const existingSendingLimits = parseObject(inbox.sendingLimits)
  const completedAt = new Date().toISOString()

  await inboxRepository.update(inbox.organizationId, inbox.id, {
    warmupConfig: {
      ...existingWarmupConfig,
      provider: 'smartlead',
      enabled: smartleadWarmupEnabled,
      smartleadAccountId: account.id,
    },
    sendingLimits: {
      ...existingSendingLimits,
      ...(messagePerDay > 0 ? { dailyLimit: messagePerDay } : {}),
    },
    stats: {
      ...parseObject(inbox.stats),
      smartlead: {
        accountId: account.id,
        email: account.from_email,
        username: account.username,
        clientId: account.client_id ?? null,
        accountType: account.type,
        campaignCount: Number(account.campaign_count ?? 0),
        messagePerDay: messagePerDay || null,
        dailySentCount: dailySent,
        smtpSuccess: account.is_smtp_success ?? null,
        imapSuccess: account.is_imap_success ?? null,
        smtpFailureError: account.smtp_failure_error ?? null,
        imapFailureError: account.imap_failure_error ?? null,
        warmupStatus,
        warmupReputation,
        warmupTotalSent:
          account.warmup_details?.total_sent_count ?? warmupSummary.total_sent,
        warmupSpamCount:
          account.warmup_details?.total_spam_count ?? warmupSummary.spam_count,
        warmupReplyRate: account.warmup_details?.reply_rate ?? null,
        warmupBlockedReason: account.warmup_details?.blocked_reason ?? null,
        liveAccountMissing: false,
        lastPresenceCheckedAt: completedAt,
        reconciliation,
        lastSyncedAt: completedAt,
        sync: buildSyncState(source, runId, 'synced', {
          startedAt,
          completedAt,
          lastSyncedAt: completedAt,
        }),
      },
    },
  })

  await inboxRepository.upsertDailyStatsSnapshot(inbox.id, getTodayDate(), {
    sentCount: dailySent,
  })

  await syncConnectionIssues(inbox, account)
  await inboxRepository.resolveIssuesByType(inbox.organizationId, inbox.id, [
    'smartlead_not_found',
  ])
}

export async function syncSmartleadMailboxData(
  request: SmartleadMailboxSyncRequest,
) {
  const runId = request.runId ?? randomUUID()
  const source = request.source
  const clientId = request.clientId ?? null

  if (
    source === 'auto' &&
    (await shouldSkipAutoSmartleadSync(request.organizationId, clientId))
  ) {
    logger.info(
      { organizationId: request.organizationId, clientId, runId },
      'Skipping automatic Smartlead mailbox sync after manual refresh',
    )
    return { runId, status: 'skipped', synced: 0, failed: 0, missing: 0 }
  }

  const [apiKey, targets] = await Promise.all([
    settingsService.getSmartleadApiKeyForClient(
      request.organizationId,
      clientId,
    ),
    getTargetInboxes(request.organizationId, clientId),
  ])

  if (!apiKey) {
    throw new Error('Smartlead integration is not configured for this scope')
  }

  if (targets.length === 0) {
    return { runId, status: 'empty', synced: 0, failed: 0, missing: 0 }
  }

  const accounts = await smartleadIntegration.listAllEmailAccounts(apiKey)
  const { accountByEmail, summary: reconciliation } =
    summarizeSmartleadMailboxPresence(
      targets,
      accounts,
      new Date().toISOString(),
      clientId,
    )

  let synced = 0
  let failed = 0
  let missing = 0

  for (const inbox of targets) {
    const account = accountByEmail.get(inbox.email.toLowerCase())

    if (!account) {
      missing += 1
      await markInboxMissingFromSmartlead(
        inbox,
        source,
        runId,
        new Date().toISOString(),
        reconciliation,
      )
      await delay(SMARTLEAD_CALL_SPACING_MS)
      continue
    }

    try {
      await syncInboxFromAccount(
        inbox,
        account,
        apiKey,
        source,
        runId,
        reconciliation,
      )
      synced += 1
    } catch (error) {
      failed += 1
      const message =
        error instanceof Error ? error.message : 'Smartlead sync failed'
      await setSyncState(inbox, source, runId, 'failed', {
        completedAt: new Date().toISOString(),
        error: message,
      })
      logger.error(
        { error, inboxId: inbox.id, smartleadAccountId: account.id },
        'Failed to sync Smartlead mailbox data',
      )
    }

    await delay(SMARTLEAD_CALL_SPACING_MS)
  }

  return { runId, status: 'completed', synced, failed, missing, reconciliation }
}

export async function syncSmartleadMailboxPresence(
  request: SmartleadMailboxSyncRequest,
) {
  const runId = request.runId ?? randomUUID()
  const source = request.source
  const clientId = request.clientId ?? null
  const [apiKey, targets] = await Promise.all([
    settingsService.getSmartleadApiKeyForClient(
      request.organizationId,
      clientId,
    ),
    getTargetInboxes(request.organizationId, clientId),
  ])

  if (!apiKey) {
    throw new Error('Smartlead integration is not configured for this scope')
  }

  const checkedAt = new Date().toISOString()
  const accounts = await smartleadIntegration.listAllEmailAccounts(apiKey)
  const { accountByEmail, summary: reconciliation } =
    summarizeSmartleadMailboxPresence(targets, accounts, checkedAt, clientId)

  let synced = 0
  let failed = 0
  let missing = 0
  const missingInboxIds: string[] = []

  for (const inbox of targets) {
    const account = accountByEmail.get(inbox.email.toLowerCase())

    try {
      if (!account) {
        missing += 1
        missingInboxIds.push(inbox.id)
        await markInboxMissingFromSmartlead(
          inbox,
          source,
          runId,
          checkedAt,
          reconciliation,
        )
        continue
      }

      await markInboxPresentInSmartlead(
        inbox,
        account,
        source,
        runId,
        checkedAt,
        reconciliation,
      )
      synced += 1
    } catch (error) {
      failed += 1
      const message =
        error instanceof Error
          ? error.message
          : 'Smartlead presence sync failed'
      await setSyncState(inbox, source, runId, 'failed', {
        completedAt: checkedAt,
        error: message,
      })
      logger.error(
        { error, inboxId: inbox.id, smartleadAccountId: account?.id },
        'Failed to sync Smartlead mailbox presence',
      )
    }
  }

  return {
    runId,
    status: 'completed',
    synced,
    failed,
    missing,
    missingInboxIds,
    reconciliation,
  }
}

export async function getSmartleadSyncGroups(organizationId?: string) {
  const groups: Array<{ organizationId: string; clientId: string | null }> = []

  const integrations = await db
    .selectFrom('integration')
    .select('organizationId')
    .where('provider', '=', 'smartlead')
    .where('isActive', '=', true)
    .$if(Boolean(organizationId), (qb) =>
      qb.where('organizationId', '=', organizationId!),
    )
    .execute()

  groups.push(
    ...integrations.map((integration) => ({
      organizationId: integration.organizationId,
      clientId: null,
    })),
  )

  const clients = await db
    .selectFrom('client')
    .select(['organizationId', 'id'])
    .where('smartleadApiKey', 'is not', null)
    .where('smartleadIsActive', '=', true)
    .$if(Boolean(organizationId), (qb) =>
      qb.where('organizationId', '=', organizationId!),
    )
    .execute()

  groups.push(
    ...clients.map((client) => ({
      organizationId: client.organizationId,
      clientId: client.id,
    })),
  )

  if (config.smartlead.apiKey) {
    const organizationsWithInboxes = await db
      .selectFrom('inbox')
      .select('organizationId')
      .distinct()
      .$if(Boolean(organizationId), (qb) =>
        qb.where('organizationId', '=', organizationId!),
      )
      .execute()

    groups.push(
      ...organizationsWithInboxes.map((organization) => ({
        organizationId: organization.organizationId,
        clientId: null,
      })),
    )
  }

  const uniqueGroups = new Map<string, (typeof groups)[number]>()
  for (const group of groups) {
    uniqueGroups.set(
      `${group.organizationId}:${group.clientId ?? 'workspace'}`,
      group,
    )
  }

  return Array.from(uniqueGroups.values())
}

export async function syncAllSmartleadMailboxData(options: {
  organizationId?: string
  source: SmartleadSyncSource
  runId?: string
}) {
  const groups = await getSmartleadSyncGroups(options.organizationId)
  const results = []

  for (const group of groups) {
    results.push(
      await syncSmartleadMailboxData({
        organizationId: group.organizationId,
        clientId: group.clientId,
        source: options.source,
        runId: options.runId ?? randomUUID(),
      }).catch((error) => {
        logger.error(
          {
            error,
            organizationId: group.organizationId,
            clientId: group.clientId,
          },
          'Smartlead mailbox sync group failed',
        )
        return {
          runId: options.runId ?? '',
          status: 'failed',
          synced: 0,
          failed: 1,
          missing: 0,
        }
      }),
    )
  }

  return {
    groupCount: groups.length,
    results,
  }
}

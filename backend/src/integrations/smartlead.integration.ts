/**
 * Smartlead.ai integration for managed warmup
 *
 * API base: https://server.smartlead.ai/api/v1
 * Auth: ?api_key=<key> query param on every request
 *
 * Docs: https://api.smartlead.ai
 */

import logger from '@/lib/logger'
import { defaultHttpClient, type HttpClient } from '@/lib/http'

const SMARTLEAD_BASE = 'https://server.smartlead.ai/api/v1'
const SMARTLEAD_REQUESTS_PER_MINUTE = 60
const SMARTLEAD_MIN_REQUEST_INTERVAL_MS = Math.ceil(
  60_000 / SMARTLEAD_REQUESTS_PER_MINUTE,
)
const SMARTLEAD_MAX_RETRIES = 3
const smartleadRequestQueueByApiKey = new Map<string, Promise<void>>()
const smartleadNextRequestAtByApiKey = new Map<string, number>()

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitForSmartleadRateLimitSlot(apiKey: string) {
  const previous = smartleadRequestQueueByApiKey.get(apiKey)
  let release!: () => void
  const current = new Promise<void>((resolve) => {
    release = resolve
  })

  smartleadRequestQueueByApiKey.set(
    apiKey,
    (previous ?? Promise.resolve()).then(() => current),
  )

  await (previous ?? Promise.resolve()).catch(() => undefined)

  const now = Date.now()
  const nextRequestAt = smartleadNextRequestAtByApiKey.get(apiKey) ?? now
  const waitMs = Math.max(0, nextRequestAt - now)

  if (waitMs > 0) {
    await sleep(waitMs)
  }

  smartleadNextRequestAtByApiKey.set(
    apiKey,
    Date.now() + SMARTLEAD_MIN_REQUEST_INTERVAL_MS,
  )

  return () => {
    release()
  }
}

// ============================================
// Types
// ============================================

export interface SmartleadEmailAccount {
  id: number
  created_at?: string
  updated_at?: string
  from_name?: string
  from_email: string
  username?: string
  smtp_host?: string
  smtp_port?: number
  smtp_port_type?: string
  is_smtp_success?: boolean
  smtp_failure_error?: string | null
  imap_host?: string
  imap_port?: number
  imap_port_type?: string
  imap_username?: string
  is_imap_success?: boolean
  imap_failure_error?: string | null
  type?: string
  client_id?: number | null
  campaign_count?: number
  message_per_day?: number
  daily_sent_count?: number
  warmup_enabled?: boolean
  total_warmup_per_day?: number
  daily_ramp_up?: number
  reply_rate_percentage?: number
  warmup_details?: {
    status?: string
    total_sent_count?: number
    total_spam_count?: number
    warmup_reputation?: string | number | null
    warmup_key_id?: number
    warmup_created_at?: string
    reply_rate?: number
    blocked_reason?: string | null
  } | null
}

export interface SmartleadWarmupStats {
  total_sent: number
  inbox_count: number
  spam_count: number
  reply_count: number
  inbox_rate: number
  date: string
}

export interface SmartleadWarmupStatsSummary {
  total_sent: number
  spam_count: number
  reputation_score: number | null
  daily_stats: SmartleadWarmupStats[]
}

// ============================================
// Campaign Types
// ============================================

export interface SmartleadCampaign {
  id: number
  name: string
  status: 'ACTIVE' | 'PAUSED' | 'STOPPED' | 'COMPLETED' | 'DRAFTED'
  created_at: string
}

export interface SmartleadSequenceStep {
  subject: string
  email_body: string
  /** Delay from previous step in days */
  seq_delay_details?: { delay_in_days: number }
}

export interface SmartleadLead {
  email: string
  first_name?: string
  last_name?: string
  company_name?: string
  [key: string]: string | undefined
}

export interface SmartleadCampaignStats {
  total_leads: number
  emails_sent: number
  emails_opened: number
  emails_clicked: number
  replies: number
  bounced: number
  unsubscribed: number
}

interface SmtpDetails {
  host: string
  port: number
  secure: boolean
  username: string
  password: string
}

interface ImapDetails {
  host: string
  port: number
  secure: boolean
  username: string
  password: string
}

interface SmartleadSaveEmailAccountResponse {
  ok?: boolean
  emailAccountId?: number
  email_account_id?: number
  id?: number
  data?: {
    id?: number
  }
  email_account?: {
    id?: number
  }
}

type SmartleadEmailAccountsResponse =
  | SmartleadEmailAccount[]
  | {
      data?: SmartleadEmailAccount[]
      email_accounts?: SmartleadEmailAccount[]
      accounts?: SmartleadEmailAccount[]
    }

// ============================================
// Helpers
// ============================================

/**
 * Verify that an API key is valid by hitting a lightweight endpoint.
 * Returns true if the key is accepted, throws with a descriptive message otherwise.
 */
export async function verifyApiKey(
  apiKey: string,
  http: HttpClient = defaultHttpClient,
): Promise<{ valid: boolean; message: string }> {
  try {
    // Use the email-accounts endpoint (limit=1) as a lightweight auth check —
    // this is a known-good endpoint that returns 401 for invalid keys.
    await apiRequest<unknown>(
      apiKey,
      '/email-accounts?limit=1&offset=0',
      {
        method: 'GET',
      },
      http,
    )
    return { valid: true, message: 'Smartlead API key is valid' }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (
      msg.includes('401') ||
      msg.includes('403') ||
      msg.includes('Unauthorized') ||
      msg.includes('Forbidden')
    ) {
      return { valid: false, message: 'Invalid Smartlead API key' }
    }
    return { valid: false, message: `Smartlead verification failed: ${msg}` }
  }
}

async function apiRequest<T>(
  apiKey: string,
  path: string,
  options: RequestInit = {},
  http: HttpClient = defaultHttpClient,
): Promise<T> {
  const url = `${SMARTLEAD_BASE}${path}${path.includes('?') ? '&' : '?'}api_key=${apiKey}`

  // The pacer exists to keep us under Smartlead's 60/min, and it does that by
  // serialising every call for this key a second apart. Against an injected
  // transport there is no remote to be polite to, and the queue is pure cost:
  // a campaign launch makes about a dozen calls, so a suite that exercises one
  // would spend a dozen seconds asleep and time out. Pace the real remote only.
  const paced = http === defaultHttpClient

  for (let attempt = 0; attempt <= SMARTLEAD_MAX_RETRIES; attempt += 1) {
    const release = paced
      ? await waitForSmartleadRateLimitSlot(apiKey)
      : () => {}

    try {
      const response = await http(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          ...(options.headers || {}),
        },
      })

      if (response.ok) {
        return response.json() as Promise<T>
      }

      const body = await response.text().catch(() => '')

      if (response.status === 429 && attempt < SMARTLEAD_MAX_RETRIES) {
        const retryDelayMs = Math.min(2 ** attempt * 2_000, 15_000)
        smartleadNextRequestAtByApiKey.set(apiKey, Date.now() + retryDelayMs)
        await sleep(retryDelayMs)
        continue
      }

      throw new Error(`Smartlead API error ${response.status}: ${body}`)
    } finally {
      release()
    }
  }

  throw new Error('Smartlead API error: request retry budget exhausted')
}

function clampWarmupOptions(opts?: {
  totalWarmupPerDay?: number
  dailyRampUp?: number
  replyRatePercent?: number
}) {
  return {
    totalWarmupPerDay: Math.min(50, Math.max(1, opts?.totalWarmupPerDay ?? 15)),
    dailyRampUp: Math.min(20, Math.max(5, opts?.dailyRampUp ?? 5)),
    replyRatePercentage: Math.min(
      100,
      Math.max(20, opts?.replyRatePercent ?? 30),
    ),
  }
}

function normalizeEmailAddress(email: string): string {
  return email.trim().toLowerCase()
}

function buildWarmupPayload(
  warmupEnabled: boolean,
  opts?: {
    totalWarmupPerDay?: number
    dailyRampUp?: number
    replyRatePercent?: number
  },
) {
  const { totalWarmupPerDay, dailyRampUp, replyRatePercentage } =
    clampWarmupOptions(opts)

  return {
    warmup_enabled: warmupEnabled,
    total_warmup_per_day: totalWarmupPerDay,
    daily_rampup: dailyRampUp,
    reply_rate_percentage: replyRatePercentage,
  }
}

function getEmailAccountId(
  result: SmartleadSaveEmailAccountResponse,
  fallback?: number,
): number {
  return (
    result?.emailAccountId ??
    result?.email_account_id ??
    result?.id ??
    result?.data?.id ??
    result?.email_account?.id ??
    fallback ??
    0
  )
}

// ============================================
// Email Account Management
// ============================================

/**
 * List all email accounts in Smartlead for this API key.
 */
export async function listEmailAccounts(
  apiKey: string,
  options: { limit?: number; offset?: number } = {},
  http: HttpClient = defaultHttpClient,
): Promise<SmartleadEmailAccount[]> {
  const limit = Math.min(100, Math.max(1, options.limit ?? 100))
  const offset = Math.max(0, options.offset ?? 0)
  const result = await apiRequest<SmartleadEmailAccountsResponse>(
    apiKey,
    `/email-accounts?limit=${limit}&offset=${offset}`,
    {},
    http,
  )
  if (Array.isArray(result)) return result
  return result?.data ?? result?.email_accounts ?? result?.accounts ?? []
}

/**
 * List every Smartlead email account visible to this API key.
 */
export async function listAllEmailAccounts(
  apiKey: string,
  http: HttpClient = defaultHttpClient,
): Promise<SmartleadEmailAccount[]> {
  const limit = 100
  const accounts: SmartleadEmailAccount[] = []

  for (let offset = 0; ; offset += limit) {
    const page = await listEmailAccounts(apiKey, { limit, offset }, http)
    accounts.push(...page)
    if (page.length < limit) break
  }

  return accounts
}

/**
 * Build a lookup of Smartlead email accounts by normalized from_email.
 */
export async function listEmailAccountsByAddress(
  apiKey: string,
): Promise<Map<string, SmartleadEmailAccount>> {
  const accounts = await listAllEmailAccounts(apiKey)
  const lookup = new Map<string, SmartleadEmailAccount>()

  for (const account of accounts) {
    if (!account.from_email) continue
    lookup.set(normalizeEmailAddress(account.from_email), account)
  }

  return lookup
}

/**
 * Find an existing Smartlead email account by email address.
 */
export async function findEmailAccount(
  apiKey: string,
  email: string,
): Promise<SmartleadEmailAccount | null> {
  const limit = 100
  const normalizedEmail = normalizeEmailAddress(email)

  for (let offset = 0; ; offset += limit) {
    const page = await listEmailAccounts(apiKey, { limit, offset })
    const match = page.find(
      (account) =>
        normalizeEmailAddress(account.from_email ?? '') === normalizedEmail,
    )
    if (match) return match
    if (page.length < limit) break
  }

  return null
}

/**
 * Create or update a Smartlead email account.
 * Checks for an existing account by email, then saves via POST /email-accounts/save
 * with the existing Smartlead ID when present.
 * Then configures warmup settings via POST /email-accounts/{id}/warmup.
 * Returns the account ID.
 *
 */
export async function upsertEmailAccount(
  apiKey: string,
  opts: {
    email: string
    displayName: string
    smtp: SmtpDetails
    imap?: ImapDetails
    existingAccountId?: number
    totalWarmupPerDay?: number
    dailyRampUp?: number
    replyRatePercent?: number
  },
): Promise<number> {
  const imapHost = opts.imap?.host ?? opts.smtp.host
  const imapPort = opts.imap?.port ?? 993
  const imapUsername = opts.imap?.username ?? opts.smtp.username
  const imapPassword = opts.imap?.password ?? opts.smtp.password
  const warmupFields = buildWarmupPayload(true, opts)
  const isDifferentImapAccount =
    imapUsername !== opts.smtp.username || imapPassword !== opts.smtp.password

  const baseAccountPayload: Record<string, unknown> = {
    from_name: opts.displayName,
    user_name: opts.smtp.username,
    password: opts.smtp.password,
    smtp_host: opts.smtp.host,
    smtp_port: opts.smtp.port,
    imap_host: imapHost,
    imap_port: imapPort,
    max_email_per_day: 50,
    time_to_wait_in_mins: 5,
    type: 'SMTP',
  }

  if (isDifferentImapAccount) {
    baseAccountPayload.imap_user_name = imapUsername
    baseAccountPayload.imap_password = imapPassword
  }

  const existing =
    typeof opts.existingAccountId === 'number' &&
    Number.isFinite(opts.existingAccountId) &&
    opts.existingAccountId > 0
      ? ({
          id: opts.existingAccountId,
          from_email: opts.email,
        } satisfies SmartleadEmailAccount)
      : await findEmailAccount(apiKey, opts.email)
  const savePayload: Record<string, unknown> = {
    ...baseAccountPayload,
    ...(existing ? { id: existing.id } : {}),
    from_email: opts.email,
    ...warmupFields,
  }

  if (existing) {
    logger.info(
      { email: opts.email, accountId: existing.id },
      'Smartlead: found existing email account, saving credentials',
    )
  }

  const result = await apiRequest<SmartleadSaveEmailAccountResponse>(
    apiKey,
    '/email-accounts/save',
    {
      method: 'POST',
      body: JSON.stringify(savePayload),
    },
  )
  const accountId = getEmailAccountId(result, existing?.id)

  if (!accountId) {
    throw new Error(
      `Smartlead did not return an account ID after save. Response: ${JSON.stringify(result)}`,
    )
  }

  if (!existing) {
    logger.info(
      { email: opts.email, accountId },
      'Smartlead: created new email account',
    )
  } else {
    logger.info(
      { email: opts.email, accountId },
      'Smartlead: saved credentials on existing account',
    )
  }

  // Explicitly configure warmup settings via the dedicated warmup endpoint.
  // This is idempotent and ensures params like total_warmup_per_day are applied.
  await apiRequest(apiKey, `/email-accounts/${accountId}/warmup`, {
    method: 'POST',
    body: JSON.stringify(warmupFields),
  })

  logger.info(
    { email: opts.email, accountId },
    'Smartlead: email account upserted with warmup',
  )
  return accountId
}

// ============================================
// Warmup Control
// ============================================

/**
 * Enable warmup for a Smartlead email account.
 * All four fields are required by the Smartlead API.
 */
/**
 * Move an existing Smartlead account to a different mail server.
 *
 * Deliberately a separate call from `upsertEmailAccount`, which is shaped for
 * standing up a brand-new mailbox and sends a full payload including warmup
 * settings and daily limits.
 *
 * During an IP rotation we must NOT delete and recreate accounts. Recreating
 * resets every mailbox's warmup history to zero on the same day, drops the
 * account id that campaign assignments reference, and breaks reply threading.
 * That same-day cold start across a whole estate is exactly what burned
 * 46.224.61.102 in five days. Repointing changes the host and nothing else.
 */
export async function repointEmailAccount(
  apiKey: string,
  opts: {
    accountId: number
    email: string
    smtpHost: string
    imapHost?: string
    smtpPort?: number
    imapPort?: number
  },
): Promise<number> {
  const payload: Record<string, unknown> = {
    id: opts.accountId,
    from_email: opts.email,
    smtp_host: opts.smtpHost,
    smtp_port: opts.smtpPort ?? 587,
    imap_host: opts.imapHost ?? opts.smtpHost,
    imap_port: opts.imapPort ?? 993,
  }

  const result = await apiRequest<SmartleadSaveEmailAccountResponse>(
    apiKey,
    '/email-accounts/save',
    { method: 'POST', body: JSON.stringify(payload) },
  )

  const id = result?.email_account?.id ?? result?.id ?? opts.accountId

  logger.info(
    { email: opts.email, accountId: id, smtpHost: opts.smtpHost },
    'Smartlead: repointed email account to new mail server',
  )

  return id
}

export async function enableWarmup(
  apiKey: string,
  accountId: number,
  opts?: {
    totalWarmupPerDay?: number
    dailyRampUp?: number
    replyRatePercent?: number
  },
): Promise<void> {
  await apiRequest(apiKey, `/email-accounts/${accountId}/warmup`, {
    method: 'POST',
    body: JSON.stringify(buildWarmupPayload(true, opts)),
  })
  logger.info({ accountId }, 'Smartlead: warmup enabled')
}

/**
 * Pause warmup for a Smartlead email account.
 * All four fields are required by the Smartlead API.
 */
export async function pauseWarmup(
  apiKey: string,
  accountId: number,
  opts?: {
    totalWarmupPerDay?: number
    dailyRampUp?: number
    replyRatePercent?: number
  },
): Promise<void> {
  await apiRequest(apiKey, `/email-accounts/${accountId}/warmup`, {
    method: 'POST',
    body: JSON.stringify(buildWarmupPayload(false, opts)),
  })
  logger.info({ accountId }, 'Smartlead: warmup paused')
}

// ============================================
// Stats
// ============================================

/**
 * Fetch daily warmup stats for an account.
 * Returns an array of per-day stat objects.
 */
export async function getWarmupStats(
  apiKey: string,
  accountId: number,
  days: number = 7,
): Promise<SmartleadWarmupStats[]> {
  const result = await getWarmupStatsSummary(apiKey, accountId, days)
  return result.daily_stats
}

/**
 * Fetch and normalize Smartlead warmup stats. Smartlead's current response uses
 * `daily_stats`; older implementations returned `stats`, so this accepts both.
 */
export async function getWarmupStatsSummary(
  apiKey: string,
  accountId: number,
  _days: number = 7,
): Promise<SmartleadWarmupStatsSummary> {
  const result = await apiRequest<
    | {
        total_sent?: number
        spam_count?: number
        reputation_score?: number | null
        daily_stats?: Array<{
          date: string
          sent?: number
          spam?: number
          delivered?: number
          opened?: number
          replied?: number
        }>
      }
    | { stats?: SmartleadWarmupStats[] }
  >(apiKey, `/email-accounts/${accountId}/warmup-stats`)

  if ('stats' in result && Array.isArray(result.stats)) {
    return {
      total_sent: result.stats.reduce((sum, stat) => sum + stat.total_sent, 0),
      spam_count: result.stats.reduce((sum, stat) => sum + stat.spam_count, 0),
      reputation_score: null,
      daily_stats: result.stats,
    }
  }

  const currentResult = result as {
    total_sent?: number
    spam_count?: number
    reputation_score?: number | null
    daily_stats?: Array<{
      date: string
      sent?: number
      spam?: number
      delivered?: number
      opened?: number
      replied?: number
    }>
  }

  const dailyStats = (currentResult.daily_stats ?? []).map((stat) => {
    const sent = Number(stat.sent ?? 0)
    const delivered = Number(stat.delivered ?? 0)
    const inboxRate = sent > 0 ? Math.round((delivered / sent) * 100) : 0

    return {
      date: stat.date,
      total_sent: sent,
      inbox_count: delivered,
      spam_count: Number(stat.spam ?? 0),
      reply_count: Number(stat.replied ?? 0),
      inbox_rate: inboxRate,
    }
  })

  return {
    total_sent: Number(currentResult.total_sent ?? 0),
    spam_count: Number(currentResult.spam_count ?? 0),
    reputation_score:
      typeof currentResult.reputation_score === 'number'
        ? currentResult.reputation_score
        : null,
    daily_stats: dailyStats,
  }
}

// ============================================
// Campaign Management
// ============================================

/**
 * Create a new campaign in Smartlead, then configure its schedule and settings.
 * Campaign creation only accepts name; schedule and settings are separate API calls.
 * Returns the Smartlead campaign ID.
 */
export async function createCampaign(
  apiKey: string,
  opts: {
    name: string
    /** Daily sending limit (max_leads_per_day) */
    dailySendingLimit?: number
    /** Timezone for schedule, e.g. "America/New_York" */
    timezone?: string
    /** Start hour (0-23), defaults to 8 */
    startHour?: number
    /** End hour (0-23), defaults to 18 */
    endHour?: number
    /** Whether to track open events (default true) */
    trackOpens?: boolean
    /** Whether to track click events (default true) */
    trackClicks?: boolean
    /** Stop emailing a lead when they reply (default true) */
    stopOnReply?: boolean
  },
  http: HttpClient = defaultHttpClient,
): Promise<number> {
  // Step 1: Create campaign (only name is accepted at creation)
  const result = await apiRequest<{ ok?: boolean; id: number }>(
    apiKey,
    '/campaigns/create',
    { method: 'POST', body: JSON.stringify({ name: opts.name }) },
    http,
  )

  if (!result?.id) {
    throw new Error(
      `Smartlead did not return a campaign ID after creation. Response: ${JSON.stringify(result)}`,
    )
  }

  const campaignId = result.id

  // Step 2: Configure schedule
  const startH = opts.startHour ?? 8
  const endH = opts.endHour ?? 18
  await apiRequest(
    apiKey,
    `/campaigns/${campaignId}/schedule`,
    {
      method: 'POST',
      body: JSON.stringify({
        timezone: opts.timezone ?? 'America/New_York',
        days_of_the_week: [1, 2, 3, 4, 5],
        start_hour: `${String(startH).padStart(2, '0')}:00`,
        end_hour: `${String(endH).padStart(2, '0')}:00`,
        min_time_btw_emails: 24,
        max_leads_per_day: opts.dailySendingLimit ?? 50,
      }),
    },
    http,
  )

  // Step 3: Configure tracking + stop settings
  // Note: DONT_EMAIL_OPEN and DONT_LINK_CLICK are the correct enum values per API docs
  const trackSettings: string[] = []
  if (opts.trackOpens === false) trackSettings.push('DONT_EMAIL_OPEN')
  if (opts.trackClicks === false) trackSettings.push('DONT_LINK_CLICK')

  await apiRequest(
    apiKey,
    `/campaigns/${campaignId}/settings`,
    {
      method: 'POST',
      body: JSON.stringify({
        track_settings: trackSettings,
        stop_lead_settings:
          opts.stopOnReply !== false ? 'REPLY_TO_AN_EMAIL' : 'NEVER',
        send_as_plain_text: false,
        follow_up_percentage: 100,
        enable_ai_esp_matching: true,
      }),
    },
    http,
  )

  logger.info(
    { campaignId, name: opts.name },
    'Smartlead: campaign created with schedule and settings',
  )
  return campaignId
}

/**
 * Save email sequence steps to a Smartlead campaign.
 * The API expects a top-level array (not wrapped in an object),
 * with each step containing a `variants` array.
 */
export async function saveCampaignSequences(
  apiKey: string,
  campaignId: number,
  steps: SmartleadSequenceStep[],
  http: HttpClient = defaultHttpClient,
): Promise<void> {
  const payload = steps.map((step, idx) => ({
    seq_number: idx + 1,
    seq_delay_details: step.seq_delay_details ?? {
      delay_in_days: idx === 0 ? 0 : 2,
    },
    variant_distribution_type: 'MANUALLY_EQUAL',
    variants: [
      {
        subject: step.subject,
        email_body: step.email_body,
        variant_label: 'A',
      },
    ],
  }))

  await apiRequest(
    apiKey,
    `/campaigns/${campaignId}/sequences`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    http,
  )

  logger.info(
    { campaignId, stepCount: steps.length },
    'Smartlead: sequences saved',
  )
}

/**
 * Assign Smartlead email account IDs to a campaign.
 * The API only accepts one email_account_id per request, so we loop.
 */
export async function assignEmailAccountsToCampaign(
  apiKey: string,
  campaignId: number,
  accountIds: number[],
  http: HttpClient = defaultHttpClient,
): Promise<void> {
  for (const email_account_id of accountIds) {
    await apiRequest(
      apiKey,
      `/campaigns/${campaignId}/email-accounts`,
      {
        method: 'POST',
        body: JSON.stringify({ email_account_id }),
      },
      http,
    )
  }
  logger.info(
    { campaignId, accountCount: accountIds.length },
    'Smartlead: email accounts assigned',
  )
}

/**
 * Add leads to a Smartlead campaign.
 * Smartlead accepts up to 400 leads per request — this function batches automatically.
 */
export async function addLeadsToCampaign(
  apiKey: string,
  campaignId: number,
  leads: SmartleadLead[],
  http: HttpClient = defaultHttpClient,
): Promise<void> {
  const BATCH_SIZE = 400

  for (let i = 0; i < leads.length; i += BATCH_SIZE) {
    const batch = leads.slice(i, i + BATCH_SIZE)
    await apiRequest(
      apiKey,
      `/campaigns/${campaignId}/leads`,
      {
        method: 'POST',
        body: JSON.stringify({ lead_list: batch }),
      },
      http,
    )
    logger.info(
      { campaignId, batchStart: i, batchSize: batch.length },
      'Smartlead: leads batch uploaded',
    )
  }
}

/**
 * Start (activate) a Smartlead campaign.
 * Uses PATCH with status ACTIVE per API docs.
 */
export async function startCampaign(
  apiKey: string,
  campaignId: number,
  http: HttpClient = defaultHttpClient,
): Promise<void> {
  await apiRequest(
    apiKey,
    `/campaigns/${campaignId}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status: 'ACTIVE' }),
    },
    http,
  )
  logger.info({ campaignId }, 'Smartlead: campaign started')
}

/**
 * Pause a Smartlead campaign.
 * Uses PATCH with status PAUSED per API docs.
 */
export async function pauseCampaign(
  apiKey: string,
  campaignId: number,
  http: HttpClient = defaultHttpClient,
): Promise<void> {
  await apiRequest(
    apiKey,
    `/campaigns/${campaignId}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status: 'PAUSED' }),
    },
    http,
  )
  logger.info({ campaignId }, 'Smartlead: campaign paused')
}

/**
 * Stop a Smartlead campaign.
 * Uses PATCH with status STOPPED per API docs.
 */
export async function stopCampaign(
  apiKey: string,
  campaignId: number,
  http: HttpClient = defaultHttpClient,
): Promise<void> {
  await apiRequest(
    apiKey,
    `/campaigns/${campaignId}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status: 'STOPPED' }),
    },
    http,
  )
  logger.info({ campaignId }, 'Smartlead: campaign stopped')
}

/**
 * Fetch campaign analytics from Smartlead.
 */
export async function getCampaignStats(
  apiKey: string,
  campaignId: number,
  http: HttpClient = defaultHttpClient,
): Promise<SmartleadCampaignStats> {
  const result = await apiRequest<SmartleadCampaignStats>(
    apiKey,
    `/campaigns/${campaignId}/analytics`,
    {},
    http,
  )
  return result
}

// ============================================
// Injectable client
// ============================================

/**
 * The campaign surface with the API key and transport bound once.
 *
 * The free functions above stay exactly as they were — every existing caller
 * and every worker keeps working untouched. What this adds is a single object
 * that a service can accept as a parameter, which is what makes the
 * orchestration testable: pass the real thing in production, pass one built
 * over `createFakeHttp` in a test, and the service under test cannot tell the
 * difference because there is nothing global left for it to reach.
 */
export interface SmartleadClient {
  verifyApiKey(): Promise<{ valid: boolean; message: string }>
  listAllEmailAccounts(): Promise<SmartleadEmailAccount[]>
  createCampaign(opts: Parameters<typeof createCampaign>[1]): Promise<number>
  saveCampaignSequences(
    campaignId: number,
    steps: SmartleadSequenceStep[],
  ): Promise<void>
  assignEmailAccountsToCampaign(
    campaignId: number,
    accountIds: number[],
  ): Promise<void>
  addLeadsToCampaign(campaignId: number, leads: SmartleadLead[]): Promise<void>
  startCampaign(campaignId: number): Promise<void>
  pauseCampaign(campaignId: number): Promise<void>
  stopCampaign(campaignId: number): Promise<void>
  getCampaignStats(campaignId: number): Promise<SmartleadCampaignStats>
}

export function createSmartleadClient(
  apiKey: string,
  http: HttpClient = defaultHttpClient,
): SmartleadClient {
  return {
    verifyApiKey: () => verifyApiKey(apiKey, http),
    listAllEmailAccounts: () => listAllEmailAccounts(apiKey, http),
    createCampaign: (opts) => createCampaign(apiKey, opts, http),
    saveCampaignSequences: (campaignId, steps) =>
      saveCampaignSequences(apiKey, campaignId, steps, http),
    assignEmailAccountsToCampaign: (campaignId, accountIds) =>
      assignEmailAccountsToCampaign(apiKey, campaignId, accountIds, http),
    addLeadsToCampaign: (campaignId, leads) =>
      addLeadsToCampaign(apiKey, campaignId, leads, http),
    startCampaign: (campaignId) => startCampaign(apiKey, campaignId, http),
    pauseCampaign: (campaignId) => pauseCampaign(apiKey, campaignId, http),
    stopCampaign: (campaignId) => stopCampaign(apiKey, campaignId, http),
    getCampaignStats: (campaignId) =>
      getCampaignStats(apiKey, campaignId, http),
  }
}

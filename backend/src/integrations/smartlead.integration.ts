/**
 * Smartlead.ai integration for managed warmup
 *
 * API base: https://server.smartlead.ai/api/v1
 * Auth: ?api_key=<key> query param on every request
 *
 * Docs: https://api.smartlead.ai
 */

import logger from '@/lib/logger'

const SMARTLEAD_BASE = 'https://server.smartlead.ai/api/v1'

// ============================================
// Types
// ============================================

export interface SmartleadEmailAccount {
  id: number
  from_name: string
  from_email: string
  smtp_host: string
  smtp_port: number
  warmup_enabled: boolean
  total_warmup_per_day: number
  daily_ramp_up: number
  reply_rate_percentage: number
}

export interface SmartleadWarmupStats {
  total_sent: number
  inbox_count: number
  spam_count: number
  reply_count: number
  inbox_rate: number
  date: string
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

// ============================================
// Helpers
// ============================================

/**
 * Verify that an API key is valid by hitting a lightweight endpoint.
 * Returns true if the key is accepted, throws with a descriptive message otherwise.
 */
export async function verifyApiKey(
  apiKey: string,
): Promise<{ valid: boolean; message: string }> {
  try {
    // Use the email-accounts endpoint (limit=1) as a lightweight auth check —
    // this is a known-good endpoint that returns 401 for invalid keys.
    await apiRequest<unknown>(apiKey, '/email-accounts?limit=1&offset=0', {
      method: 'GET',
    })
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
): Promise<T> {
  const url = `${SMARTLEAD_BASE}${path}${path.includes('?') ? '&' : '?'}api_key=${apiKey}`

  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  })

  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(`Smartlead API error ${response.status}: ${body}`)
  }

  return response.json() as Promise<T>
}

// ============================================
// Email Account Management
// ============================================

/**
 * List all email accounts in Smartlead for this API key.
 */
export async function listEmailAccounts(
  apiKey: string,
): Promise<SmartleadEmailAccount[]> {
  const result = await apiRequest<SmartleadEmailAccount[]>(
    apiKey,
    '/email-accounts?limit=100&offset=0',
  )
  return result ?? []
}

/**
 * Find an existing Smartlead email account by email address.
 */
export async function findEmailAccount(
  apiKey: string,
  email: string,
): Promise<SmartleadEmailAccount | null> {
  const accounts = await listEmailAccounts(apiKey)
  return accounts.find((a) => a.from_email === email) ?? null
}

/**
 * Create or update a Smartlead email account.
 * Checks for an existing account by email — creates via POST /email-accounts/save
 * if not found, updates via POST /email-accounts/{id} otherwise.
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
    totalWarmupPerDay?: number
    dailyRampUp?: number
    replyRatePercent?: number
  },
): Promise<number> {
  const imapHost = opts.imap?.host ?? opts.smtp.host
  const imapPort = opts.imap?.port ?? 993
  const imapUsername = opts.imap?.username ?? opts.smtp.username
  const imapPassword = opts.imap?.password ?? opts.smtp.password
  const totalWarmupPerDay = Math.min(
    50,
    Math.max(1, opts.totalWarmupPerDay ?? 15),
  )
  const dailyRampUp = Math.min(20, Math.max(5, opts.dailyRampUp ?? 5))
  const replyRatePercentage = Math.min(
    100,
    Math.max(20, opts.replyRatePercent ?? 30),
  )

  const warmupFields = {
    warmup_enabled: true,
    total_warmup_per_day: totalWarmupPerDay,
    daily_rampup: dailyRampUp,
    reply_rate_percentage: replyRatePercentage,
    auto_adjust_warmup: true,
    is_rampup_enabled: true,
  }

  const baseAccountPayload: Record<string, unknown> = {
    from_name: opts.displayName,
    user_name: opts.smtp.username,
    password: opts.smtp.password,
    smtp_host: opts.smtp.host,
    smtp_port: opts.smtp.port,
    imap_host: imapHost,
    imap_port: imapPort,
    imap_user_name: imapUsername,
    imap_password: imapPassword,
    max_email_per_day: 50,
    time_to_wait_in_mins: 5,
    type: 'SMTP',
  }

  // Smartlead create requires from_email and warmup fields.
  const createPayload: Record<string, unknown> = {
    ...baseAccountPayload,
    from_email: opts.email,
    ...warmupFields,
  }

  let accountId: number

  const existing = await findEmailAccount(apiKey, opts.email)

  if (existing) {
    accountId = existing.id
    logger.info(
      { email: opts.email, accountId },
      'Smartlead: found existing email account, updating credentials',
    )
    // Update credentials on the existing account. Smartlead rejects all fields in its
    // update endpoint, so we send only the connection/credential fields it accepts.
    try {
      await apiRequest(apiKey, `/email-accounts/${accountId}`, {
        method: 'POST',
        body: JSON.stringify({
          from_name: opts.displayName,
          user_name: opts.smtp.username,
          password: opts.smtp.password,
          smtp_host: opts.smtp.host,
          smtp_port: opts.smtp.port,
          imap_host: imapHost,
          imap_port: imapPort,
          imap_user_name: imapUsername,
          imap_password: imapPassword,
          type: 'SMTP',
        }),
      })
      logger.info(
        { email: opts.email, accountId },
        'Smartlead: credentials updated on existing account',
      )
    } catch (updateErr) {
      logger.warn(
        { email: opts.email, accountId, err: updateErr },
        'Smartlead: credential update failed (non-fatal, proceeding with existing account)',
      )
    }
  } else {
    // Create new account: POST /email-accounts/save
    const result = await apiRequest<SmartleadSaveEmailAccountResponse>(
      apiKey,
      '/email-accounts/save',
      {
        method: 'POST',
        body: JSON.stringify(createPayload),
      },
    )
    accountId =
      result?.emailAccountId ??
      result?.email_account_id ??
      result?.id ??
      result?.data?.id ??
      result?.email_account?.id ??
      0
    if (!accountId) {
      throw new Error(
        `Smartlead did not return an account ID after create. Response: ${JSON.stringify(result)}`,
      )
    }
    logger.info(
      { email: opts.email, accountId },
      'Smartlead: created new email account',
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
    body: JSON.stringify({
      warmup_enabled: true,
      total_warmup_per_day: Math.min(
        50,
        Math.max(1, opts?.totalWarmupPerDay ?? 15),
      ),
      daily_rampup: Math.min(20, Math.max(5, opts?.dailyRampUp ?? 5)),
      reply_rate_percentage: Math.min(
        100,
        Math.max(20, opts?.replyRatePercent ?? 30),
      ),
      auto_adjust_warmup: true,
      is_rampup_enabled: true,
    }),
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
    body: JSON.stringify({
      warmup_enabled: false,
      total_warmup_per_day: Math.min(
        50,
        Math.max(1, opts?.totalWarmupPerDay ?? 15),
      ),
      daily_rampup: Math.min(20, Math.max(5, opts?.dailyRampUp ?? 5)),
      reply_rate_percentage: Math.min(
        100,
        Math.max(20, opts?.replyRatePercent ?? 30),
      ),
      auto_adjust_warmup: true,
      is_rampup_enabled: true,
    }),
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
  const result = await apiRequest<{ stats?: SmartleadWarmupStats[] }>(
    apiKey,
    `/email-accounts/${accountId}/warmup-stats?days=${days}`,
  )
  return result?.stats ?? []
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
): Promise<number> {
  // Step 1: Create campaign (only name is accepted at creation)
  const result = await apiRequest<{ ok?: boolean; id: number }>(
    apiKey,
    '/campaigns/create',
    { method: 'POST', body: JSON.stringify({ name: opts.name }) },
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
  await apiRequest(apiKey, `/campaigns/${campaignId}/schedule`, {
    method: 'POST',
    body: JSON.stringify({
      timezone: opts.timezone ?? 'America/New_York',
      days_of_the_week: [1, 2, 3, 4, 5],
      start_hour: `${String(startH).padStart(2, '0')}:00`,
      end_hour: `${String(endH).padStart(2, '0')}:00`,
      min_time_btw_emails: 24,
      max_leads_per_day: opts.dailySendingLimit ?? 50,
    }),
  })

  // Step 3: Configure tracking + stop settings
  // Note: DONT_EMAIL_OPEN and DONT_LINK_CLICK are the correct enum values per API docs
  const trackSettings: string[] = []
  if (opts.trackOpens === false) trackSettings.push('DONT_EMAIL_OPEN')
  if (opts.trackClicks === false) trackSettings.push('DONT_LINK_CLICK')

  await apiRequest(apiKey, `/campaigns/${campaignId}/settings`, {
    method: 'POST',
    body: JSON.stringify({
      track_settings: trackSettings,
      stop_lead_settings:
        opts.stopOnReply !== false ? 'REPLY_TO_AN_EMAIL' : 'NEVER',
      send_as_plain_text: false,
      follow_up_percentage: 100,
      enable_ai_esp_matching: true,
    }),
  })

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

  await apiRequest(apiKey, `/campaigns/${campaignId}/sequences`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })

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
): Promise<void> {
  for (const email_account_id of accountIds) {
    await apiRequest(apiKey, `/campaigns/${campaignId}/email-accounts`, {
      method: 'POST',
      body: JSON.stringify({ email_account_id }),
    })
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
): Promise<void> {
  const BATCH_SIZE = 400

  for (let i = 0; i < leads.length; i += BATCH_SIZE) {
    const batch = leads.slice(i, i + BATCH_SIZE)
    await apiRequest(apiKey, `/campaigns/${campaignId}/leads`, {
      method: 'POST',
      body: JSON.stringify({ lead_list: batch }),
    })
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
): Promise<void> {
  await apiRequest(apiKey, `/campaigns/${campaignId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'ACTIVE' }),
  })
  logger.info({ campaignId }, 'Smartlead: campaign started')
}

/**
 * Pause a Smartlead campaign.
 * Uses PATCH with status PAUSED per API docs.
 */
export async function pauseCampaign(
  apiKey: string,
  campaignId: number,
): Promise<void> {
  await apiRequest(apiKey, `/campaigns/${campaignId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'PAUSED' }),
  })
  logger.info({ campaignId }, 'Smartlead: campaign paused')
}

/**
 * Stop a Smartlead campaign.
 * Uses PATCH with status STOPPED per API docs.
 */
export async function stopCampaign(
  apiKey: string,
  campaignId: number,
): Promise<void> {
  await apiRequest(apiKey, `/campaigns/${campaignId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'STOPPED' }),
  })
  logger.info({ campaignId }, 'Smartlead: campaign stopped')
}

/**
 * Fetch campaign analytics from Smartlead.
 */
export async function getCampaignStats(
  apiKey: string,
  campaignId: number,
): Promise<SmartleadCampaignStats> {
  const result = await apiRequest<SmartleadCampaignStats>(
    apiKey,
    `/campaigns/${campaignId}/analytics`,
  )
  return result
}

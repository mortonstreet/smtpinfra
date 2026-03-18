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
 * If an account for this email already exists, it will be updated.
 * Returns the account ID.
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
  const payload: Record<string, unknown> = {
    from_name: opts.displayName,
    from_email: opts.email,
    smtp_host: opts.smtp.host,
    smtp_port: opts.smtp.port,
    smtp_username: opts.smtp.username,
    smtp_password: opts.smtp.password,
    total_warmup_per_day: opts.totalWarmupPerDay ?? 40,
    daily_ramp_up: opts.dailyRampUp ?? 3,
    reply_rate_percentage: opts.replyRatePercent ?? 30,
    warmup_enabled: true,
  }

  if (opts.imap) {
    payload.imap_host = opts.imap.host
    payload.imap_port = opts.imap.port
    payload.imap_username = opts.imap.username
    payload.imap_password = opts.imap.password
  }

  // Smartlead upserts by email — existing accounts are updated
  const result = await apiRequest<{ ok: boolean; id: number }>(
    apiKey,
    '/email-accounts',
    { method: 'POST', body: JSON.stringify(payload) },
  )

  if (!result?.id) {
    throw new Error('Smartlead did not return an account ID after upsert')
  }

  logger.info(
    { email: opts.email, accountId: result.id },
    'Smartlead: upserted email account',
  )

  return result.id
}

// ============================================
// Warmup Control
// ============================================

/**
 * Enable warmup for a Smartlead email account.
 */
export async function enableWarmup(
  apiKey: string,
  accountId: number,
): Promise<void> {
  await apiRequest(apiKey, `/email-accounts/${accountId}/warmup`, {
    method: 'POST',
    body: JSON.stringify({ warmup_enabled: true }),
  })
  logger.info({ accountId }, 'Smartlead: warmup enabled')
}

/**
 * Pause warmup for a Smartlead email account.
 */
export async function pauseWarmup(
  apiKey: string,
  accountId: number,
): Promise<void> {
  await apiRequest(apiKey, `/email-accounts/${accountId}/warmup`, {
    method: 'POST',
    body: JSON.stringify({ warmup_enabled: false }),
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

import nodemailer, { Transporter } from 'nodemailer'
import { DBInbox, DBReplyDraft, DBServer } from '@shared/db/src/types'
import { config } from '@/config'
import logger from '@/lib/logger'
import { buildUnsubscribeHeaders } from '@/services/unsubscribe-link.service'
import { decryptInboxCredentials } from '@/lib/inbox-credentials'

interface SmtpCredentials {
  host: string
  fallbackHosts: string[]
  port: number
  secure: boolean
  user: string
  pass: string
}

interface SendEmailOptions {
  from: string
  to: string
  cc?: string[]
  bcc?: string[]
  subject: string
  html: string
  text?: string
  inReplyTo?: string
  references?: string
  messageId?: string
  /** Scopes the one-click unsubscribe token to a campaign when there is one. */
  campaignId?: string
}

interface SendResult {
  success: boolean
  messageId?: string
  host?: string
  error?: string
}

type SmtpAttempt = {
  host: string
  port: number
  secure: boolean
  error?: string
}

type SmtpEndpoint = Pick<SmtpCredentials, 'host' | 'port' | 'secure'>

const getStringValue = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined

const normalizeHostList = (hosts: unknown[]): string[] =>
  hosts
    .flatMap((host) => {
      if (Array.isArray(host)) return host
      return [host]
    })
    .map(getStringValue)
    .filter((host): host is string => Boolean(host))
    .filter((host, index, values) => values.indexOf(host) === index)

const getErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : 'Unknown error'

const isConnectionLevelError = (errorMessage: string): boolean =>
  /connection timeout|timed out|timeout|etimedout|econnrefused|econnreset|ehostunreach|enetunreach|enotfound|greeting never received|connection closed/i.test(
    errorMessage,
  )

const formatAttemptSummary = (attempts: SmtpAttempt[]): string =>
  attempts
    .map((attempt) =>
      attempt.error
        ? `${attempt.host}:${attempt.port}: ${attempt.error}`
        : `${attempt.host}:${attempt.port}`,
    )
    .join(' | ')

const alternateSubmissionEndpoint = ({
  host,
  port,
  secure,
}: SmtpEndpoint): SmtpEndpoint | null => {
  if (port === 587 && !secure) {
    return { host, port: 465, secure: true }
  }

  if (port === 465 && secure) {
    return { host, port: 587, secure: false }
  }

  return null
}

const buildSmtpEndpoints = (credentials: SmtpCredentials): SmtpEndpoint[] => {
  const endpoints: SmtpEndpoint[] = []

  for (const host of credentials.fallbackHosts) {
    const primary = {
      host,
      port: credentials.port,
      secure: credentials.secure,
    }
    endpoints.push(primary)

    const alternate = alternateSubmissionEndpoint(primary)
    if (alternate) {
      endpoints.push(alternate)
    }
  }

  return endpoints.filter(
    (endpoint, index, values) =>
      values.findIndex(
        (candidate) =>
          candidate.host === endpoint.host &&
          candidate.port === endpoint.port &&
          candidate.secure === endpoint.secure,
      ) === index,
  )
}

const buildMailOptions = (
  inbox: DBInbox,
  options: SendEmailOptions,
): nodemailer.SendMailOptions => {
  const mailOptions: nodemailer.SendMailOptions = {
    from: options.from || `"${inbox.displayName}" <${inbox.email}>`,
    to: options.to,
    subject: options.subject,
    html: options.html,
    text: options.text || stripHtml(options.html),
  }

  if (options.cc && options.cc.length > 0) {
    mailOptions.cc = options.cc
  }

  if (options.bcc && options.bcc.length > 0) {
    mailOptions.bcc = options.bcc
  }

  if (options.inReplyTo) {
    mailOptions.inReplyTo = options.inReplyTo
    mailOptions.references = options.references || options.inReplyTo
  }

  if (options.messageId) {
    mailOptions.messageId = options.messageId
  }

  // One-click unsubscribe. Without it the only way a recipient can stop the
  // mail is Report Spam, which is the signal that drives Gmail's IP
  // reputation verdict.
  const sendingDomain = inbox.email.split('@')[1]
  if (sendingDomain && options.to) {
    mailOptions.headers = {
      ...(mailOptions.headers as Record<string, string> | undefined),
      ...buildUnsubscribeHeaders({
        organizationId: inbox.organizationId,
        recipientEmail: options.to,
        sendingDomain,
        campaignId: options.campaignId,
      }),
    }
  }

  return mailOptions
}

/**
 * Creates a nodemailer transporter from inbox SMTP credentials
 */
function createTransporter(credentials: SmtpCredentials): Transporter {
  const timeout = config.smtp.connectionTimeout

  return nodemailer.createTransport({
    host: credentials.host,
    port: credentials.port,
    secure: credentials.secure,
    auth: {
      user: credentials.user,
      pass: credentials.pass,
    },
    tls: {
      rejectUnauthorized: false, // Allow self-signed certs for development
    },
    connectionTimeout: timeout,
    greetingTimeout: timeout,
    socketTimeout: timeout,
  })
}

/**
 * Parse SMTP credentials from inbox JSON
 * Handles both legacy { secure, user, pass } and canonical { encryption, username, password } shapes.
 */
function parseSmtpCredentials(smtpCredentials: unknown): SmtpCredentials {
  // Passwords are encrypted at rest; every SMTP path funnels through here, so
  // this is the one place that needs to unwrap them for transport.
  const decrypted = decryptInboxCredentials(smtpCredentials)
  const creds =
    typeof decrypted === 'string' ? JSON.parse(decrypted) : decrypted

  // 'ssl'  → implicit TLS on port 465 (secure: true)
  // 'tls'  → STARTTLS on port 587  (secure: false)
  const encryption = creds.encryption as string | undefined
  const secure =
    creds.secure !== undefined ? Boolean(creds.secure) : encryption === 'ssl'
  const fallbackHosts = normalizeHostList([creds.host, creds.fallbackHosts])
  const host = fallbackHosts[0]

  if (!host) {
    throw new Error('SMTP host is not configured')
  }

  return {
    host,
    fallbackHosts,
    port: creds.port || (secure ? 465 : 587),
    secure,
    user: creds.user || creds.username || '',
    pass: creds.pass || creds.password || '',
  }
}

/**
 * Merge an inbox's username/password credentials with the server's SMTP
 * host/port/secure settings so smtp-send.service can build a full transport.
 * inbox.smtpCredentials only stores { username, password }; host/port live on
 * server.smtpConfig.
 */
export function mergeInboxWithServer(
  inbox: DBInbox,
  server: DBServer,
): DBInbox {
  const smtpConfig =
    typeof server.smtpConfig === 'string'
      ? (JSON.parse(server.smtpConfig) as Record<string, unknown>)
      : (server.smtpConfig as Record<string, unknown>)

  const smtpCreds =
    typeof inbox.smtpCredentials === 'string'
      ? (JSON.parse(inbox.smtpCredentials) as Record<string, unknown>)
      : (inbox.smtpCredentials as Record<string, unknown>)
  const port = Number(smtpConfig?.port || 587)
  const secure =
    smtpConfig?.secure !== undefined ? Boolean(smtpConfig.secure) : port === 465
  const fallbackHosts = normalizeHostList([
    smtpConfig?.host,
    server.hostname,
    server.ipAddress,
  ])

  return {
    ...inbox,
    smtpCredentials: {
      host: fallbackHosts[0],
      fallbackHosts,
      port,
      secure,
      username: smtpCreds?.username || smtpCreds?.user,
      password: smtpCreds?.password || smtpCreds?.pass,
    },
  }
}

export async function sendEmail(
  inbox: DBInbox,
  options: SendEmailOptions,
): Promise<SendResult> {
  const credentials = parseSmtpCredentials(inbox.smtpCredentials)
  const mailOptions = buildMailOptions(inbox, options)
  const attempts: SmtpAttempt[] = []

  for (const endpoint of buildSmtpEndpoints(credentials)) {
    try {
      const transporter = createTransporter({ ...credentials, ...endpoint })
      const info = await transporter.sendMail(mailOptions)

      logger.info('Email sent successfully', {
        messageId: info.messageId,
        to: options.to,
        from: options.from,
        host: endpoint.host,
        port: endpoint.port,
        secure: endpoint.secure,
      })

      return {
        success: true,
        messageId: info.messageId,
        host: endpoint.host,
      }
    } catch (error) {
      const errorMessage = getErrorMessage(error)
      attempts.push({ ...endpoint, error: errorMessage })

      logger.warn('SMTP send attempt failed', {
        error: errorMessage,
        to: options.to,
        inboxId: inbox.id,
        host: endpoint.host,
        port: endpoint.port,
        secure: endpoint.secure,
      })

      if (!isConnectionLevelError(errorMessage)) {
        break
      }
    }
  }

  const firstError = attempts.find((attempt) => attempt.error)?.error
  const attemptSummary =
    attempts.length > 1 ? formatAttemptSummary(attempts) : ''
  const errorMessage = `${firstError ?? 'SMTP send failed'}${
    attemptSummary ? ` (attempted: ${attemptSummary})` : ''
  }`

  logger.error('Failed to send email', {
    error: errorMessage,
    to: options.to,
    inboxId: inbox.id,
    attempts,
    port: credentials.port,
    secure: credentials.secure,
  })

  return {
    success: false,
    error: errorMessage,
  }
}

async function verifySmtpCredentials(
  credentials: SmtpCredentials,
): Promise<
  | { success: true; host: string; port: number; secure: boolean }
  | { success: false; error: string }
> {
  const attempts: SmtpAttempt[] = []

  for (const endpoint of buildSmtpEndpoints(credentials)) {
    try {
      const transporter = createTransporter({ ...credentials, ...endpoint })
      await transporter.verify()
      return {
        success: true,
        host: endpoint.host,
        port: endpoint.port,
        secure: endpoint.secure,
      }
    } catch (error) {
      const errorMessage = getErrorMessage(error)
      attempts.push({ ...endpoint, error: errorMessage })

      if (!isConnectionLevelError(errorMessage)) {
        break
      }
    }
  }

  const firstError = attempts.find((attempt) => attempt.error)?.error
  const attemptSummary =
    attempts.length > 1 ? formatAttemptSummary(attempts) : ''
  return {
    success: false,
    error: `${firstError ?? 'SMTP connection failed'}${
      attemptSummary ? ` (attempted: ${attemptSummary})` : ''
    }`,
  }
}

/**
 * Test SMTP connection for an inbox
 */
export async function testSmtpConnection(inbox: DBInbox): Promise<{
  success: boolean
  error?: string
  responseTime?: number
  host?: string
  port?: number
  secure?: boolean
}> {
  const startTime = Date.now()

  try {
    const credentials = parseSmtpCredentials(inbox.smtpCredentials)
    const result = await verifySmtpCredentials(credentials)

    if (!result.success) {
      return {
        success: false,
        error: result.error,
        responseTime: Date.now() - startTime,
      }
    }

    return {
      success: true,
      responseTime: Date.now() - startTime,
      host: result.host,
      port: result.port,
      secure: result.secure,
    }
  } catch (error) {
    const errorMessage = getErrorMessage(error)

    logger.error('Failed to test SMTP connection', {
      error: errorMessage,
      inboxId: inbox.id,
    })

    return {
      success: false,
      error: errorMessage,
      responseTime: Date.now() - startTime,
    }
  }
}

/**
 * Send a reply from a draft
 */
export async function sendReplyFromDraft(
  draft: DBReplyDraft,
  inbox: DBInbox,
): Promise<SendResult> {
  return sendEmail(inbox, {
    from: `"${inbox.displayName}" <${inbox.email}>`,
    to: draft.toAddress,
    cc: draft.ccAddresses,
    bcc: draft.bccAddresses,
    subject: draft.subject,
    html: draft.body,
    inReplyTo: draft.inReplyTo || undefined,
  })
}

/**
 * Strip HTML tags from a string for plain text version
 */
function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .trim()
}

/**
 * Validate email address format
 */
export function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  return emailRegex.test(email)
}

/**
 * Generate a unique message ID
 */
export function generateMessageId(domain: string): string {
  const timestamp = Date.now()
  const random = Math.random().toString(36).substring(2, 15)
  return `<${timestamp}.${random}@${domain}>`
}

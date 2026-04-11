import nodemailer, { Transporter } from 'nodemailer'
import { DBInbox, DBReplyDraft, DBServer } from '@shared/db/src/types'
import { config } from '@/config'
import logger from '@/lib/logger'

interface SmtpCredentials {
  host: string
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
}

interface SendResult {
  success: boolean
  messageId?: string
  error?: string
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
  const creds =
    typeof smtpCredentials === 'string'
      ? JSON.parse(smtpCredentials)
      : smtpCredentials

  // 'ssl'  → implicit TLS on port 465 (secure: true)
  // 'tls'  → STARTTLS on port 587  (secure: false)
  const encryption = creds.encryption as string | undefined
  const secure =
    creds.secure !== undefined ? Boolean(creds.secure) : encryption === 'ssl'

  return {
    host: creds.host || 'localhost',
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

  return {
    ...inbox,
    smtpCredentials: {
      host: smtpConfig?.host,
      port: smtpConfig?.port || 587,
      secure: smtpConfig?.secure ?? false,
      username: smtpCreds?.username || smtpCreds?.user,
      password: smtpCreds?.password || smtpCreds?.pass,
    },
  }
}

export async function sendEmail(
  inbox: DBInbox,
  options: SendEmailOptions,
): Promise<SendResult> {
  try {
    const credentials = parseSmtpCredentials(inbox.smtpCredentials)
    const transporter = createTransporter(credentials)

    // Verify connection configuration
    await transporter.verify()

    // Build mail options
    const mailOptions: nodemailer.SendMailOptions = {
      from: options.from || `"${inbox.displayName}" <${inbox.email}>`,
      to: options.to,
      subject: options.subject,
      html: options.html,
      text: options.text || stripHtml(options.html),
    }

    // Add CC if provided
    if (options.cc && options.cc.length > 0) {
      mailOptions.cc = options.cc
    }

    // Add BCC if provided
    if (options.bcc && options.bcc.length > 0) {
      mailOptions.bcc = options.bcc
    }

    // Add In-Reply-To header for threading
    if (options.inReplyTo) {
      mailOptions.inReplyTo = options.inReplyTo
      mailOptions.references = options.references || options.inReplyTo
    }

    // Generate custom message ID if provided
    if (options.messageId) {
      mailOptions.messageId = options.messageId
    }

    // Send the email
    const info = await transporter.sendMail(mailOptions)

    logger.info('Email sent successfully', {
      messageId: info.messageId,
      to: options.to,
      from: options.from,
    })

    return {
      success: true,
      messageId: info.messageId,
    }
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown error'

    logger.error('Failed to send email', {
      error: errorMessage,
      to: options.to,
      inboxId: inbox.id,
    })

    return {
      success: false,
      error: errorMessage,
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
 * Test SMTP connection for an inbox
 */
export async function testSmtpConnection(inbox: DBInbox): Promise<{
  success: boolean
  error?: string
  responseTime?: number
}> {
  const startTime = Date.now()

  try {
    const credentials = parseSmtpCredentials(inbox.smtpCredentials)
    const transporter = createTransporter(credentials)

    await transporter.verify()

    const responseTime = Date.now() - startTime

    return {
      success: true,
      responseTime,
    }
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown error'

    return {
      success: false,
      error: errorMessage,
      responseTime: Date.now() - startTime,
    }
  }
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

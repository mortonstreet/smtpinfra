/**
 * Parses delivery status notifications (DSNs / bounces) out of the inbound
 * mail stream so they can be recorded as bounces instead of being filed as
 * ordinary unread replies.
 *
 * Audited 2026-09-16: 34% of outbound was bouncing and none of it reached
 * `bounce_log`, so every bounce metric in the product read zero.
 */

export type BounceType = 'hard' | 'soft'

export type BounceReason =
  | 'blocklisted'
  | 'spam_block'
  | 'rate_limited'
  | 'bad_address'
  | 'mailbox_full'
  | 'connection_failed'
  | 'unknown'

/**
 * Which reputation surface the receiver is objecting to. Gmail distinguishes
 * these and the remedy is completely different: an IP verdict is fixed by
 * changing/warming IPs and cutting complaints, a domain verdict by changing
 * the sending domain, content by changing the message.
 */
export type ReputationScope = 'ip' | 'domain' | 'content' | 'auth' | null

export interface ParsedBounce {
  bounceType: BounceType
  reason: BounceReason
  /** What the receiver blamed: the IP, the domain, the content, or auth. */
  reputationScope: ReputationScope
  /**
   * Receiver-specific diagnostic code. Gmail puts this in brackets after the
   * IP, e.g. `[46.224.61.102 12]`. Undocumented by Google, but stable and
   * far more precise than the prose: measured on this infrastructure,
   * 12 = "unsolicited mail" (IP reputation), 19 = "very low reputation of the
   * sending domain".
   */
  receiverCode: string | null
  /** Enhanced SMTP status code, e.g. "5.7.1". */
  bounceCode: string | null
  /** The recipient whose delivery failed, if the DSN reported one. */
  recipientEmail: string | null
  /** Trimmed diagnostic text, capped so it stays loggable. */
  bounceMessage: string | null
  /** Receiving provider that issued the rejection, when identifiable. */
  receiver: string | null
}

const DAEMON_SENDER = /(mailer-daemon|postmaster|mail delivery subsystem)/i

const DSN_SUBJECT =
  /(undelivered mail returned|delivery status notification|failure notice|mail delivery failed|delivery failure|returned mail|message not delivered|delivery incomplete)/i

const DSN_BODY =
  /(could not be delivered|delivery has failed|permanent(?:ly)? (?:failed|error)|this is the mail system at host|final-recipient:|diagnostic-code:)/i

/**
 * True when the message is a bounce rather than a human reply.
 *
 * Deliberately conservative: a real reply that merely quotes a bounce should
 * not be swallowed, so a daemon sender OR a DSN subject OR machine-readable
 * DSN body markers are required.
 */
export const isBounceMessage = (email: {
  fromAddress: string
  subject?: string | null
  bodyText?: string | null
}): boolean => {
  if (DAEMON_SENDER.test(email.fromAddress)) return true
  if (email.subject && DSN_SUBJECT.test(email.subject)) return true

  const body = email.bodyText ?? ''
  // Body-only matches require the structured DSN fields, not just prose.
  return /final-recipient:\s*rfc822/i.test(body) && DSN_BODY.test(body)
}

const extractStatusCode = (body: string): string | null => {
  const structured = body.match(/^status:\s*([245]\.\d{1,3}\.\d{1,3})/im)?.[1]
  if (structured) return structured

  const inline = body.match(/\b([245]\.\d{1,3}\.\d{1,3})\b/)?.[1]
  return inline ?? null
}

const extractRecipient = (body: string): string | null => {
  const final = body.match(/^final-recipient:\s*rfc822;\s*(.+)$/im)?.[1]
  const original = body.match(/^original-recipient:\s*rfc822;\s*(.+)$/im)?.[1]
  const candidate = (final ?? original)?.trim()
  if (!candidate) return null

  const address =
    candidate.match(/<([^>]+)>/)?.[1] ??
    candidate.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0]

  return address?.toLowerCase() ?? null
}

/**
 * DSN diagnostics are folded: the first line starts at the header and
 * continuations are indented. Consume the header line plus every following
 * indented line so multi-line SMTP replies survive intact.
 */
const extractDiagnostic = (body: string): string | null => {
  const diagnostic = body.match(
    /^diagnostic-code:\s*(?:smtp|x-postfix);\s*(.*(?:\n[ \t]+.*)*)/im,
  )?.[1]

  if (diagnostic) return diagnostic.replace(/\s+/g, ' ').trim().slice(0, 500)

  const inline = body.match(
    /\b[245]\d{2}[ -][245]\.\d{1,3}\.\d{1,3}.*(?:\n[ \t]+.*)*/,
  )?.[0]

  return inline ? inline.replace(/\s+/g, ' ').trim().slice(0, 500) : null
}

/**
 * Gmail's bracketed diagnostic code: `550-5.7.1 [1.2.3.4      12] ...`.
 * The reply is line-folded, so match on the bracket rather than the prose.
 */
const extractReceiverCode = (body: string): string | null =>
  body.match(/\[(?:\d{1,3}\.){3}\d{1,3}\s+(\d{1,3})\]/)?.[1] ??
  body.match(/\[[0-9a-f:]+\s+(\d{1,3})\]/i)?.[1] ??
  null

/**
 * Prose is folded across continuation lines ("likely 550-5.7.1 unsolicited
 * mail"), so these patterns tolerate an interleaved status code.
 */
const scopeFromText = (text: string): ReputationScope => {
  if (/reputation of the sending domain/i.test(text)) return 'domain'
  if (/reputation of the sending (ip|mail server)/i.test(text)) return 'ip'
  if (/unsolicited/i.test(text)) return 'ip'
  if (/nature of the content|links? in (the|this) message/i.test(text)) {
    return 'content'
  }
  if (/5\.7\.26|not accepted|authenticat/i.test(text)) return 'auth'
  return null
}

const detectReputationScope = (
  text: string,
  receiverCode: string | null,
  receiver: string | null,
): ReputationScope => {
  const fromText = scopeFromText(text)
  if (fromText) return fromText

  // Fall back to Gmail's numeric code when the prose was truncated.
  if (receiver === 'Google') {
    if (receiverCode === '12') return 'ip'
    if (receiverCode === '19') return 'domain'
  }
  return null
}

const detectReceiver = (body: string): string | null => {
  if (/\bgsmtp\b|googlemail|gmail|google\.com/i.test(body)) return 'Google'
  // `RESOLVER.RST.*` and `aka.ms` are Exchange Online's own diagnostic
  // signatures and carry no brand word. Measured over 30 days of this estate's
  // bounces, every Microsoft rejection matched one of these patterns except the
  // 33 `RESOLVER.RST.SenderNotAuthenticatedForGroup` rows, which fell through
  // to "other providers" — the bucket that hides a problem rather than naming
  // it.
  if (
    /outlook|microsoft|hotmail|office365|protection\.outlook|RESOLVER\.[A-Z]{3}|aka\.ms/i.test(
      body,
    )
  ) {
    return 'Microsoft'
  }
  if (/yahoo|aol\.com/i.test(body)) return 'Yahoo/AOL'
  return null
}

const classifyReason = (text: string): BounceReason => {
  if (
    /spamhaus|barracuda|spamcop|sorbs|uceprotect|dnsbl|\brbl\b|block ?list|black ?list/i.test(
      text,
    )
  ) {
    return 'blocklisted'
  }
  if (
    /unsolicited|\bspam\b|bulk mail|content rejected|policy reasons|reputation|5\.7\.(1|26|28)/i.test(
      text,
    )
  ) {
    return 'spam_block'
  }
  if (
    /rate limit|too many|throttl|try again later|4\.7\.|\b421\b/i.test(text)
  ) {
    return 'rate_limited'
  }
  if (
    /connection timed out|connection refused|no route to host|network is unreachable|host not found|4\.4\.[0-9]/i.test(
      text,
    )
  ) {
    return 'connection_failed'
  }
  if (/mailbox full|over ?quota|insufficient storage|5\.2\.2/i.test(text)) {
    return 'mailbox_full'
  }
  if (
    /user unknown|no such user|does not exist|recipient not found|unrouteable|mailbox unavailable|5\.1\.[01]/i.test(
      text,
    )
  ) {
    return 'bad_address'
  }
  return 'unknown'
}

/**
 * Hard means "never send here again". A spam block or a rate limit is an
 * infrastructure problem, not a dead address, so those stay soft and must not
 * suppress the recipient.
 */
const classifyType = (
  code: string | null,
  reason: BounceReason,
): BounceType => {
  if (reason === 'rate_limited' || reason === 'mailbox_full') return 'soft'
  if (reason === 'spam_block' || reason === 'blocklisted') return 'soft'
  if (reason === 'connection_failed') return 'soft'
  if (reason === 'bad_address') return 'hard'
  if (code?.startsWith('5')) return 'hard'
  return 'soft'
}

export const parseBounce = (email: {
  fromAddress: string
  subject?: string | null
  bodyText?: string | null
}): ParsedBounce => {
  const body = email.bodyText ?? ''
  const haystack = `${email.subject ?? ''}\n${body}`

  const bounceCode = extractStatusCode(body)
  const reason = classifyReason(haystack)
  const receiver = detectReceiver(haystack)
  const receiverCode = extractReceiverCode(body)

  return {
    bounceType: classifyType(bounceCode, reason),
    reason,
    reputationScope: detectReputationScope(haystack, receiverCode, receiver),
    receiverCode,
    bounceCode,
    recipientEmail: extractRecipient(body),
    bounceMessage: extractDiagnostic(body),
    receiver,
  }
}

/**
 * Only a hard bounce should suppress a recipient. Suppressing on a spam block
 * would burn the list for an infrastructure fault that is not the
 * recipient's fault and is expected to recover.
 */
export const shouldSuppressRecipient = (bounce: ParsedBounce): boolean =>
  bounce.bounceType === 'hard' && bounce.reason === 'bad_address'

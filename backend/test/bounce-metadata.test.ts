import { describe, it, expect } from 'vitest'
import {
  isBounceMessage,
  parseBounce,
} from '@/services/bounce-classification.service'

/**
 * The four fields `bounce_log.metadata` has to carry, and why.
 *
 * `logBounce`'s hand-written parameter type omitted `metadata`, so the live
 * bounce path wrote `{}` for months while the one-shot backfill CLI wrote it
 * correctly. The effect was invisible in exactly the wrong way: historical
 * charts looked right because they had been backfilled, and live ones read zero.
 *
 * Three services group by `metadata->>'receiver'` and `metadata->>'reason'`
 * (`infrastructure-alert.service.ts:82-91, 260-272, 369-372` and
 * `bounce-attribution.service.ts:97, 251-266`), so with the field empty every
 * Google and Microsoft rejection bucketed to "other providers / unknown" while
 * a third of outbound was being rejected by name.
 *
 * These pin the classifier output that has to survive the write, using real DSN
 * text from this estate's own `bounce_log`.
 */

const dsn = (
  diagnostic: string,
  fromAddress = 'mailer-daemon@googlemail.com',
) => ({
  fromAddress,
  subject: 'Delivery Status Notification (Failure)',
  bodyText: [
    'Delivery to the following recipient failed permanently:',
    '',
    '     lead@example.com',
    '',
    'Technical details of permanent failure:',
    '',
    'Final-Recipient: rfc822; lead@example.com',
    'Action: failed',
    `Diagnostic-Code: smtp; ${diagnostic}`,
  ].join('\n'),
})

describe('bounce metadata — the fields that must reach bounce_log', () => {
  it('attributes the Gmail IP-reputation rejection to the IP, not the domain', () => {
    // 8,837 of 10,345 soft bounces in 14 days were this exact message.
    const parsed = parseBounce(
      dsn(
        '550-5.7.1 [46.224.61.102 12] Gmail has detected that this message is ' +
          'likely 550-5.7.1 unsolicited mail.',
      ),
    )

    expect(parsed.receiver).toBe('Google')
    expect(parsed.reason).toBe('spam_block')
    // Code 12 is Gmail blaming the sending IP. This is the field that says
    // rotate the IP rather than replace the domain.
    expect(parsed.receiverCode).toBe('12')
    expect(parsed.reputationScope).toBe('ip')
  })

  it('distinguishes the domain-reputation rejection from the IP one', () => {
    // Code 19 is the same shape of message blaming the domain instead — 401 of
    // the 14-day bounces. Reading it as an IP problem would send someone to
    // rotate infrastructure that was not the cause.
    const parsed = parseBounce(
      dsn(
        '550-5.7.1 [46.224.61.102 19] Gmail has detected that this message is ' +
          'likely 550-5.7.1 suspicious due to the very low reputation of the ' +
          'sending domain.',
      ),
    )

    expect(parsed.receiverCode).toBe('19')
    expect(parsed.reputationScope).toBe('domain')
  })

  it('identifies Microsoft as the receiver', () => {
    const parsed = parseBounce(
      dsn(
        '550 5.7.133 RESOLVER.RST.SenderNotAuthenticatedForGroup; ' +
          'authentication required. Delivery restriction check failed.',
        'postmaster@outlook.com',
      ),
    )

    expect(parsed.receiver).toBe('Microsoft')
  })

  it('treats a dead address as hard and a spam block as soft', () => {
    const dead = parseBounce(
      dsn(
        '550-5.1.1 The email account that you tried to reach does not exist.',
      ),
    )
    const blocked = parseBounce(
      dsn(
        '550-5.7.1 [46.224.61.102 12] Gmail has detected that this message is ' +
          'likely 550-5.7.1 unsolicited mail.',
      ),
    )

    // A dead address burns the recipient; a spam block must not, or a
    // reputation problem would silently destroy the list.
    expect(dead.bounceType).toBe('hard')
    expect(dead.reason).toBe('bad_address')
    expect(blocked.bounceType).toBe('soft')
    expect(blocked.reason).toBe('spam_block')
  })

  it('extracts the recipient so the bounce can be attributed', () => {
    const parsed = parseBounce(dsn('550 5.1.1 user unknown'))
    expect(parsed.recipientEmail).toBe('lead@example.com')
  })

  it('does not treat an ordinary reply as a bounce', () => {
    // Detection is `isBounceMessage`; `parseBounce` assumes it already passed.
    // The conservative detector is what stops a quoted DSN in a human reply
    // from being counted as a rejection.
    expect(
      isBounceMessage({
        fromAddress: 'prospect@acme.com',
        subject: 'Re: Quick question',
        bodyText: 'Thanks for reaching out — not a fit right now.',
      }),
    ).toBe(false)
  })

  it('detects a real DSN', () => {
    expect(isBounceMessage(dsn('550 5.1.1 user unknown'))).toBe(true)
  })
})

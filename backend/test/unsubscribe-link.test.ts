import { describe, it, expect } from 'vitest'
import {
  createUnsubscribeToken,
  verifyUnsubscribeToken,
  buildUnsubscribeHeaders,
} from '@/services/unsubscribe-link.service'

/**
 * The unsubscribe endpoint is unauthenticated, so the token is the only thing
 * standing between a stranger and suppressing arbitrary addresses on someone
 * else's account. These cover forgery and tampering, not just the happy path.
 */
describe('unsubscribe tokens', () => {
  const subject = {
    organizationId: 'org_123',
    email: 'Recipient@Example.com',
    campaignId: 'camp_456',
  }

  it('round-trips and normalises the address', () => {
    const token = createUnsubscribeToken(subject)
    expect(verifyUnsubscribeToken(token)).toEqual({
      organizationId: 'org_123',
      email: 'recipient@example.com',
      campaignId: 'camp_456',
    })
  })

  it('works without a campaign', () => {
    const token = createUnsubscribeToken({
      organizationId: 'org_123',
      email: 'a@b.com',
    })
    expect(verifyUnsubscribeToken(token)?.campaignId).toBeUndefined()
  })

  it('rejects a tampered payload', () => {
    const token = createUnsubscribeToken(subject)
    const [, signature] = token.split('.')
    const forged = Buffer.from(
      JSON.stringify({ o: 'org_other', e: 'victim@example.com', c: null }),
    ).toString('base64url')

    expect(verifyUnsubscribeToken(`${forged}.${signature}`)).toBeNull()
  })

  it('rejects a forged signature', () => {
    const [payload] = createUnsubscribeToken(subject).split('.')
    expect(verifyUnsubscribeToken(`${payload}.not-a-real-signature`)).toBeNull()
  })

  it('rejects malformed input without throwing', () => {
    for (const bad of ['', '.', 'nodot', 'a.b.c', '!!!.???']) {
      expect(verifyUnsubscribeToken(bad)).toBeNull()
    }
  })
})

describe('unsubscribe headers', () => {
  it('emits both RFC 8058 headers on the sending domain', () => {
    const headers = buildUnsubscribeHeaders({
      organizationId: 'org_123',
      recipientEmail: 'lead@prospect.com',
      sendingDomain: 'usemortonstreet.com',
    })

    expect(headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click')

    const url = headers['List-Unsubscribe'].slice(1, -1)
    expect(url.startsWith('https://usemortonstreet.com/u/')).toBe(true)

    // The link must carry a token that actually validates.
    const token = url.split('/u/')[1]
    expect(verifyUnsubscribeToken(token)?.email).toBe('lead@prospect.com')
  })
})

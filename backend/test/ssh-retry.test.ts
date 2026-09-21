import { describe, it, expect } from 'vitest'
import { isRetryableSshError } from '@/integrations/ssh.integration'

/**
 * Which SSH failures are worth another attempt.
 *
 * Taken from a live 77-domain rotation: six domains failed, and three of them
 * were a single ECONNRESET against a host that was reachable both before and
 * after. One dropped packet should not cost a domain its DNS provisioning.
 *
 * The predicate is deliberately narrow, and the two exclusions matter more
 * than the inclusions.
 */
describe('isRetryableSshError', () => {
  it('retries a transient connection reset', () => {
    const error = Object.assign(new Error('read ECONNRESET'), {
      code: 'ECONNRESET',
    })
    expect(isRetryableSshError(error)).toBe(true)
  })

  it('retries the other connection-level failures', () => {
    for (const code of ['ETIMEDOUT', 'ECONNREFUSED', 'EHOSTUNREACH', 'EPIPE']) {
      expect(
        isRetryableSshError(Object.assign(new Error(code), { code })),
      ).toBe(true)
    }
  })

  it('recognises a reset reported only in the message', () => {
    // ssh2 does not always attach a `code`.
    expect(isRetryableSshError(new Error('read ECONNRESET'))).toBe(true)
  })

  it('retries a handshake timeout, which happens before any command runs', () => {
    expect(
      isRetryableSshError(new Error('Timed out while waiting for handshake')),
    ).toBe(true)
  })

  it('never retries an authentication failure', () => {
    // This is the important one. These hosts run an sshd fail2ban jail that
    // bans after five attempts in ten minutes. Retrying a failed auth would
    // turn one misconfigured key into a one-hour outage across every later
    // domain in the run — which is precisely how the DNS hosts became
    // unreachable earlier in this migration.
    expect(
      isRetryableSshError(
        new Error('All configured authentication methods failed'),
      ),
    ).toBe(false)
    expect(isRetryableSshError(new Error('Authentication failure'))).toBe(false)
  })

  it('never retries a command timeout', () => {
    // The timeout fires only after the command was accepted and is running, so
    // re-issuing it would run a remote command a second time while the first
    // may still be executing. The provisioning commands are written to be
    // idempotent, but "probably idempotent" is not a good enough reason to
    // double-apply a change to a live mail server.
    expect(
      isRetryableSshError(
        new Error('SSH command timed out after 120000ms on 1.2.3.4: postconf'),
      ),
    ).toBe(false)
  })

  it('does not retry an unrecognised error', () => {
    expect(isRetryableSshError(new Error('something else entirely'))).toBe(
      false,
    )
    expect(isRetryableSshError(null)).toBe(false)
    expect(isRetryableSshError(undefined)).toBe(false)
  })
})

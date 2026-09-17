import { describe, it, expect } from 'vitest'

/**
 * The rules that keep delegation reversible.
 *
 * Delegation is the first step of the DNS migration that the internet sees. It
 * cannot be undone by deleting something — the only way back is knowing what
 * the nameservers were before, which a registrar does not remember. These pin
 * the decisions that protect that.
 */

/** Mirrors sameSet in dns-delegation.service. */
const sameSet = (a: string[], b: string[]) => {
  const norm = (v: string[]) =>
    [...new Set(v.map((x) => x.toLowerCase().replace(/\.$/, '')))].sort()
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b))
}

describe('already-delegated detection', () => {
  it('ignores trailing dots', () => {
    expect(sameSet(['ns1.x.com.'], ['ns1.x.com'])).toBe(true)
  })

  it('ignores case', () => {
    expect(sameSet(['NS1.X.com'], ['ns1.x.com'])).toBe(true)
  })

  it('ignores order', () => {
    expect(sameSet(['ns2.x.com', 'ns1.x.com'], ['ns1.x.com', 'ns2.x.com'])).toBe(
      true,
    )
  })

  it('still detects a real difference', () => {
    // The old pair vs the new pair. Treating these as equal would skip every
    // domain and report a migration that never happened.
    expect(
      sameSet(
        ['ns1.revcenter31.smtpinfra.com', 'ns2.revcenter31.smtpinfra.com'],
        ['ns1.smtpinfra.com', 'ns2.smtpinfra.com'],
      ),
    ).toBe(false)
  })

  it('does not treat a partial overlap as equal', () => {
    expect(
      sameSet(['ns1.x.com', 'ns2.x.com'], ['ns1.x.com', 'ns3.x.com']),
    ).toBe(false)
  })
})

/** Mirrors the rollback precondition in rollbackDelegation. */
const canRollback = (previous: string[]) => previous.filter(Boolean).length >= 2

describe('rollback preconditions', () => {
  it('refuses with nothing recorded', () => {
    expect(canRollback([])).toBe(false)
  })

  it('refuses with only one nameserver', () => {
    // Delegating to a single nameserver is not a valid state to restore to.
    expect(canRollback(['ns1.old.com'])).toBe(false)
  })

  it('refuses when the recorded list is empty strings', () => {
    expect(canRollback(['', ''])).toBe(false)
  })

  it('permits with a real recorded pair', () => {
    expect(canRollback(['ns1.old.com', 'ns2.old.com'])).toBe(true)
  })
})

/** Mirrors the readiness gate in delegateBatch. */
const shouldDelegate = (zoneMatches: boolean, liveNsResolved: boolean) =>
  zoneMatches && liveNsResolved

describe('delegation readiness gate', () => {
  it('refuses a domain whose zone was never mirrored', () => {
    // Delegating here points the domain at nameservers that answer REFUSED,
    // taking it off the internet entirely — worse than the mail problem.
    expect(shouldDelegate(false, true)).toBe(false)
  })

  it('refuses a domain whose current nameserver cannot be resolved', () => {
    expect(shouldDelegate(true, false)).toBe(false)
  })

  it('permits only a fully verified zone', () => {
    expect(shouldDelegate(true, true)).toBe(true)
  })
})

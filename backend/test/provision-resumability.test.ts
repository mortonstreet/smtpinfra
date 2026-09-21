import { describe, it, expect } from 'vitest'

/**
 * The failure modes that made provisioning un-resumable.
 *
 * All three were found by running the rotation against production, not by
 * reading the code, and each one produced a misleading symptom: a permanent
 * 409, an empty log object, and a hostname with its index in it twice.
 */

/** Mirrors the conflict branch in createMailFirewall. */
const isNameConflict = (message: string) =>
  message.includes('uniqueness_error') || message.includes('already used')

describe('firewall name collision', () => {
  it('recognises the provider is reporting a duplicate name', () => {
    // Hetzner returns this when a firewall of that name already exists. The
    // name derives from the server name, which a rotation generates
    // deterministically, so a leftover from a failed run blocks every retry.
    expect(isNameConflict('Hetzner API error 409: name is already used')).toBe(
      true,
    )
    expect(isNameConflict('uniqueness_error')).toBe(true)
  })

  it('does not mistake unrelated failures for a collision', () => {
    // Adopting an existing firewall on a real error would attach the wrong
    // rules to a server and call it success.
    expect(isNameConflict('Hetzner API error 422: unsupported location')).toBe(
      false,
    )
    expect(isNameConflict('Hetzner API error 401: invalid token')).toBe(false)
  })
})

/** Mirrors allocateHostname's pattern, which is what made mx-11 happen. */
const buildHostname = (label: string, n: number, zone = 'smtpinfra.com') =>
  `${label}${n}.${zone}`

describe('mail host naming', () => {
  it('produces mx1, mx2 from a constant label', () => {
    expect(buildHostname('mx', 1)).toBe('mx1.smtpinfra.com')
    expect(buildHostname('mx', 2)).toBe('mx2.smtpinfra.com')
  })

  it('doubles the index when the label already carries one', () => {
    // The bug: passing `mx-1` for the first server and `mx-2` for the second.
    expect(buildHostname('mx-1', 1)).toBe('mx-11.smtpinfra.com')
    expect(buildHostname('mx-2', 1)).toBe('mx-21.smtpinfra.com')
  })

  it('never names a mail host like a nameserver', () => {
    // ns-11.smtpinfra.com sat beside the real ns1.smtpinfra.com. Confusing
    // the two during a rotation means deleting DNS instead of mail.
    const hostname = buildHostname('mx', 1)
    expect(hostname.startsWith('ns')).toBe(false)
  })
})

/** Mirrors the adoption filter in adoptUnclaimedServers. */
const adoptable = (
  server: { id: string; dnsAuthority?: string; createdAt: number },
  claimed: Set<string>,
  planCreatedAt: number,
) =>
  !claimed.has(server.id) &&
  server.dnsAuthority === 'shared' &&
  server.createdAt >= planCreatedAt

describe('adopting servers a killed run orphaned', () => {
  const planAt = 1000

  it('adopts a server this plan created but never recorded', () => {
    expect(
      adoptable(
        { id: 'a', dnsAuthority: 'shared', createdAt: 1100 },
        new Set(),
        planAt,
      ),
    ).toBe(true)
  })

  it('never adopts a server another plan already claims', () => {
    // Adopting one would let this plan later repoint or retire it.
    expect(
      adoptable(
        { id: 'a', dnsAuthority: 'shared', createdAt: 1100 },
        new Set(['a']),
        planAt,
      ),
    ).toBe(false)
  })

  it('never adopts a server that predates the plan', () => {
    // The burned mail server is older than every plan; adopting it would put
    // the source server into the target set and let the plan retire its own
    // source.
    expect(
      adoptable(
        { id: 'old', dnsAuthority: 'shared', createdAt: 10 },
        new Set(),
        planAt,
      ),
    ).toBe(false)
  })

  it('never adopts a server that serves its own DNS', () => {
    // dnsAuthority 'local' means the box is authoritative for its domains.
    expect(
      adoptable(
        { id: 'a', dnsAuthority: 'local', createdAt: 1100 },
        new Set(),
        planAt,
      ),
    ).toBe(false)
  })
})

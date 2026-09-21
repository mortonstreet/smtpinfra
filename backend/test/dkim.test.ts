import { describe, it, expect } from 'vitest'
import { generateKeyPairSync, createPublicKey } from 'node:crypto'
import { extractDkimPublicKey } from '@/lib/dkim'
import { dkimRecord, txtRecord } from '@/integrations/powerdns.integration'
import {
  describeDkimMismatch,
  isIpv4Literal,
} from '@/services/dns-provision.service'

/**
 * Regression cover for the DKIM truncation that made every signature on 90
 * live domains unverifiable for five weeks.
 *
 * Two independent bugs had to line up:
 *   1. the genkey parser collapsed the 255-byte chunk boundary to a space and
 *      stopped the `p=` match there;
 *   2. the TXT builder emitted one quoted string, so PowerDNS truncated
 *      anything over 255 bytes.
 *
 * Both are covered here, at the boundary that actually broke.
 */

const realKey = (bits: 1024 | 2048): string =>
  generateKeyPairSync('rsa', {
    modulusLength: bits,
    // `as const` so TS resolves the DER overload, which is what returns a
    // Buffer. Without it the union collapses and the call matches 'x448'.
    publicKeyEncoding: { type: 'spki' as const, format: 'der' as const },
    privateKeyEncoding: { type: 'pkcs8' as const, format: 'der' as const },
  }).publicKey.toString('base64')

/** Reproduce opendkim-genkey's BIND output, chunked at 255 bytes like the real tool. */
const genkeyOutput = (key: string, selector = 'default'): string => {
  const full = `v=DKIM1; h=sha256; k=rsa; p=${key}`
  const chunks: string[] = []
  for (let i = 0; i < full.length; i += 255) chunks.push(full.slice(i, i + 255))
  return `${selector}._domainkey\tIN\tTXT\t( ${chunks
    .map((c) => `"${c}"`)
    .join('\n\t  ')} )  ; ----- DKIM key ${selector} for example.com\n`
}

const parses = (key: string): boolean => {
  try {
    createPublicKey({
      key: `-----BEGIN PUBLIC KEY-----\n${key.replace(/(.{64})/g, '$1\n')}\n-----END PUBLIC KEY-----\n`,
      format: 'pem',
      type: 'spki',
    })
    return true
  } catch {
    return false
  }
}

describe('extractDkimPublicKey', () => {
  it('reassembles a 2048-bit key split across TXT chunks', () => {
    const key = realKey(2048)
    expect(key.length).toBeGreaterThan(255) // the condition that triggered the bug

    const extracted = extractDkimPublicKey(genkeyOutput(key))

    expect(extracted).toBe(key)
    expect(extracted?.endsWith('IDAQAB')).toBe(true)
    expect(parses(extracted!)).toBe(true)
  })

  it('still handles a 1024-bit key that fits in one chunk', () => {
    const key = realKey(1024)
    expect(extractDkimPublicKey(genkeyOutput(key))).toBe(key)
  })

  it('refuses to return a truncated key rather than publishing it', () => {
    const key = realKey(2048)
    const truncated = `default._domainkey IN TXT ( "v=DKIM1; k=rsa; p=${key.slice(0, 250)}" )\n`

    expect(extractDkimPublicKey(truncated)).toBeNull()
  })

  it('does not splice the trailing comment into the key', () => {
    const key = realKey(2048)
    const withComment = genkeyOutput(key).replace(
      '; ----- DKIM key default for example.com',
      '; ----- DKIM key default for example.com AAAABBBBCCCC',
    )

    expect(extractDkimPublicKey(withComment)).toBe(key)
  })

  it('returns null when there is no p= tag', () => {
    expect(
      extractDkimPublicKey('default._domainkey IN TXT ( "v=DKIM1; k=rsa;" )'),
    ).toBeNull()
  })
})

describe('txtRecord chunking', () => {
  it('splits values over 255 bytes into multiple quoted strings', () => {
    const key = realKey(2048)
    const content = dkimRecord('example.com', key).records[0].content
    const chunks = content.match(/"(?:[^"\\]|\\.)*"/g) ?? []

    expect(chunks.length).toBeGreaterThan(1)
    // Every character-string must respect the RFC 1035 255-byte limit.
    for (const chunk of chunks) {
      expect(Buffer.byteLength(chunk.slice(1, -1), 'utf8')).toBeLessThanOrEqual(
        255,
      )
    }
    // A resolver concatenates them with nothing in between.
    expect(chunks.map((c) => c.slice(1, -1)).join('')).toBe(
      `v=DKIM1; h=sha256; k=rsa; p=${key}`,
    )
  })

  it('leaves short values as a single quoted string', () => {
    expect(
      txtRecord('example.com', 'v=spf1 ip4:1.2.3.4 -all').records[0].content,
    ).toBe('"v=spf1 ip4:1.2.3.4 -all"')
  })

  it('round-trips a value sitting exactly on the 255-byte boundary', () => {
    const value = 'a'.repeat(255)
    const chunks =
      txtRecord('example.com', value).records[0].content.match(
        /"(?:[^"\\]|\\.)*"/g,
      ) ?? []

    expect(chunks).toHaveLength(1)
    expect(chunks[0]?.slice(1, -1)).toBe(value)
  })
})

// ===========================================================================
// Publish verification: which fault a mismatch actually is, and who to ask
// ===========================================================================

describe('describeDkimMismatch', () => {
  it('rules out truncation when the lengths are equal', () => {
    // Truncation at the 255-byte TXT boundary shortens the key. Equal lengths
    // therefore mean a *different* key — a stale record — and saying
    // "truncated" sends people to a bug that was already fixed.
    // `revcenterhq.com` and `revcenteros.com` both failed a rotation this way,
    // reported as "served 392, expected 392 … most likely truncated".
    const message = describeDkimMismatch('A'.repeat(392), 'B'.repeat(392))
    expect(message).toMatch(/different key/)
    // It may mention truncation to rule it out; what it must not do is blame it.
    expect(message).not.toMatch(/most likely truncated/)
  })

  it('calls a short key truncation', () => {
    const message = describeDkimMismatch('A'.repeat(216), 'B'.repeat(392))
    expect(message).toMatch(/truncated at the 255-byte/)
  })
})

describe('isIpv4Literal', () => {
  it('recognises an address, which needs no lookup', () => {
    expect(isIpv4Literal('168.119.56.69')).toBe(true)
    expect(isIpv4Literal(' 167.233.156.150 ')).toBe(true)
  })

  it('rejects a hostname', () => {
    // This is the case that broke the guardrail: `ns1.smtpinfra.com` has no A
    // record anywhere — the domains delegate to `ns1.revcenter31.smtpinfra.com`
    // — so resolving it returned nothing, `setServers` was skipped, and a
    // function documented as querying the authoritative servers quietly asked
    // a public recursive cache instead, on every run.
    expect(isIpv4Literal('ns1.smtpinfra.com')).toBe(false)
    expect(isIpv4Literal('ns1.revcenter31.smtpinfra.com')).toBe(false)
  })
})

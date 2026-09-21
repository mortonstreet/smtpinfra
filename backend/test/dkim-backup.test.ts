import { describe, it, expect } from 'vitest'
import { generateKeyPairSync } from 'node:crypto'
import {
  buildRestoreCommands,
  extractPrivateKeyPem,
  keyPairMatches,
  normalizePublicKey,
  planBackups,
  publicKeyFromPrivate,
  verifyBackup,
  type DomainKeyState,
} from '@/services/dkim-backup.service'

/** A real 2048-bit pair, as opendkim-genkey would produce. */
function realPair() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki' as const, format: 'der' as const },
    privateKeyEncoding: { type: 'pkcs8' as const, format: 'pem' as const },
  })
  return {
    publicKey: publicKey.toString('base64'),
    privateKeyPem: privateKey.toString(),
  }
}

describe('publicKeyFromPrivate', () => {
  it('derives the published public key from the private one', () => {
    // The check that makes a backup worth having. Without it a key that does
    // not match DNS sits in the table looking like insurance, and a restore
    // produces signatures that fail at every receiver — the same silent,
    // estate-wide failure as the truncation incident, arriving at the worst
    // possible moment.
    const pair = realPair()
    expect(publicKeyFromPrivate(pair.privateKeyPem)).toBe(pair.publicKey)
  })

  it('throws on something that is not a key', () => {
    expect(() => publicKeyFromPrivate('not a key')).toThrow()
  })
})

describe('normalizePublicKey', () => {
  it('reassembles a key split across TXT character-strings', () => {
    // A 2048-bit key exceeds the 255-byte TXT limit, so DNS returns it in
    // quoted chunks. Comparing without normalising reports a mismatch on every
    // well-formed key.
    const pair = realPair()
    const half = Math.floor(pair.publicKey.length / 2)
    const chunked = `"v=DKIM1; h=sha256; k=rsa; " "p=${pair.publicKey.slice(0, half)}" "${pair.publicKey.slice(half)}"`
    expect(normalizePublicKey(chunked)).toBe(pair.publicKey)
  })

  it('accepts a bare key with no tags', () => {
    const pair = realPair()
    expect(normalizePublicKey(pair.publicKey)).toBe(pair.publicKey)
  })

  it('strips embedded whitespace', () => {
    expect(normalizePublicKey('p=AB CD\nEF')).toBe('ABCDEF')
  })
})

describe('keyPairMatches', () => {
  it('accepts a matching pair, however DNS formatted it', () => {
    const pair = realPair()
    expect(keyPairMatches(pair.privateKeyPem, pair.publicKey)).toBe(true)
    expect(
      keyPairMatches(pair.privateKeyPem, `v=DKIM1; k=rsa; p=${pair.publicKey}`),
    ).toBe(true)
  })

  it('rejects a key belonging to a different domain', () => {
    // Two keys generated seconds apart are indistinguishable by length —
    // both 392 base64 characters — so length is not a check.
    const a = realPair()
    const b = realPair()
    expect(a.publicKey.length).toBe(b.publicKey.length)
    expect(keyPairMatches(a.privateKeyPem, b.publicKey)).toBe(false)
  })

  it('returns false rather than throwing on junk', () => {
    expect(keyPairMatches('garbage', 'garbage')).toBe(false)
  })
})

describe('extractPrivateKeyPem', () => {
  it('pulls the PEM out of surrounding shell noise', () => {
    const pair = realPair()
    const raw = `sudo: unable to resolve host\n${pair.privateKeyPem}\n`
    expect(extractPrivateKeyPem(raw)).toBe(pair.privateKeyPem.trim())
  })

  it('handles the RSA PRIVATE KEY header older openssl writes', () => {
    const raw =
      '-----BEGIN RSA PRIVATE KEY-----\nMIIBOgIB\n-----END RSA PRIVATE KEY-----'
    expect(extractPrivateKeyPem(raw)).toBe(raw)
  })

  it('returns null when the file was missing, rather than throwing', () => {
    // An absent key on one domain must not abort a sweep across ninety.
    expect(extractPrivateKeyPem('cat: No such file or directory')).toBeNull()
  })
})

describe('planBackups', () => {
  const base: DomainKeyState = {
    domainId: 'd1',
    domain: 'example.com',
    selector: 'default',
    publishedPublicKey: 'AAA',
    serverId: 's1',
    backedUp: false,
  }

  it('backs up a domain with no backup yet', () => {
    expect(planBackups([base])[0]).toMatchObject({ kind: 'backup' })
  })

  it('skips one already backed up under the same selector', () => {
    // A key is immutable under a given selector — rotation introduces a new
    // selector rather than replacing the key in place — so re-reading it is an
    // SSH round trip per domain for no change.
    const action = planBackups([{ ...base, backedUp: true }])[0]
    expect(action.kind).toBe('skip')
    expect(action.reason).toMatch(/already backed up/)
  })

  it('skips a domain that was never DKIM-provisioned', () => {
    const action = planBackups([{ ...base, selector: '' }])[0]
    expect(action.kind).toBe('skip')
    expect(action.reason).toMatch(/never DKIM-provisioned/)
  })

  it('skips a domain with no server to read from', () => {
    const action = planBackups([{ ...base, serverId: null }])[0]
    expect(action.kind).toBe('skip')
    expect(action.reason).toMatch(/no server/)
  })
})

describe('verifyBackup', () => {
  it('confirms a good backup', () => {
    const pair = realPair()
    expect(verifyBackup(pair.privateKeyPem, pair.publicKey)).toEqual({
      status: 'ok',
    })
  })

  it('reports a mismatch with both values, so it can be diagnosed', () => {
    const a = realPair()
    const b = realPair()
    const outcome = verifyBackup(a.privateKeyPem, b.publicKey)
    expect(outcome.status).toBe('mismatch')
    if (outcome.status === 'mismatch') {
      expect(outcome.derived).not.toBe(outcome.published)
    }
  })

  it('separates unreadable from mismatched', () => {
    // A key we could not parse says nothing about whether the backup is good.
    // Treating it as a mismatch raises an alarm about a key that may be fine —
    // the same conflation between "no answer" and "bad answer" that let the
    // DNSBL checks report a burned IP as clean.
    expect(verifyBackup(null, 'AAA').status).toBe('unreadable')
    expect(verifyBackup('AAA', null).status).toBe('unreadable')
    expect(verifyBackup('not-a-key', 'AAA').status).toBe('unreadable')
  })
})

describe('buildRestoreCommands', () => {
  const pair = realPair()
  const plan = buildRestoreCommands(
    'example.com',
    'default',
    pair.privateKeyPem,
    pair.publicKey,
  )

  it('creates the key with restrictive permissions before writing content', () => {
    // Writing then chmod-ing leaves the key world-readable in between, and on
    // a mail server that is long enough.
    const install = plan.commands.findIndex(
      (c) => c.includes('install -m 0600') && c.includes('default.private'),
    )
    const write = plan.commands.findIndex((c) =>
      c.startsWith("cat > '/etc/opendkim/keys/example.com/default.private'"),
    )
    expect(install).toBeGreaterThanOrEqual(0)
    expect(write).toBeGreaterThan(install)
  })

  it('owns the key as opendkim', () => {
    expect(
      plan.commands.some((c) => c.includes('-o opendkim -g opendkim')),
    ).toBe(true)
  })

  it('registers the domain in both tables idempotently', () => {
    const signing = plan.commands.find((c) => c.includes('signing.table'))
    const keyTable = plan.commands.find((c) => c.includes('key.table'))
    expect(signing).toMatch(/grep -qxF/)
    expect(keyTable).toMatch(/grep -qxF/)
  })

  it('does not reload OpenDKIM', () => {
    // A restore across many domains should reload once at the end, not once
    // per domain. Leaving that to the caller keeps this free of ordering
    // assumptions.
    expect(plan.commands.some((c) => /systemctl|service /.test(c))).toBe(false)
  })

  it('writes the published record alongside the key', () => {
    const txt = plan.commands.find((c) => c.includes('default.txt'))
    expect(txt).toBeDefined()
  })
})

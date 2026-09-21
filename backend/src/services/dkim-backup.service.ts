/**
 * DKIM key backup and restore — pure logic.
 *
 * The database stored `domain.dkimSelector` and nothing else. The private key
 * lived only at `/etc/opendkim/keys/<domain>/<selector>.private` on whichever
 * host provisioned it, so losing that host lost every domain's signing
 * identity. A DKIM private key cannot be derived from the published public
 * one, which makes that unrecoverable: the only way back is to regenerate
 * every key, republish DNS for every domain, and wait out the TTL while every
 * in-flight message fails verification at every receiver.
 *
 * On an estate that has already had DKIM broken once — 90 domains signing with
 * truncated keys for five weeks — that is not a recovery plan.
 *
 * No I/O here; `dkim-backup.deps.ts` does the SSH, the encryption and the
 * database.
 */

import { createPublicKey, createPrivateKey } from 'node:crypto'

// ============================================
// Key material
// ============================================

export interface KeyPair {
  domain: string
  selector: string
  /** Base64 SPKI, as it appears in the `p=` tag of the DNS record. */
  publicKey: string
  /** PEM, as `opendkim-genkey` writes it. */
  privateKeyPem: string
}

export class KeyMismatchError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'KeyMismatchError'
  }
}

/**
 * Derive the base64 SPKI public key from a private key PEM.
 *
 * This is what makes a backup trustworthy. Storing a private key without
 * checking it against the published record would let a key that does not match
 * DNS sit in the table looking like insurance, and a restore from it would
 * produce signatures that fail at every receiver — the same silent, estate-wide
 * failure as the truncation incident, arriving at the worst possible moment.
 */
export function publicKeyFromPrivate(privateKeyPem: string): string {
  const key = createPrivateKey(privateKeyPem)
  const der = createPublicKey(key).export({ type: 'spki', format: 'der' })
  return der.toString('base64')
}

/** Whether a private key produces the public key DNS publishes. */
export function keyPairMatches(
  privateKeyPem: string,
  publishedPublicKey: string,
): boolean {
  try {
    return (
      publicKeyFromPrivate(privateKeyPem) ===
      normalizePublicKey(publishedPublicKey)
    )
  } catch {
    return false
  }
}

/**
 * Strip whitespace and any DNS record wrapping from a `p=` value.
 *
 * A key read back from a TXT record arrives split across 255-byte
 * character-strings and may carry the surrounding tags. Comparing without
 * normalising reports a mismatch on every well-formed key.
 */
export function normalizePublicKey(value: string): string {
  const withoutTags = value.includes('p=')
    ? (value.match(/p=([A-Za-z0-9+/=\s"]+)/)?.[1] ?? value)
    : value
  return withoutTags.replace(/["\s]/g, '')
}

/**
 * Extract the PEM body from whatever `cat` returned.
 *
 * Returns null rather than throwing when the file was missing or unreadable —
 * an absent key on one domain must not abort a sweep across ninety.
 */
export function extractPrivateKeyPem(raw: string): string | null {
  const match = raw.match(
    /-----BEGIN (?:RSA )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA )?PRIVATE KEY-----/,
  )
  return match ? match[0].trim() : null
}

// ============================================
// Planning
// ============================================

export interface DomainKeyState {
  domainId: string
  domain: string
  selector: string
  /** The public key currently published in DNS, if known. */
  publishedPublicKey: string | null
  serverId: string | null
  /** Whether a backup already exists for this (domain, selector). */
  backedUp: boolean
}

export type BackupAction =
  | { kind: 'backup'; domain: string; selector: string; reason: string }
  | { kind: 'skip'; domain: string; selector: string; reason: string }

/**
 * Decide what to back up.
 *
 * A domain already backed up under the same selector is skipped: the key is
 * immutable under a given selector, and rotation introduces a new selector
 * rather than replacing a key in place. Re-reading it would be an SSH round
 * trip per domain for no change.
 */
export function planBackups(states: DomainKeyState[]): BackupAction[] {
  return states.map((state) => {
    if (!state.selector) {
      return {
        kind: 'skip',
        domain: state.domain,
        selector: '',
        reason: 'no selector recorded — the domain was never DKIM-provisioned',
      }
    }
    if (!state.serverId) {
      return {
        kind: 'skip',
        domain: state.domain,
        selector: state.selector,
        reason: 'no server to read the key from',
      }
    }
    if (state.backedUp) {
      return {
        kind: 'skip',
        domain: state.domain,
        selector: state.selector,
        reason: 'already backed up under this selector',
      }
    }
    return {
      kind: 'backup',
      domain: state.domain,
      selector: state.selector,
      reason: 'no backup exists',
    }
  })
}

// ============================================
// Verification
// ============================================

export type VerifyOutcome =
  | { status: 'ok' }
  | { status: 'mismatch'; derived: string; published: string }
  | { status: 'unreadable'; detail: string }

/**
 * Check a backed-up key against what DNS publishes.
 *
 * `unreadable` is deliberately distinct from `mismatch`. A key we could not
 * parse tells us nothing about whether the backup is good, and treating it as
 * a mismatch would raise an alarm about a key that may be perfectly fine —
 * the same conflation between "no answer" and "bad answer" that made the
 * DNSBL checks report a burned IP as clean.
 */
export function verifyBackup(
  privateKeyPem: string | null,
  publishedPublicKey: string | null,
): VerifyOutcome {
  if (!privateKeyPem) {
    return { status: 'unreadable', detail: 'no private key stored' }
  }
  if (!publishedPublicKey) {
    return {
      status: 'unreadable',
      detail: 'no published key to compare against',
    }
  }

  let derived: string
  try {
    derived = publicKeyFromPrivate(privateKeyPem)
  } catch (error) {
    return {
      status: 'unreadable',
      detail: error instanceof Error ? error.message : String(error),
    }
  }

  const published = normalizePublicKey(publishedPublicKey)
  return derived === published
    ? { status: 'ok' }
    : { status: 'mismatch', derived, published }
}

// ============================================
// Restore
// ============================================

export interface RestorePlan {
  domain: string
  selector: string
  /** Commands to run on the target host, in order. */
  commands: string[]
}

/**
 * Commands that put a key back on a host.
 *
 * Writes the private key with `install -m 0600` before the content goes
 * anywhere, rather than writing then chmod-ing: between those two steps the
 * key is world-readable, and on a mail server that is long enough.
 *
 * Does not reload OpenDKIM. A restore across many domains should reload once
 * at the end, not once per domain, and making that the caller's decision keeps
 * this function free of ordering assumptions.
 */
export function buildRestoreCommands(
  domain: string,
  selector: string,
  privateKeyPem: string,
  publicKey: string,
): RestorePlan {
  const dir = `/etc/opendkim/keys/${domain}`
  const keyPath = `${dir}/${selector}.private`
  const txtPath = `${dir}/${selector}.txt`
  const record = `${selector}._domainkey\tIN\tTXT\t( "v=DKIM1; h=sha256; k=rsa; " "p=${publicKey}" )`

  return {
    domain,
    selector,
    commands: [
      `install -d -m 0750 -o opendkim -g opendkim '${dir}'`,
      `install -m 0600 -o opendkim -g opendkim /dev/null '${keyPath}'`,
      `cat > '${keyPath}' <<'SMTPINFRA_DKIM_KEY'\n${privateKeyPem}\nSMTPINFRA_DKIM_KEY`,
      `install -m 0644 -o opendkim -g opendkim /dev/null '${txtPath}'`,
      `cat > '${txtPath}' <<'SMTPINFRA_DKIM_TXT'\n${record}\nSMTPINFRA_DKIM_TXT`,
      `grep -qxF '${domain} ${selector}._domainkey.${domain}' /etc/opendkim/signing.table || echo '${domain} ${selector}._domainkey.${domain}' >> /etc/opendkim/signing.table`,
      `grep -qxF '${selector}._domainkey.${domain} ${domain}:${selector}:${keyPath}' /etc/opendkim/key.table || echo '${selector}._domainkey.${domain} ${domain}:${selector}:${keyPath}' >> /etc/opendkim/key.table`,
    ],
  }
}

/**
 * Pure DKIM key helpers.
 *
 * Deliberately dependency-free: these are the functions that silently
 * published unusable keys on 90 live domains, so they need to be unit-testable
 * without dragging in config, the database or SSH.
 */
import { createPublicKey } from 'node:crypto'

/** True when the base64 blob is a usable SPKI public key. */
export function isParseableDkimKey(key: string): boolean {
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

/**
 * RSA modulus length of a DKIM public key, or null when it does not parse.
 *
 * Ed25519 keys (RFC 8463) are published as the raw 32-byte key rather than
 * SPKI, so `isParseableDkimKey` rejects them; they are recognised by length
 * instead, or a perfectly good modern key would be reported as truncated.
 */
export function dkimKeyBits(key: string, keyType = 'rsa'): number | null {
  if (keyType.toLowerCase() === 'ed25519') {
    return Buffer.from(key, 'base64').length === 32 ? 256 : null
  }
  try {
    const details = createPublicKey({
      key: `-----BEGIN PUBLIC KEY-----\n${key.replace(/(.{64})/g, '$1\n')}\n-----END PUBLIC KEY-----\n`,
      format: 'pem',
      type: 'spki',
    }).asymmetricKeyDetails
    return details?.modulusLength ?? null
  } catch {
    return null
  }
}

/**
 * Extract the public key from an opendkim-genkey .txt file.
 *
 * opendkim-genkey emits BIND zone format, and because a DNS TXT
 * character-string is capped at 255 bytes (RFC 1035 3.3.14) it splits a
 * 2048-bit key across several quoted strings:
 *
 *   default._domainkey IN TXT ( "v=DKIM1; h=sha256; k=rsa; "
 *     "p=MIIBIjANBgk...255 chars..."
 *     "...remainder...IDAQAB" )  ; ----- DKIM key default for example.com
 *
 * Adjacent strings concatenate with NOTHING between them. Stripping the quotes
 * and collapsing whitespace - the original implementation - left a space where
 * the chunk boundary had been, so `p=([A-Za-z0-9+/=]+)` matched only the first
 * chunk and every key was truncated to ~250 characters.
 *
 * Returns null rather than a key that cannot work: a truncated key is worse
 * than a missing one, because the MTA still signs and every receiver fails the
 * signature, which reads as spoofing.
 */
export function extractDkimPublicKey(txtFileContent: string): string | null {
  // Drop the trailing `; ----- DKIM key ...` comment so nothing in it can be
  // spliced into the key.
  const withoutComment = txtFileContent.replace(/;[^"\n]*$/gm, '')

  // Concatenate the quoted character-strings directly, as a resolver would.
  const chunks = withoutComment.match(/"((?:[^"\\]|\\.)*)"/g)
  const assembled = chunks
    ? chunks.map((c) => c.slice(1, -1)).join('')
    : withoutComment.replace(/[()]/g, '')

  const key = assembled.match(/p=([A-Za-z0-9+/=]+)/)?.[1]
  if (!key || !isParseableDkimKey(key)) return null

  return key
}

/**
 * Split a TXT value into RFC 1035 character-strings.
 * Returns the chunks unquoted; callers add quoting for their DNS backend.
 */
export function chunkTxtValue(value: string, limit = 255): string[] {
  const bytes = Buffer.from(value, 'utf8')
  if (bytes.length <= limit) return [value]

  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += limit) {
    chunks.push(bytes.subarray(i, i + limit).toString('utf8'))
  }
  return chunks
}

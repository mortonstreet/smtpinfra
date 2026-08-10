import { decryptSecretIfEncrypted, encryptSecretOnce } from '@/lib/secrets'

/**
 * Inbox SMTP/IMAP credentials are stored as JSON on the inbox row. Only the
 * password is sensitive — host, port and username stay readable so operators
 * can inspect and query connection settings without decrypting anything.
 *
 * Encryption happens at the repository boundary on write; decryption happens at
 * each point of use. Both directions tolerate the opposite state so encrypted
 * and legacy plaintext rows can coexist during backfill.
 */
const CREDENTIAL_PASSWORD_KEYS = ['password', 'pass'] as const

type CredentialRecord = Record<string, unknown>

const asRecord = (value: unknown): CredentialRecord | null => {
  if (value == null) return null

  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown
      return parsed && typeof parsed === 'object'
        ? (parsed as CredentialRecord)
        : null
    } catch {
      return null
    }
  }

  return typeof value === 'object' ? (value as CredentialRecord) : null
}

const mapPasswords = (
  value: unknown,
  transform: (secret: string) => string,
): unknown => {
  const record = asRecord(value)
  if (!record) return value

  let changed = false
  const next: CredentialRecord = { ...record }

  for (const key of CREDENTIAL_PASSWORD_KEYS) {
    const secret = next[key]
    if (typeof secret === 'string' && secret.length > 0) {
      const mapped = transform(secret)
      if (mapped !== secret) {
        next[key] = mapped
        changed = true
      }
    }
  }

  return changed ? next : value
}

/** Encrypt the password inside a credentials record before it is persisted. */
export const encryptInboxCredentials = (value: unknown): unknown =>
  mapPasswords(value, encryptSecretOnce)

/** Decrypt the password inside a credentials record for use. */
export const decryptInboxCredentials = (value: unknown): unknown =>
  mapPasswords(value, decryptSecretIfEncrypted)

/**
 * Decrypt the credential fields on an inbox-shaped row, leaving everything else
 * untouched. Use at the point where an inbox's credentials are consumed.
 */
export const withDecryptedCredentials = <
  T extends {
    smtpCredentials?: unknown
    imapCredentials?: unknown
  },
>(
  inbox: T,
): T => ({
  ...inbox,
  ...(inbox.smtpCredentials !== undefined
    ? { smtpCredentials: decryptInboxCredentials(inbox.smtpCredentials) }
    : {}),
  ...(inbox.imapCredentials !== undefined
    ? { imapCredentials: decryptInboxCredentials(inbox.imapCredentials) }
    : {}),
})

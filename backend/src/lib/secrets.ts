import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'crypto'

const ALGORITHM = 'aes-256-gcm'
const HEX_KEY_PATTERN = /^[a-f0-9]{64}$/i
const DEVELOPMENT_FALLBACK_KEY = 'smtpinfra-development-encryption-key'

function resolveEncryptionKey(): Buffer {
  const rawKey = process.env.ENCRYPTION_KEY?.trim()

  if (!rawKey) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'ENCRYPTION_KEY must be set in production. Generate one with `openssl rand -hex 32` and keep it stable across deploys.',
      )
    }

    return createHash('sha256').update(DEVELOPMENT_FALLBACK_KEY).digest()
  }

  if (HEX_KEY_PATTERN.test(rawKey)) {
    return Buffer.from(rawKey, 'hex')
  }

  if (Buffer.byteLength(rawKey, 'utf8') === 32) {
    return Buffer.from(rawKey, 'utf8')
  }

  return createHash('sha256').update(rawKey).digest()
}

const ENCRYPTION_KEY = resolveEncryptionKey()

export const encryptSecret = (text: string): string => {
  const iv = randomBytes(16)
  const cipher = createCipheriv(ALGORITHM, ENCRYPTION_KEY, iv)

  let encrypted = cipher.update(text, 'utf8', 'hex')
  encrypted += cipher.final('hex')

  const authTag = cipher.getAuthTag()
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`
}

export const decryptSecret = (encryptedText: string): string => {
  const parts = encryptedText.split(':')

  if (parts.length !== 3) {
    return Buffer.from(encryptedText, 'base64').toString('utf8')
  }

  const [ivHex, authTagHex, encrypted] = parts
  const iv = Buffer.from(ivHex, 'hex')
  const authTag = Buffer.from(authTagHex, 'hex')
  const decipher = createDecipheriv(ALGORITHM, ENCRYPTION_KEY, iv)
  decipher.setAuthTag(authTag)

  let decrypted = decipher.update(encrypted, 'hex', 'utf8')
  decrypted += decipher.final('utf8')

  return decrypted
}

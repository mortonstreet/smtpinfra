import 'dotenv/config'
import { db } from '@/lib/db'
import {
  encryptInboxCredentials,
  decryptInboxCredentials,
} from '@/lib/inbox-credentials'
import { isEncryptedSecret } from '@/lib/secrets'

/**
 * Backfill: encrypt inbox SMTP/IMAP passwords that are still stored in
 * plaintext. Idempotent — rows already encrypted are skipped, so this is safe
 * to re-run and safe to run while newer writes are already encrypting.
 *
 * `--decrypt` reverses the backfill. Encrypting the database before the code
 * that can decrypt it is deployed leaves running services holding ciphertext
 * they will happily use as a password, so this exists to unwind that state
 * without waiting on a release.
 *
 * Usage:
 *   pnpm --filter backend cli:encrypt-inbox-credentials -- --dry-run
 *   pnpm --filter backend cli:encrypt-inbox-credentials
 *   pnpm --filter backend cli:encrypt-inbox-credentials -- --decrypt
 */
const readPassword = (value: unknown): string | undefined => {
  if (value == null) return undefined

  let record: unknown = value
  if (typeof value === 'string') {
    try {
      record = JSON.parse(value)
    } catch {
      return undefined
    }
  }

  if (!record || typeof record !== 'object') return undefined
  const candidate =
    (record as Record<string, unknown>).password ??
    (record as Record<string, unknown>).pass
  return typeof candidate === 'string' && candidate ? candidate : undefined
}

async function main() {
  const dryRun = process.argv.includes('--dry-run')
  const decrypt = process.argv.includes('--decrypt')
  const transform = decrypt ? decryptInboxCredentials : encryptInboxCredentials

  const inboxes = await db
    .selectFrom('inbox')
    .select(['id', 'email', 'smtpCredentials', 'imapCredentials'])
    .execute()

  let changed = 0
  let alreadyCorrect = 0
  let noCredentials = 0
  const failures: Array<{ email: string; error: string }> = []

  for (const inbox of inboxes) {
    const smtpPassword = readPassword(inbox.smtpCredentials)
    const imapPassword = readPassword(inbox.imapCredentials)

    if (!smtpPassword && !imapPassword) {
      noCredentials++
      continue
    }

    // Encrypting targets plaintext rows; decrypting targets ciphertext rows.
    const needsChange = (password: string | undefined) =>
      password ? isEncryptedSecret(password) === decrypt : false

    const smtpNeeds = needsChange(smtpPassword)
    const imapNeeds = needsChange(imapPassword)

    if (!smtpNeeds && !imapNeeds) {
      alreadyCorrect++
      continue
    }

    if (dryRun) {
      changed++
      continue
    }

    try {
      await db
        .updateTable('inbox')
        .set({
          ...(smtpNeeds
            ? { smtpCredentials: transform(inbox.smtpCredentials) as never }
            : {}),
          ...(imapNeeds
            ? { imapCredentials: transform(inbox.imapCredentials) as never }
            : {}),
        })
        .where('id', '=', inbox.id)
        .execute()
      changed++
    } catch (error) {
      failures.push({
        email: inbox.email,
        error: error instanceof Error ? error.message : 'unknown error',
      })
    }
  }

  console.log(
    [
      dryRun ? '[dry run]' : '[applied]',
      decrypt ? 'mode=decrypt' : 'mode=encrypt',
      `total=${inboxes.length}`,
      `${decrypt ? 'decrypted' : 'encrypted'}=${changed}`,
      `alreadyCorrect=${alreadyCorrect}`,
      `noCredentials=${noCredentials}`,
      `failed=${failures.length}`,
    ].join(' '),
  )

  for (const failure of failures.slice(0, 20)) {
    console.error(`  ${failure.email}: ${failure.error}`)
  }

  if (failures.length > 0) {
    process.exitCode = 1
  }
}

void main()
  .then(() => {
    process.exit(process.exitCode ?? 0)
  })
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })

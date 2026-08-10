import bcrypt from 'bcryptjs'
import { db } from '@/lib/db'
import logger from '@/lib/logger'

/**
 * Mailbox provisioning against the SQL userdb.
 *
 * This is the fast path that replaces `dovecot-add-mailbox` over SSH. Where the
 * file backend costs several SSH round trips, two daemon reloads and an O(n)
 * rewrite of `/etc/dovecot/users` behind a global lock, this is a single
 * upsert — no SSH, no reload, no lock.
 *
 * Dovecot verifies `passwordHash` itself, so it must be a scheme Dovecot
 * understands and must not be the platform's reversible AES ciphertext. BLF-CRYPT
 * (bcrypt) is used because Dovecot supports it natively and it is computable in
 * Node, unlike SHA512-CRYPT which would require shelling out to `doveadm pw`.
 */
const BCRYPT_ROUNDS = 10

/** Dovecot reads `{BLF-CRYPT}$2y$...`; bcryptjs emits `$2a$`/`$2b$`. */
export const hashMailboxPassword = async (
  password: string,
): Promise<string> => {
  const hash = await bcrypt.hash(password, BCRYPT_ROUNDS)
  return hash.replace(/^\$2[ab]\$/, '$2y$')
}

export const buildMaildir = (email: string): string => {
  const [localPart, domain] = email.split('@')
  return `${domain}/${localPart}/`
}

export interface ProvisionMailboxAuthInput {
  email: string
  serverId: string
  password: string
}

/**
 * Create or update a mailbox in the SQL userdb. Idempotent: re-provisioning an
 * existing mailbox updates its password rather than failing.
 */
export const provisionMailboxAuth = async ({
  email,
  serverId,
  password,
}: ProvisionMailboxAuthInput): Promise<void> => {
  const normalized = email.toLowerCase()
  const domain = normalized.split('@')[1]

  if (!domain) {
    throw new Error(`Cannot provision mailbox with no domain: ${email}`)
  }

  const passwordHash = await hashMailboxPassword(password)
  const now = new Date()

  await db
    .insertInto('mailbox_auth')
    .values({
      email: normalized,
      domain,
      serverId,
      passwordHash,
      maildir: buildMaildir(normalized),
      active: true,
      createdAt: now,
      updatedAt: now,
    })
    .onConflict((oc) =>
      oc.column('email').doUpdateSet({
        domain,
        serverId,
        passwordHash,
        maildir: buildMaildir(normalized),
        active: true,
        updatedAt: now,
      }),
    )
    .execute()

  logger.info(
    { email: normalized, serverId },
    'Mailbox provisioned in SQL userdb',
  )
}

/**
 * Remove a mailbox from the SQL userdb. Deleting the row is what makes the
 * mailbox stop authenticating, so unlike the file backend there is no window
 * where a "deleted" mailbox keeps working.
 */
export const deprovisionMailboxAuth = async (
  email: string,
): Promise<boolean> => {
  const result = await db
    .deleteFrom('mailbox_auth')
    .where('email', '=', email.toLowerCase())
    .executeTakeFirst()

  return Number(result.numDeletedRows ?? 0) > 0
}

export const listMailboxAuthForServer = async (
  serverId: string,
): Promise<string[]> => {
  const rows = await db
    .selectFrom('mailbox_auth')
    .select(['email'])
    .where('serverId', '=', serverId)
    .where('active', '=', true)
    .execute()

  return rows.map((row) => row.email)
}

/** Verify a password against the stored hash (used by health probes). */
export const verifyMailboxPassword = async (
  email: string,
  password: string,
): Promise<boolean> => {
  const row = await db
    .selectFrom('mailbox_auth')
    .select(['passwordHash'])
    .where('email', '=', email.toLowerCase())
    .executeTakeFirst()

  if (!row) return false

  return bcrypt.compare(password, row.passwordHash.replace(/^\$2y\$/, '$2b$'))
}

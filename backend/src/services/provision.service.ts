import { db } from '@/lib/db'
import { execSsh } from '@/integrations/ssh.integration'
import logger from '@/lib/logger'

interface ServerSshConfig {
  host?: string
  port?: number
}

/**
 * Get the SSH connection target for a server.
 * Falls back to server.hostname if sshConfig.host is not set.
 */
async function getSshTarget(
  serverId: string,
): Promise<{ host: string; port: number } | null> {
  const server = await db
    .selectFrom('server')
    .where('id', '=', serverId)
    .select(['hostname', 'sshConfig'])
    .executeTakeFirst()

  if (!server) return null

  const sshConfig = server.sshConfig as ServerSshConfig | null
  return {
    host: sshConfig?.host ?? server.hostname,
    port: sshConfig?.port ?? 22,
  }
}

/**
 * Provision a Dovecot mailbox on the server for this inbox.
 * Runs `sudo /usr/local/bin/dovecot-add-mailbox <email>` via the provision user.
 * No-ops gracefully if:
 * - Server has no sshConfig enabled
 * - SSH_PROVISION_PRIVATE_KEY is not set
 */
export async function provisionMailbox(
  serverId: string,
  email: string,
): Promise<void> {
  if (!process.env.SSH_PROVISION_PRIVATE_KEY) {
    logger.debug(
      { serverId, email },
      'SSH_PROVISION_PRIVATE_KEY not set — skipping IMAP mailbox provisioning',
    )
    return
  }

  const target = await getSshTarget(serverId)
  if (!target) {
    logger.warn({ serverId }, 'Server not found for mailbox provisioning')
    return
  }

  logger.info(
    { serverId, email, host: target.host },
    'Provisioning IMAP mailbox',
  )

  const result = await execSsh(
    target,
    `sudo /usr/local/bin/dovecot-add-mailbox ${email}`,
  )

  if (result.code !== 0) {
    logger.error(
      { serverId, email, stderr: result.stderr, code: result.code },
      'Mailbox provisioning failed',
    )
    // Don't throw — inbox was already created in DB. Log and continue.
    return
  }

  logger.info({ email, stdout: result.stdout }, 'IMAP mailbox provisioned')
}

/**
 * Deprovision a Dovecot mailbox when an inbox is deleted.
 * Mail directory is archived, not hard-deleted.
 */
export async function deprovisionMailbox(
  serverId: string,
  email: string,
): Promise<void> {
  if (!process.env.SSH_PROVISION_PRIVATE_KEY) {
    logger.debug(
      { serverId, email },
      'SSH_PROVISION_PRIVATE_KEY not set — skipping IMAP mailbox deprovisioning',
    )
    return
  }

  const target = await getSshTarget(serverId)
  if (!target) return

  logger.info(
    { serverId, email, host: target.host },
    'Deprovisioning IMAP mailbox',
  )

  const result = await execSsh(
    target,
    `sudo /usr/local/bin/dovecot-remove-mailbox ${email}`,
  )

  if (result.code !== 0) {
    logger.error(
      { serverId, email, stderr: result.stderr, code: result.code },
      'Mailbox deprovisioning failed',
    )
    return
  }

  logger.info({ email, stdout: result.stdout }, 'IMAP mailbox deprovisioned')
}

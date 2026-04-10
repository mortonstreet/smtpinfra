import { db } from '@/lib/db'
import { execSsh } from '@/integrations/ssh.integration'
import logger from '@/lib/logger'
import type { SshTarget } from '@/integrations/ssh.integration'

interface ServerSshConfig {
  host?: string
  port?: number
  mailboxAddCommand?: string
  mailboxRemoveCommand?: string
}

type ResolvedMailboxCommands = {
  addCommand: string | null
  removeCommand: string | null
}

const DEFAULT_MAILBOX_ADD_COMMAND_CANDIDATES = [
  '/usr/local/bin/dovecot-add-mailbox',
  '/usr/bin/dovecot-add-mailbox',
  'dovecot-add-mailbox',
]

const DEFAULT_MAILBOX_REMOVE_COMMAND_CANDIDATES = [
  '/usr/local/bin/dovecot-remove-mailbox',
  '/usr/bin/dovecot-remove-mailbox',
  'dovecot-remove-mailbox',
]

const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`

const uniqueValues = (values: Array<string | undefined>) => [
  ...new Set(values.filter((value): value is string => Boolean(value?.trim()))),
]

const getMailboxCommandCandidates = (
  sshConfig: ServerSshConfig | null,
  action: 'add' | 'remove',
) =>
  uniqueValues([
    action === 'add'
      ? sshConfig?.mailboxAddCommand
      : sshConfig?.mailboxRemoveCommand,
    ...(action === 'add'
      ? DEFAULT_MAILBOX_ADD_COMMAND_CANDIDATES
      : DEFAULT_MAILBOX_REMOVE_COMMAND_CANDIDATES),
  ])

async function resolveRemoteCommand(
  target: SshTarget,
  candidates: string[],
): Promise<string | null> {
  if (candidates.length === 0) {
    return null
  }

  const candidateList = candidates.map(shellQuote).join(' ')
  const script = `
for candidate in ${candidateList}; do
  case "$candidate" in
    /*)
      if [ -x "$candidate" ]; then
        printf '%s' "$candidate"
        exit 0
      fi
      ;;
    *)
      resolved="$(command -v "$candidate" 2>/dev/null || true)"
      if [ -n "$resolved" ]; then
        printf '%s' "$resolved"
        exit 0
      fi
      ;;
  esac
done
exit 1
`.trim()

  const result = await execSsh(target, script)
  if (result.code !== 0 || !result.stdout.trim()) {
    return null
  }

  return result.stdout.trim()
}

export async function resolveMailboxProvisioningCommands(
  target: SshTarget,
  sshConfig: ServerSshConfig | null,
): Promise<ResolvedMailboxCommands> {
  const addCommand = await resolveRemoteCommand(
    target,
    getMailboxCommandCandidates(sshConfig, 'add'),
  )
  const removeCommand = await resolveRemoteCommand(
    target,
    getMailboxCommandCandidates(sshConfig, 'remove'),
  )

  return { addCommand, removeCommand }
}

export function describeMailboxCommandLookup(
  sshConfig: ServerSshConfig | null,
  action: 'add' | 'remove',
) {
  return getMailboxCommandCandidates(sshConfig, action).join(', ')
}

/**
 * Get the SSH connection target for a server.
 * Falls back to server.hostname if sshConfig.host is not set.
 */
async function getSshTarget(
  serverId: string,
): Promise<{
  host: string
  port: number
  sshConfig: ServerSshConfig | null
} | null> {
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
    sshConfig,
  }
}

/**
 * Provision a Dovecot mailbox on the server for this inbox.
 * Runs `sudo /usr/local/bin/dovecot-add-mailbox <email>` via the provision user.
 * Returns the generated per-mailbox password for storing in imapCredentials,
 * or null if provisioning is skipped or fails.
 * No-ops gracefully if:
 * - SSH_PROVISION_PRIVATE_KEY is not set
 * - Server not found
 */
export async function provisionMailbox(
  serverId: string,
  email: string,
): Promise<string | null> {
  if (!process.env.SSH_PROVISION_PRIVATE_KEY) {
    logger.debug(
      { serverId, email },
      'SSH_PROVISION_PRIVATE_KEY not set — skipping IMAP mailbox provisioning',
    )
    return null
  }

  const target = await getSshTarget(serverId)
  if (!target) {
    logger.warn({ serverId }, 'Server not found for mailbox provisioning')
    return null
  }

  logger.info(
    { serverId, email, host: target.host },
    'Provisioning IMAP mailbox',
  )

  const commands = await resolveMailboxProvisioningCommands(
    target,
    target.sshConfig,
  )
  if (!commands.addCommand) {
    logger.error(
      {
        serverId,
        email,
        candidates: describeMailboxCommandLookup(target.sshConfig, 'add'),
      },
      'Mailbox provisioning script could not be located',
    )
    return null
  }

  const result = await execSsh(
    target,
    `sudo ${shellQuote(commands.addCommand)} ${shellQuote(email)}`,
  )

  if (result.code !== 0) {
    logger.error(
      { serverId, email, stderr: result.stderr, code: result.code },
      'Mailbox provisioning failed',
    )
    // Don't throw — inbox was already created in DB. Log and continue.
    return null
  }

  // Extract the generated password from stdout: "PROVISIONED_PASS:<password>"
  const passMatch = result.stdout.match(/PROVISIONED_PASS:(\S+)/)
  const password = passMatch?.[1] ?? null

  logger.info({ email, hasPassword: !!password }, 'IMAP mailbox provisioned')
  return password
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

  const commands = await resolveMailboxProvisioningCommands(
    target,
    target.sshConfig,
  )
  if (!commands.removeCommand) {
    logger.error(
      {
        serverId,
        email,
        candidates: describeMailboxCommandLookup(target.sshConfig, 'remove'),
      },
      'Mailbox deprovisioning script could not be located',
    )
    return
  }

  const result = await execSsh(
    target,
    `sudo ${shellQuote(commands.removeCommand)} ${shellQuote(email)}`,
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

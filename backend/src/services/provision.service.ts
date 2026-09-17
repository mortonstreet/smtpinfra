import { db } from '@/lib/db'
import { execSsh } from '@/integrations/ssh.integration'
import logger from '@/lib/logger'
import type { SshTarget } from '@/integrations/ssh.integration'

interface ServerSshConfig {
  host?: string
  port?: number
  username?: string
  mailboxAddCommand?: string
  mailboxRemoveCommand?: string
}

type ResolvedMailboxCommands = {
  addCommand: string | null
  removeCommand: string | null
}

type EnsuredMailboxCommands = ResolvedMailboxCommands & {
  repaired: boolean
  repairError?: string
}

export const DEFAULT_MAILBOX_ADD_COMMAND = '/usr/local/bin/dovecot-add-mailbox'
export const DEFAULT_MAILBOX_REMOVE_COMMAND =
  '/usr/local/bin/dovecot-remove-mailbox'
const MAILBOX_HELPER_VERSION = 'smtpinfra-mailbox-helper:v4'

const DEFAULT_MAILBOX_ADD_COMMAND_CANDIDATES = [
  DEFAULT_MAILBOX_ADD_COMMAND,
  '/usr/bin/dovecot-add-mailbox',
  'dovecot-add-mailbox',
]

const DEFAULT_MAILBOX_REMOVE_COMMAND_CANDIDATES = [
  DEFAULT_MAILBOX_REMOVE_COMMAND,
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

function buildMailboxCommandRepairScript(): string {
  return `set -euo pipefail

install -d /usr/local/bin
install -d /etc/dovecot /etc/dovecot/conf.d /etc/postfix/virtual

groupadd -g 5000 vmail 2>/dev/null || true
id -u vmail >/dev/null 2>&1 || useradd -u 5000 -g vmail -s /usr/sbin/nologin -d /var/mail/vhosts vmail
install -d -m 0750 -o vmail -g vmail /var/mail/vhosts
touch /etc/postfix/virtual/domains /etc/postfix/virtual/mailboxes /etc/dovecot/users

dovecot_group=root
if getent group dovecot >/dev/null 2>&1; then
  dovecot_group=dovecot
fi
chown root:"$dovecot_group" /etc/dovecot/users
chmod 0640 /etc/dovecot/users

cat > ${DEFAULT_MAILBOX_ADD_COMMAND} <<'SMTPINFRA_ADD_MAILBOX'
#!/usr/bin/env bash
# ${MAILBOX_HELPER_VERSION}
set -euo pipefail
email="$1"
mode="\${2:-}"
local_part="\${email%@*}"
domain="\${email#*@}"

# With --password-stdin the caller supplies the password on stdin so that
# repairing a mailbox does not rotate credentials out from under downstream
# systems. It is read from stdin rather than argv so it never appears in ps.
if [ "$mode" = "--password-stdin" ]; then
  password="$(cat)"
  password="\${password%\$'\\n'}"
  if [ -z "$password" ]; then
    echo "--password-stdin given but no password was supplied on stdin" >&2
    exit 2
  fi
else
  password="$(openssl rand -base64 18 | tr -d '\\n')"
fi
hash="$(doveadm pw -s SHA512-CRYPT -p "$password")"

lock_file=/var/lock/smtpinfra-mailbox.lock
install -d /var/lock
exec 9>"$lock_file"
flock 9

install -d -m 0750 -o vmail -g vmail "/var/mail/vhosts/$domain/$local_part"
touch /etc/dovecot/users
users_tmp="$(mktemp /etc/dovecot/users.XXXXXX)"
awk -F: -v email="$email" '$1 != email { print }' /etc/dovecot/users > "$users_tmp" || true
printf '%s:%s::::::\\n' "$email" "$hash" >> "$users_tmp"
mv "$users_tmp" /etc/dovecot/users
if getent group dovecot >/dev/null 2>&1; then
  chown root:dovecot /etc/dovecot/users
else
  chown root:root /etc/dovecot/users
fi
chmod 0640 /etc/dovecot/users
mkdir -p /etc/postfix/virtual
touch /etc/postfix/virtual/domains /etc/postfix/virtual/mailboxes
grep -qxF "$domain OK" /etc/postfix/virtual/domains || printf '%s OK\\n' "$domain" >> /etc/postfix/virtual/domains
mailboxes_tmp="$(mktemp /etc/postfix/virtual/mailboxes.XXXXXX)"
awk -v email="$email" '$1 != email { print }' /etc/postfix/virtual/mailboxes > "$mailboxes_tmp" || true
printf '%s %s/%s/\\n' "$email" "$domain" "$local_part" >> "$mailboxes_tmp"
mv "$mailboxes_tmp" /etc/postfix/virtual/mailboxes
postmap /etc/postfix/virtual/domains
postmap /etc/postfix/virtual/mailboxes
systemctl reload postfix || true
systemctl reload dovecot || true
printf 'PROVISIONED_PASS:%s\\n' "$password"
SMTPINFRA_ADD_MAILBOX
chmod 0755 ${DEFAULT_MAILBOX_ADD_COMMAND}

cat > ${DEFAULT_MAILBOX_REMOVE_COMMAND} <<'SMTPINFRA_REMOVE_MAILBOX'
#!/usr/bin/env bash
# ${MAILBOX_HELPER_VERSION}
set -euo pipefail
email="$1"
local_part="\${email%@*}"
domain="\${email#*@}"

lock_file=/var/lock/smtpinfra-mailbox.lock
install -d /var/lock
exec 9>"$lock_file"
flock 9

if [ -f /etc/dovecot/users ]; then
  users_tmp="$(mktemp /etc/dovecot/users.XXXXXX)"
  awk -F: -v email="$email" '$1 != email { print }' /etc/dovecot/users > "$users_tmp" || true
  mv "$users_tmp" /etc/dovecot/users
  if getent group dovecot >/dev/null 2>&1; then
    chown root:dovecot /etc/dovecot/users
  else
    chown root:root /etc/dovecot/users
  fi
  chmod 0640 /etc/dovecot/users
fi
if [ -f /etc/postfix/virtual/mailboxes ]; then
  mailboxes_tmp="$(mktemp /etc/postfix/virtual/mailboxes.XXXXXX)"
  awk -v email="$email" '$1 != email { print }' /etc/postfix/virtual/mailboxes > "$mailboxes_tmp" || true
  mv "$mailboxes_tmp" /etc/postfix/virtual/mailboxes
  postmap /etc/postfix/virtual/mailboxes || true
fi
if [ -d "/var/mail/vhosts/$domain/$local_part" ]; then
  mv "/var/mail/vhosts/$domain/$local_part" "/var/mail/vhosts/$domain/$local_part.archived.$(date +%s)"
fi
systemctl reload postfix || true
systemctl reload dovecot || true
SMTPINFRA_REMOVE_MAILBOX
chmod 0755 ${DEFAULT_MAILBOX_REMOVE_COMMAND}

if [ -f /etc/dovecot/conf.d/10-auth.conf ]; then
  grep -qxF '!include auth-passwdfile.conf.ext' /etc/dovecot/conf.d/10-auth.conf || printf '\\n!include auth-passwdfile.conf.ext\\n' >> /etc/dovecot/conf.d/10-auth.conf
  # Disable the PAM passdb. These are virtual mailboxes with no system
  # accounts, so PAM is consulted first, fails, and logs an authentication
  # failure for every successful login. The login still succeeds via the
  # passwd-file, but the noise feeds the fail2ban dovecot jail and gets
  # legitimate senders banned mid-run.
  sed -i 's|^!include auth-system.conf.ext|#!include auth-system.conf.ext|' /etc/dovecot/conf.d/10-auth.conf || true
fi

cat > /etc/dovecot/conf.d/auth-passwdfile.conf.ext <<'SMTPINFRA_DOVECOT_PASSDB'
passdb {
  driver = passwd-file
  args = scheme=SHA512-CRYPT username_format=%u /etc/dovecot/users
}
userdb {
  driver = static
  args = uid=vmail gid=vmail home=/var/mail/vhosts/%d/%n
}
SMTPINFRA_DOVECOT_PASSDB

if [ -f /etc/dovecot/conf.d/10-mail.conf ]; then
  sed -i 's#^mail_location =.*#mail_location = maildir:/var/mail/vhosts/%d/%n#' /etc/dovecot/conf.d/10-mail.conf || true
fi

printf 'MAILBOX_COMMANDS_REPAIRED\\n'
`
}

async function defaultMailboxCommandsNeedRepair(
  target: SshTarget,
  commands: ResolvedMailboxCommands,
): Promise<boolean> {
  if (
    commands.addCommand !== DEFAULT_MAILBOX_ADD_COMMAND ||
    commands.removeCommand !== DEFAULT_MAILBOX_REMOVE_COMMAND
  ) {
    return false
  }

  const marker = shellQuote(`# ${MAILBOX_HELPER_VERSION}`)
  const result = await execSsh(
    target,
    [
      `grep -qxF ${marker} ${shellQuote(DEFAULT_MAILBOX_ADD_COMMAND)}`,
      `grep -qxF ${marker} ${shellQuote(DEFAULT_MAILBOX_REMOVE_COMMAND)}`,
    ].join(' && '),
  )

  return result.code !== 0
}

/**
 * Resolved helper paths, per host, for the life of the process.
 *
 * Locating the mailbox helpers costs three SSH round trips — one per candidate
 * path, plus a version check — and the answer cannot change while a process
 * runs. Without this, creating 360 mailboxes pays that cost 360 times: four
 * connections per mailbox at roughly three seconds of handshake each, which is
 * most of the ~2 minutes per mailbox observed on a real run and projected to
 * about eleven hours for the estate.
 *
 * Only fully resolved, repair-free results are cached. A host that needed
 * repair, or whose helpers could not be found, is looked at again next time
 * rather than having a bad answer pinned for the rest of the run.
 */
const resolvedMailboxCommands = new Map<string, ResolvedMailboxCommands>()

const mailboxCommandCacheKey = (target: SshTarget) =>
  `${target.host}:${target.port ?? 22}`

export async function ensureMailboxProvisioningCommands(
  target: SshTarget,
  sshConfig: ServerSshConfig | null,
): Promise<EnsuredMailboxCommands> {
  const cacheKey = mailboxCommandCacheKey(target)
  const cached = resolvedMailboxCommands.get(cacheKey)
  if (cached) {
    return { ...cached, repaired: false }
  }

  const initial = await resolveMailboxProvisioningCommands(target, sshConfig)
  const needsRepair =
    initial.addCommand && initial.removeCommand
      ? await defaultMailboxCommandsNeedRepair(target, initial)
      : true

  if (initial.addCommand && initial.removeCommand && !needsRepair) {
    resolvedMailboxCommands.set(cacheKey, initial)
    return { ...initial, repaired: false }
  }

  const repairScript = buildMailboxCommandRepairScript()
  const encodedScript = Buffer.from(repairScript).toString('base64')
  const repairResult = await execSsh(
    target,
    `printf '%s' '${encodedScript}' | base64 -d | sudo -n bash`,
  )

  if (repairResult.code !== 0) {
    return {
      ...initial,
      repaired: false,
      repairError:
        repairResult.stderr ||
        repairResult.stdout ||
        'Could not install mailbox provisioning scripts',
    }
  }

  const repaired = await resolveMailboxProvisioningCommands(target, sshConfig)

  // Cache the post-repair answer too. A host that needed its helpers installed
  // does not need them installed again for the next 29 mailboxes on it.
  if (repaired.addCommand && repaired.removeCommand) {
    resolvedMailboxCommands.set(cacheKey, repaired)
  }

  return {
    ...repaired,
    repaired: Boolean(repaired.addCommand && repaired.removeCommand),
    ...(!repaired.addCommand || !repaired.removeCommand
      ? {
          repairError:
            'Mailbox script repair completed but scripts are still not executable',
        }
      : {}),
  }
}

/**
 * Get the SSH connection target for a server.
 * Falls back to server.ipAddress before server.hostname because mailbox
 * provisioning can run before the mail hostname has public DNS.
 */
async function getSshTarget(serverId: string): Promise<{
  host: string
  port: number
  username?: string
  sshConfig: ServerSshConfig | null
} | null> {
  const server = await db
    .selectFrom('server')
    .where('id', '=', serverId)
    .select(['hostname', 'ipAddress', 'sshConfig'])
    .executeTakeFirst()

  if (!server) return null

  const sshConfig = server.sshConfig as ServerSshConfig | null
  return {
    host: sshConfig?.host ?? server.ipAddress ?? server.hostname,
    port: sshConfig?.port ?? 22,
    username: sshConfig?.username,
    sshConfig,
  }
}

/**
 * Provision a Dovecot mailbox on the server for this inbox.
 * Runs `sudo /usr/local/bin/dovecot-add-mailbox <email>` via the provision user.
 * Returns the generated per-mailbox password for storing in imapCredentials,
 * or null if provisioning is skipped.
 * No-ops gracefully if:
 * - SSH_PROVISION_PRIVATE_KEY is not set
 * - Server not found
 */
export async function provisionMailbox(
  serverId: string,
  email: string,
  options: { password?: string } = {},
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

  const commands = await ensureMailboxProvisioningCommands(
    target,
    target.sshConfig,
  )
  if (!commands.addCommand) {
    const message = [
      'Mailbox provisioning script could not be located',
      commands.repairError ? `Repair failed: ${commands.repairError}` : null,
    ]
      .filter(Boolean)
      .join('. ')
    logger.error(
      {
        serverId,
        email,
        candidates: describeMailboxCommandLookup(target.sshConfig, 'add'),
        repairError: commands.repairError,
      },
      'Mailbox provisioning script could not be located',
    )
    throw new Error(message)
  }

  // A supplied password rides in on a heredoc rather than argv so it stays out
  // of the remote process list.
  const command = options.password
    ? [
        `sudo ${shellQuote(commands.addCommand)} ${shellQuote(email)} --password-stdin <<'SMTPINFRA_MAILBOX_PASSWORD'`,
        options.password,
        'SMTPINFRA_MAILBOX_PASSWORD',
      ].join('\n')
    : `sudo ${shellQuote(commands.addCommand)} ${shellQuote(email)}`

  const result = await execSsh(target, command)

  if (result.code !== 0) {
    const commandOutput = (result.stderr || result.stdout || '').replace(
      /PROVISIONED_PASS:\S+/g,
      'PROVISIONED_PASS:[redacted]',
    )
    const detail = commandOutput
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(-6)
      .join('; ')
    logger.error(
      { serverId, email, stderr: result.stderr, code: result.code },
      'Mailbox provisioning failed',
    )
    throw new Error(
      `Mailbox provisioning failed${
        detail ? `: ${detail}` : ` with exit code ${result.code}`
      }`,
    )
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
/**
 * Remove a mailbox from the mail server.
 *
 * Throws on failure. Callers must not delete the inbox row unless this
 * resolves: a mailbox left on the server keeps authenticating and accepting
 * mail after the operator believes it is gone.
 *
 * Returns `skipped` when there is nothing to deprovision against (no SSH key
 * configured, or the server record is gone), which is a different outcome from
 * a deprovision that was attempted and failed.
 */
export async function deprovisionMailbox(
  serverId: string,
  email: string,
): Promise<{ deprovisioned: boolean; skipped?: string }> {
  if (!process.env.SSH_PROVISION_PRIVATE_KEY) {
    logger.debug(
      { serverId, email },
      'SSH_PROVISION_PRIVATE_KEY not set — skipping IMAP mailbox deprovisioning',
    )
    return {
      deprovisioned: false,
      skipped: 'SSH_PROVISION_PRIVATE_KEY not set',
    }
  }

  const target = await getSshTarget(serverId)
  if (!target) {
    return { deprovisioned: false, skipped: 'Server not found' }
  }

  logger.info(
    { serverId, email, host: target.host },
    'Deprovisioning IMAP mailbox',
  )

  const commands = await ensureMailboxProvisioningCommands(
    target,
    target.sshConfig,
  )
  if (!commands.removeCommand) {
    logger.error(
      {
        serverId,
        email,
        candidates: describeMailboxCommandLookup(target.sshConfig, 'remove'),
        repairError: commands.repairError,
      },
      'Mailbox deprovisioning script could not be located',
    )
    throw new Error(
      [
        'Mailbox deprovisioning script could not be located on the server',
        commands.repairError ? `Repair failed: ${commands.repairError}` : null,
      ]
        .filter(Boolean)
        .join('. '),
    )
  }

  const result = await execSsh(
    target,
    `sudo ${shellQuote(commands.removeCommand)} ${shellQuote(email)}`,
  )

  if (result.code !== 0) {
    const detail = (result.stderr || result.stdout || '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(-6)
      .join('; ')
    logger.error(
      { serverId, email, stderr: result.stderr, code: result.code },
      'Mailbox deprovisioning failed',
    )
    throw new Error(
      `Mailbox deprovisioning failed${
        detail ? `: ${detail}` : ` with exit code ${result.code}`
      }`,
    )
  }

  logger.info({ email, stdout: result.stdout }, 'IMAP mailbox deprovisioned')
  return { deprovisioned: true }
}

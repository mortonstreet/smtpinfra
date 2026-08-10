import { execSsh } from '@/integrations/ssh.integration'
import * as inboxRepository from '@/repositories/inbox.repository'
import * as serverRepository from '@/repositories/server.repository'
import { createLog } from '@/repositories/log.repository'
import logger from '@/lib/logger'
import { config } from '@/config'
import { listMailboxAuthForServer } from '@/services/mailbox-auth.service'

/**
 * Reconcile the mailboxes a mail server actually hosts against the inbox rows
 * the platform believes exist.
 *
 * Both directions matter and fail differently:
 *
 * - **phantom**: an inbox row with no mailbox on the server. Authenticates with
 *   535 and can never send, but the dashboard shows it as active. This is what
 *   silently accumulated to 348 mailboxes before anyone noticed.
 * - **orphan**: a mailbox on the server with no inbox row. Still authenticates
 *   and still accepts mail after the operator believes it was deleted, and
 *   nothing in the product can see it.
 *
 * Nothing else in the system compares these two sources, so drift is invisible
 * until a send fails.
 */
export interface MailboxReconciliationReport {
  serverId: string
  serverName: string
  checkedAt: string
  mailboxesOnServer: number
  inboxRows: number
  phantom: string[]
  orphaned: string[]
  inSync: boolean
  error?: string
  /**
   * Drift between inbox rows and the SQL userdb. While servers still
   * authenticate against the flat file this is only a staging gap, but after a
   * server is cut over to SQL these rows are what decides whether a mailbox can
   * log in at all.
   */
  sqlUserdbRows: number
  missingFromSqlUserdb: string[]
}

const parseSshConfig = (value: unknown): Record<string, unknown> | null => {
  if (!value) return null
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as Record<string, unknown>
    } catch {
      return null
    }
  }
  return typeof value === 'object' ? (value as Record<string, unknown>) : null
}

/**
 * Read the virtual mailbox list from the server.
 *
 * Deliberately reads the Dovecot passwd-file rather than `doveadm user '*'`:
 * doveadm falls through to the system userdb and returns OS accounts such as
 * `nobody`, which would read as hundreds of spurious orphans.
 */
export const listServerMailboxes = async (server: {
  id: string
  hostname: string
  ipAddress: string | null
  sshConfig: unknown
}): Promise<string[]> => {
  const sshConfig = parseSshConfig(server.sshConfig)
  const target = {
    host:
      (sshConfig?.host as string | undefined) ??
      server.ipAddress ??
      server.hostname,
    port: (sshConfig?.port as number | undefined) ?? 22,
    username: sshConfig?.username as string | undefined,
  }

  const result = await execSsh(
    target,
    "sudo cat /etc/dovecot/users 2>/dev/null | cut -d: -f1 | grep -F '@' || true",
  )

  if (result.code !== 0) {
    throw new Error(
      result.stderr || `Failed to read mailbox list (exit ${result.code})`,
    )
  }

  return result.stdout
    .split('\n')
    .map((line) => line.trim().toLowerCase())
    .filter(Boolean)
}

export const reconcileServer = async (
  organizationId: string,
  serverId: string,
): Promise<MailboxReconciliationReport> => {
  const server = await serverRepository.findById(organizationId, serverId)
  if (!server) {
    throw new Error(`Server not found: ${serverId}`)
  }

  const base: MailboxReconciliationReport = {
    serverId,
    serverName: server.name,
    checkedAt: new Date().toISOString(),
    mailboxesOnServer: 0,
    inboxRows: 0,
    phantom: [],
    orphaned: [],
    inSync: false,
    sqlUserdbRows: 0,
    missingFromSqlUserdb: [],
  }

  if (!config.ssh.provisionPrivateKey) {
    return { ...base, error: 'SSH_PROVISION_PRIVATE_KEY is not configured' }
  }

  let onServer: string[]
  try {
    onServer = await listServerMailboxes(server)
  } catch (error) {
    return {
      ...base,
      error: error instanceof Error ? error.message : 'Mailbox listing failed',
    }
  }

  const inboxes = await inboxRepository.findByServerId(organizationId, serverId)
  const serverSet = new Set(onServer)
  const dbSet = new Set(inboxes.map((inbox) => inbox.email.toLowerCase()))

  const phantomInboxes = inboxes.filter(
    (inbox) => !serverSet.has(inbox.email.toLowerCase()),
  )
  const orphaned = onServer.filter((email) => !dbSet.has(email))

  // Flag phantoms on the inbox itself so they surface in the product, and clear
  // the flag on any that have since been repaired.
  for (const inbox of phantomInboxes) {
    await inboxRepository.upsertIssue({
      organizationId,
      inboxId: inbox.id,
      type: 'provisioning_failed',
      severity: 'error',
      message:
        'Mailbox exists in SMTP INFRA but not on the mail server. Sending and IMAP will fail until it is repaired.',
      details: { email: inbox.email, serverId, detectedBy: 'reconciliation' },
    })
  }

  const phantomIds = new Set(phantomInboxes.map((inbox) => inbox.id))
  for (const inbox of inboxes) {
    if (!phantomIds.has(inbox.id)) {
      await inboxRepository.resolveIssuesByType(organizationId, inbox.id, [
        'provisioning_failed',
      ])
    }
  }

  const sqlUserdbEmails = new Set(await listMailboxAuthForServer(serverId))
  const missingFromSqlUserdb = inboxes
    .map((inbox) => inbox.email.toLowerCase())
    .filter((email) => !sqlUserdbEmails.has(email))

  const report: MailboxReconciliationReport = {
    ...base,
    mailboxesOnServer: onServer.length,
    inboxRows: inboxes.length,
    phantom: phantomInboxes.map((inbox) => inbox.email),
    orphaned,
    inSync: phantomInboxes.length === 0 && orphaned.length === 0,
    sqlUserdbRows: sqlUserdbEmails.size,
    missingFromSqlUserdb,
  }

  if (!report.inSync) {
    logger.warn(
      {
        serverId,
        phantom: report.phantom.length,
        orphaned: report.orphaned.length,
      },
      'Mailbox reconciliation found drift',
    )

    await createLog({
      organizationId,
      level: 'warning',
      category: 'server',
      message: `Mailbox drift on "${server.name}": ${report.phantom.length} missing on server, ${report.orphaned.length} orphaned on server`,
      metadata: {
        serverId,
        phantomCount: report.phantom.length,
        orphanedCount: report.orphaned.length,
        phantomSample: report.phantom.slice(0, 10),
        orphanedSample: report.orphaned.slice(0, 10),
      },
    })
  }

  return report
}

export const reconcileOrganization = async (
  organizationId: string,
): Promise<MailboxReconciliationReport[]> => {
  const servers = await serverRepository.findAll(organizationId)
  const reports: MailboxReconciliationReport[] = []

  for (const server of servers) {
    try {
      reports.push(await reconcileServer(organizationId, server.id))
    } catch (error) {
      logger.warn(
        { err: error, serverId: server.id },
        'Mailbox reconciliation failed for server',
      )
    }
  }

  return reports
}

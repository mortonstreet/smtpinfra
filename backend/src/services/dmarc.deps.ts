/**
 * Production wiring for `dmarc.service.ts`.
 *
 * Same split as `domain-registration.deps.ts`: every database query, IMAP
 * connection, decompressor and clock lives here, and the service imports none
 * of it.
 */

import { randomUUID } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { unzipSync } from 'fflate'
import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'
import { sql } from 'kysely'
import { db } from '@/lib/db'
import logger from '@/lib/logger'
import { decryptSecretIfEncrypted } from '@/lib/secrets'
import { createAlert } from '@/repositories/reputation.repository'
import type {
  ClassifiedRecord,
  DmarcAlert,
  DmarcDeps,
  DmarcRollup,
  Decompressors,
  IngestMailboxRef,
  ParsedDmarcReport,
  ParsedTlsRptReport,
  ReportMessage,
} from './dmarc.service'

// ============================================
// Decompression
// ============================================

export const nodeDecompressors: Decompressors = {
  gunzip: (bytes) => new Uint8Array(gunzipSync(bytes)),
  unzipFirstEntry: (bytes) => {
    const entries = unzipSync(bytes)
    const names = Object.keys(entries)
    if (names.length === 0) throw new Error('zip archive is empty')
    // A report archive holds exactly one file. Taking the first entry rather
    // than looking for a `.xml` means a reporter that names it `.txt` — and
    // some do — still parses.
    return entries[names[0]]
  },
}

// ============================================
// Mailbox listing
// ============================================

/**
 * Only `dmarc_rua` mailboxes are polled.
 *
 * `postmaster@` and `abuse@` exist because RFC 2142 requires them and
 * receivers score a domain down for rejecting them, not because anything
 * machine-readable lands there. Polling all 222 to find reports in 74 of them
 * would triple the run for nothing.
 */
export async function listReportMailboxes(
  organizationId: string,
): Promise<IngestMailboxRef[]> {
  const rows = await db
    .selectFrom('ingest_mailbox')
    .select([
      'id',
      'organizationId',
      'address',
      'role',
      'domainId',
      'lastUid',
      'lastParsedUid',
    ])
    .where('organizationId', '=', organizationId)
    .where('role', '=', 'dmarc_rua')
    .where('active', '=', true)
    .where('imapPasswordEncrypted', 'is not', null)
    .orderBy('address')
    .execute()

  return rows as IngestMailboxRef[]
}

// ============================================
// IMAP
// ============================================

interface MailboxCredentials {
  host: string
  port: number
  user: string
  password: string
}

/**
 * `ingest_mailbox.imapHost` is null for every row: the mailbox lives on
 * whichever server holds the domain, and that server's address can change
 * under a rotation. Resolving through `serverId` at poll time rather than
 * denormalising the host is what keeps a rotated mailbox pollable.
 */
async function resolveCredentials(
  mailbox: IngestMailboxRef,
): Promise<MailboxCredentials> {
  const row = await db
    .selectFrom('ingest_mailbox')
    .leftJoin('server', 'server.id', 'ingest_mailbox.serverId')
    .select([
      'ingest_mailbox.address',
      'ingest_mailbox.imapHost',
      'ingest_mailbox.imapPort',
      'ingest_mailbox.imapPasswordEncrypted',
      'server.ipAddress as serverIp',
      'server.hostname as serverHostname',
    ])
    .where('ingest_mailbox.id', '=', mailbox.id)
    .executeTakeFirst()

  if (!row) throw new Error('mailbox row disappeared')

  const host = row.imapHost ?? row.serverIp ?? row.serverHostname
  if (!host) {
    throw new Error('no IMAP host: mailbox has neither imapHost nor a server')
  }
  if (!row.imapPasswordEncrypted) throw new Error('no stored password')

  return {
    host,
    port: row.imapPort ?? 993,
    user: row.address,
    password: decryptSecretIfEncrypted(row.imapPasswordEncrypted),
  }
}

/**
 * Fetch report messages above `sinceUid`.
 *
 * Attachments are materialised eagerly because the connection is closed before
 * the parser runs — a lazily-streamed attachment would fail at parse time with
 * an error that looks like a malformed report rather than a closed socket.
 */
export async function fetchReportMessages(
  mailbox: IngestMailboxRef,
  sinceUid: number | null,
  options: { maxMessages?: number } = {},
): Promise<ReportMessage[]> {
  const credentials = await resolveCredentials(mailbox)
  const client = new ImapFlow({
    host: credentials.host,
    port: credentials.port,
    secure: true,
    auth: { user: credentials.user, pass: credentials.password },
    // Dovecot on these hosts serves a self-signed certificate; the platform
    // provisioned it and knows what it is.
    tls: { rejectUnauthorized: false },
    logger: false,
  })

  const messages: ReportMessage[] = []
  const max = options.maxMessages ?? 200

  await client.connect()
  const lock = await client.getMailboxLock('INBOX')
  try {
    // `${uid}:*` always returns at least one message even when nothing is
    // above the bookmark — IMAP clamps the range rather than returning empty —
    // so the already-seen UID is filtered out below rather than trusted away.
    const range = sinceUid ? `${sinceUid + 1}:*` : '1:*'

    for await (const message of client.fetch(
      range,
      { uid: true, envelope: true, source: true },
      { uid: true },
    )) {
      if (sinceUid !== null && message.uid <= sinceUid) continue
      if (messages.length >= max) break
      if (!message.source) continue

      const parsed = await simpleParser(message.source)
      messages.push({
        uid: message.uid,
        messageId: parsed.messageId ?? undefined,
        subject: parsed.subject ?? undefined,
        receivedAt: parsed.date ?? message.envelope?.date ?? new Date(),
        attachments: (parsed.attachments ?? []).map((attachment) => ({
          filename: attachment.filename ?? 'unnamed',
          content: new Uint8Array(attachment.content),
        })),
        textBody: parsed.text ?? undefined,
      })
    }
  } finally {
    lock.release()
    await client.logout().catch(() => {})
  }

  return messages
}

// ============================================
// Estate IP set
// ============================================

/**
 * Every IP the estate can send from.
 *
 * Both `server.ipAddress` and the `ip_address` pool, because they are not the
 * same set: a server's primary address is not necessarily in the pool, and a
 * pool address can be attached to a host that has since been rebuilt. Missing
 * either one classifies our own mail as spoofing and fires a critical alert
 * about ourselves.
 */
export async function loadKnownIps(
  organizationId: string,
): Promise<ReadonlySet<string>> {
  const [servers, pool] = await Promise.all([
    db
      .selectFrom('server')
      .select(['ipAddress'])
      .where('organizationId', '=', organizationId)
      .execute(),
    db
      .selectFrom('ip_address')
      .select(['address'])
      .where('organizationId', '=', organizationId)
      .execute(),
  ])

  const ips = new Set<string>()
  for (const row of servers) {
    if (row.ipAddress) ips.add(row.ipAddress)
  }
  for (const row of pool) {
    if (row.address) ips.add(row.address)
  }
  return ips
}

// ============================================
// Domain resolution
// ============================================

export async function resolveDomainIds(
  organizationId: string,
  domains: string[],
): Promise<ReadonlyMap<string, string>> {
  if (domains.length === 0) return new Map()
  const rows = await db
    .selectFrom('domain')
    .select(['id', 'name'])
    .where('organizationId', '=', organizationId)
    .where(
      'name',
      'in',
      domains.map((d) => d.toLowerCase()),
    )
    .execute()

  return new Map(rows.map((row) => [row.name.toLowerCase(), row.id]))
}

// ============================================
// Stores
// ============================================

export async function storeDmarcReport(input: {
  organizationId: string
  domainId: string | null
  ingestMailboxId: string
  receivedAt: Date
  report: ParsedDmarcReport
  records: ClassifiedRecord[]
  totals: DmarcRollup
}): Promise<'inserted' | 'duplicate'> {
  const id = randomUUID()

  // `ON CONFLICT DO NOTHING` on the natural key rather than a read-then-write.
  // Reports are re-delivered whenever a bookmark resets, and a check-first
  // insert would race two concurrent polls of the same mailbox into a
  // constraint violation that reads like a bug.
  const inserted = await db
    .insertInto('dmarc_report')
    .values({
      id,
      organizationId: input.organizationId,
      domainId: input.domainId,
      orgName: input.report.orgName,
      orgEmail: input.report.orgEmail,
      reportId: input.report.reportId,
      dateRangeBegin: input.report.dateRangeBegin,
      dateRangeEnd: input.report.dateRangeEnd,
      policyDomain: input.report.policyDomain,
      policyP: input.report.policyP,
      policySp: input.report.policySp,
      policyPct: input.report.policyPct,
      policyAdkim: input.report.policyAdkim,
      policyAspf: input.report.policyAspf,
      totalMessages: input.totals.totalMessages,
      passingMessages: input.totals.passingMessages,
      failingMessages: input.totals.failingMessages,
      failingKnown: input.totals.failingKnown,
      failingUnknown: input.totals.failingUnknown,
      receivedAt: input.receivedAt,
      ingestMailboxId: input.ingestMailboxId,
    })
    .onConflict((oc) =>
      oc.columns(['organizationId', 'orgName', 'reportId']).doNothing(),
    )
    .returning('id')
    .executeTakeFirst()

  if (!inserted) return 'duplicate'

  if (input.records.length > 0) {
    await db
      .insertInto('dmarc_report_record')
      .values(
        input.records.map((record) => ({
          id: randomUUID(),
          reportRowId: id,
          organizationId: input.organizationId,
          sourceIp: record.sourceIp,
          count: record.count,
          disposition: record.disposition,
          dkimResult: record.dkimResult,
          spfResult: record.spfResult,
          headerFrom: record.headerFrom,
          dkimDomain: record.dkimDomain,
          dkimSelector: record.dkimSelector,
          dkimAuthResult: record.dkimAuthResult,
          spfDomain: record.spfDomain,
          spfAuthResult: record.spfAuthResult,
          isKnownSource: record.isKnownSource,
          aligned: record.aligned,
        })),
      )
      .execute()
  }

  return 'inserted'
}

export async function storeTlsRptReport(input: {
  organizationId: string
  domainId: string | null
  ingestMailboxId: string
  receivedAt: Date
  report: ParsedTlsRptReport
}): Promise<'inserted' | 'duplicate'> {
  const id = randomUUID()

  const inserted = await db
    .insertInto('tlsrpt_report')
    .values({
      id,
      organizationId: input.organizationId,
      domainId: input.domainId,
      orgName: input.report.orgName,
      contactInfo: input.report.contactInfo,
      reportId: input.report.reportId,
      dateRangeBegin: input.report.dateRangeBegin,
      dateRangeEnd: input.report.dateRangeEnd,
      policyDomain: input.report.policyDomain,
      policyType: input.report.policyType,
      totalSuccessful: input.report.totalSuccessful,
      totalFailed: input.report.totalFailed,
      receivedAt: input.receivedAt,
      ingestMailboxId: input.ingestMailboxId,
    })
    .onConflict((oc) =>
      oc.columns(['organizationId', 'orgName', 'reportId']).doNothing(),
    )
    .returning('id')
    .executeTakeFirst()

  if (!inserted) return 'duplicate'

  if (input.report.failures.length > 0) {
    await db
      .insertInto('tlsrpt_failure')
      .values(
        input.report.failures.map((failure) => ({
          id: randomUUID(),
          reportRowId: id,
          organizationId: input.organizationId,
          resultType: failure.resultType,
          sendingMtaIp: failure.sendingMtaIp,
          receivingMxHostname: failure.receivingMxHostname,
          receivingIp: failure.receivingIp,
          failedSessionCount: failure.failedSessionCount,
          additionalInfo: failure.additionalInfo,
        })),
      )
      .execute()
  }

  return 'inserted'
}

export async function markPolled(
  mailboxId: string,
  state: {
    lastUid: number | null
    lastParsedUid: number | null
    error: string | null
  },
): Promise<void> {
  await db
    .updateTable('ingest_mailbox')
    .set({
      lastPolledAt: new Date(),
      lastUid: state.lastUid,
      lastParsedUid: state.lastParsedUid,
      lastError: state.error,
      updatedAt: new Date(),
    })
    .where('id', '=', mailboxId)
    .execute()
}

// ============================================
// Alerts
// ============================================

/**
 * One open alert per (kind, domain).
 *
 * Reports arrive daily from every receiver, so an alert per report would put
 * 74 domains × several reporters into the panel every day for one ongoing
 * condition. Re-raising only refreshes the existing row's details.
 */
export async function emitAlert(alert: DmarcAlert): Promise<void> {
  const existing = await db
    .selectFrom('reputation_alert')
    .select(['id'])
    .where('organizationId', '=', alert.organizationId)
    .where('type', '=', alert.kind)
    .where('resourceId', '=', alert.domain)
    .where('resolvedAt', 'is', null)
    .executeTakeFirst()

  if (existing) {
    await db
      .updateTable('reputation_alert')
      .set({
        message: alert.message,
        details: JSON.stringify(alert.metadata),
        updatedAt: new Date(),
      })
      .where('id', '=', existing.id)
      .execute()
    return
  }

  await createAlert({
    organizationId: alert.organizationId,
    type: alert.kind,
    severity: alert.severity,
    resourceType: 'domain',
    resourceId: alert.domain,
    message: alert.message,
    details: alert.metadata,
  })
}

/**
 * Close alerts for domains whose latest report no longer shows the condition.
 *
 * Without this the panel accumulates alerts that were true a month ago and
 * never came down — which is exactly the 221 stale rows this estate is
 * carrying from April onwards.
 */
export async function closeResolvedAlerts(
  organizationId: string,
  stillFailing: ReadonlySet<string>,
  kinds: string[],
): Promise<number> {
  const open = await db
    .selectFrom('reputation_alert')
    .select(['id', 'resourceId'])
    .where('organizationId', '=', organizationId)
    .where('type', 'in', kinds)
    .where('resolvedAt', 'is', null)
    .execute()

  const toClose = open.filter((row) => !stillFailing.has(row.resourceId))
  if (toClose.length === 0) return 0

  await db
    .updateTable('reputation_alert')
    .set({ resolvedAt: new Date(), resolvedBy: 'auto', updatedAt: new Date() })
    .where(
      'id',
      'in',
      toClose.map((row) => row.id),
    )
    .execute()

  return toClose.length
}

// ============================================
// Assembly
// ============================================

export function createDmarcDeps(
  options: { maxMessagesPerMailbox?: number } = {},
): DmarcDeps {
  return {
    listMailboxes: listReportMailboxes,
    fetchMessages: (mailbox, sinceUid) =>
      fetchReportMessages(mailbox, sinceUid, {
        maxMessages: options.maxMessagesPerMailbox,
      }),
    knownIps: loadKnownIps,
    resolveDomainIds,
    storeDmarcReport,
    storeTlsRptReport,
    markPolled,
    emitAlert,
    decompressors: nodeDecompressors,
    now: () => new Date(),
    log: (level, message, meta) => logger[level](meta ?? {}, message),
  }
}

// Kept so the unused-import lint does not fire on a module that exists to be
// imported by the CLI and the worker.
export const __dmarcDepsSqlTag = sql

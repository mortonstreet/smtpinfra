/**
 * DMARC aggregate and SMTP TLS report ingestion — pure logic.
 *
 * Every authenticated domain publishes `rua=mailto:dmarc@<domain>`, and until
 * `ingest_mailbox` existed there was no mailbox behind any of them. The
 * platform advertised a feedback address and discarded the feedback. These are
 * the only *external* observations of our sending we can get without a
 * provider relationship: who sends as our domains, and whether receivers
 * accept the alignment.
 *
 * Nothing here touches a database, an IMAP server or a clock — see
 * `dmarc.deps.ts`. The parsers are the part worth testing, and they are
 * testable as string in, object out.
 *
 * On writing the parser rather than shelling out to `parsedmarc`: it is the
 * right tool in a Python shop, but this is a Node deploy and the RFC 7489
 * Appendix C schema has been frozen for a decade. Adding a Python runtime to
 * the image for a parser this size is a worse trade than owning it.
 */

import { XMLParser } from 'fast-xml-parser'

// ============================================
// Types
// ============================================

export interface ReportAttachment {
  filename: string
  content: Uint8Array
}

export interface ReportMessage {
  uid: number
  /** Message-ID, for de-duplicating a report delivered twice. */
  messageId?: string
  subject?: string
  receivedAt: Date
  attachments: ReportAttachment[]
  /** Some reporters inline the XML rather than attaching it. */
  textBody?: string
}

export interface ParsedDmarcRecord {
  sourceIp: string
  count: number
  disposition: string | null
  dkimResult: string | null
  spfResult: string | null
  headerFrom: string | null
  dkimDomain: string | null
  dkimSelector: string | null
  dkimAuthResult: string | null
  spfDomain: string | null
  spfAuthResult: string | null
}

export interface ParsedDmarcReport {
  orgName: string
  orgEmail: string | null
  reportId: string
  dateRangeBegin: Date
  dateRangeEnd: Date
  policyDomain: string
  policyP: string | null
  policySp: string | null
  policyPct: number | null
  policyAdkim: string | null
  policyAspf: string | null
  records: ParsedDmarcRecord[]
}

export interface ParsedTlsRptFailure {
  resultType: string
  sendingMtaIp: string | null
  receivingMxHostname: string | null
  receivingIp: string | null
  failedSessionCount: number
  additionalInfo: string | null
}

export interface ParsedTlsRptReport {
  orgName: string
  contactInfo: string | null
  reportId: string
  dateRangeBegin: Date
  dateRangeEnd: Date
  policyDomain: string
  policyType: string | null
  totalSuccessful: number
  totalFailed: number
  failures: ParsedTlsRptFailure[]
}

/** A record after the estate's own IP list has been applied to it. */
export interface ClassifiedRecord extends ParsedDmarcRecord {
  isKnownSource: boolean
  aligned: boolean
}

export interface DmarcRollup {
  totalMessages: number
  passingMessages: number
  failingMessages: number
  failingKnown: number
  failingUnknown: number
}

export type DmarcAlertKind =
  | 'dmarc_spoofing'
  | 'dmarc_own_source_failing'
  | 'tlsrpt_failure'

export interface DmarcAlert {
  kind: DmarcAlertKind
  organizationId: string
  domain: string
  severity: 'critical' | 'warning'
  message: string
  metadata: Record<string, unknown>
}

// ============================================
// Decoding
// ============================================

const GZIP_MAGIC = [0x1f, 0x8b]
const ZIP_MAGIC = [0x50, 0x4b]

function startsWith(bytes: Uint8Array, magic: number[]): boolean {
  if (bytes.length < magic.length) return false
  return magic.every((b, i) => bytes[i] === b)
}

/**
 * Decompression ports. Node's `zlib` is synchronous and builtin for gzip;
 * zip needs `fflate`. Both are injected so the parsers stay free of I/O
 * modules and the tests do not need real archives to exercise the dispatch.
 */
export interface Decompressors {
  gunzip(bytes: Uint8Array): Uint8Array
  unzipFirstEntry(bytes: Uint8Array): Uint8Array
}

/**
 * Report bodies arrive gzipped, zipped or plain, and the filename is not
 * reliable: reporters send `.xml.gz` that is really a zip, and at least one
 * sends `.gz` with no compression at all. Magic bytes decide; the extension is
 * only a fallback for the plain case.
 */
export function decodeReportBody(
  attachment: ReportAttachment,
  dec: Decompressors,
): string {
  const { content } = attachment

  if (startsWith(content, GZIP_MAGIC)) {
    return new TextDecoder().decode(dec.gunzip(content))
  }
  if (startsWith(content, ZIP_MAGIC)) {
    return new TextDecoder().decode(dec.unzipFirstEntry(content))
  }
  return new TextDecoder().decode(content)
}

export type ReportKind = 'dmarc' | 'tlsrpt' | 'unknown'

/**
 * Which parser a decoded body belongs to.
 *
 * Both report types land in the same mailbox in practice — `rua=` and
 * `rua=mailto:` for TLS-RPT are commonly pointed at the same address, and
 * several reporters ignore the distinction anyway. Sniffing the content is
 * more reliable than trusting either the filename or which mailbox it arrived
 * in.
 */
export function classifyReportBody(body: string): ReportKind {
  const head = body.slice(0, 2048)
  if (/<feedback[\s>]/i.test(head)) return 'dmarc'
  if (/"policies"\s*:/.test(head) || /"report-id"\s*:/.test(head)) {
    return 'tlsrpt'
  }
  return 'unknown'
}

// ============================================
// XML helpers
// ============================================

const parser = new XMLParser({
  ignoreAttributes: true,
  parseTagValue: false,
  trimValues: true,
})

/**
 * fast-xml-parser collapses a single repeated element into a scalar rather
 * than a one-element array. A report with exactly one `<record>` — which is
 * most of them, for a low-volume domain — therefore arrives as an object where
 * a busy domain's arrives as an array. Every repeated element is normalised
 * through here so the callers never see both shapes.
 */
function asArray<T>(value: unknown): T[] {
  if (value === undefined || value === null) return []
  return (Array.isArray(value) ? value : [value]) as T[]
}

function str(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value === 'object') return null
  const s = String(value).trim()
  return s === '' ? null : s
}

function num(value: unknown): number | null {
  const s = str(value)
  if (s === null) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

/**
 * Report date ranges are unix seconds, and every reporter emits them as a
 * string. Some emit milliseconds; a `begin` in the year 56000 is the tell, so
 * anything past a plausible ceiling is divided down rather than stored as a
 * date that breaks every range query it touches.
 */
export function parseEpoch(value: unknown): Date | null {
  const n = num(value)
  if (n === null || n <= 0) return null
  const seconds = n > 100_000_000_000 ? Math.floor(n / 1000) : n
  const d = new Date(seconds * 1000)
  return Number.isNaN(d.getTime()) ? null : d
}

// ============================================
// DMARC aggregate parser
// ============================================

export class ReportParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ReportParseError'
  }
}

export function parseAggregateReport(xml: string): ParsedDmarcReport {
  let doc: Record<string, unknown>
  try {
    doc = parser.parse(xml) as Record<string, unknown>
  } catch (error) {
    throw new ReportParseError(
      `XML is not well-formed: ${error instanceof Error ? error.message : error}`,
    )
  }

  const feedback = doc?.feedback as Record<string, unknown> | undefined
  if (!feedback) throw new ReportParseError('no <feedback> element')

  const meta = (feedback.report_metadata ?? {}) as Record<string, unknown>
  const range = (meta.date_range ?? {}) as Record<string, unknown>
  const policy = (feedback.policy_published ?? {}) as Record<string, unknown>

  const orgName = str(meta.org_name)
  const reportId = str(meta.report_id)
  const begin = parseEpoch(range.begin)
  const end = parseEpoch(range.end)
  const policyDomain = str(policy.domain)

  // These five are what make a report addressable. A report missing any of
  // them cannot be stored without either inventing a key or silently
  // overwriting a different report, so it is rejected loudly and left in the
  // mailbox for a human rather than half-ingested.
  if (!orgName) throw new ReportParseError('missing report_metadata/org_name')
  if (!reportId) throw new ReportParseError('missing report_metadata/report_id')
  if (!begin) throw new ReportParseError('missing or invalid date_range/begin')
  if (!end) throw new ReportParseError('missing or invalid date_range/end')
  if (!policyDomain) {
    throw new ReportParseError('missing policy_published/domain')
  }

  const records = asArray<Record<string, unknown>>(feedback.record).map(
    parseRecord,
  )

  return {
    orgName,
    // Microsoft's "Enterprise Outlook" reports frequently omit the email.
    orgEmail: str(meta.email),
    reportId,
    dateRangeBegin: begin,
    dateRangeEnd: end,
    policyDomain: policyDomain.toLowerCase(),
    policyP: str(policy.p),
    policySp: str(policy.sp),
    policyPct: num(policy.pct),
    policyAdkim: str(policy.adkim),
    policyAspf: str(policy.aspf),
    records,
  }
}

function parseRecord(record: Record<string, unknown>): ParsedDmarcRecord {
  const row = (record.row ?? {}) as Record<string, unknown>
  const evaluated = (row.policy_evaluated ?? {}) as Record<string, unknown>
  const identifiers = (record.identifiers ?? {}) as Record<string, unknown>
  const auth = (record.auth_results ?? {}) as Record<string, unknown>

  // A message can be signed several times — a domain key plus a forwarder's.
  // The one that matters for alignment is a passing signature over the header
  // From domain, so a passing result is preferred over the first listed.
  const dkims = asArray<Record<string, unknown>>(auth.dkim)
  const dkim =
    dkims.find((d) => str(d.result)?.toLowerCase() === 'pass') ?? dkims[0]
  const spfs = asArray<Record<string, unknown>>(auth.spf)
  const spf =
    spfs.find((s) => str(s.result)?.toLowerCase() === 'pass') ?? spfs[0]

  return {
    sourceIp: str(row.source_ip) ?? '',
    count: num(row.count) ?? 0,
    disposition: str(evaluated.disposition),
    dkimResult: str(evaluated.dkim)?.toLowerCase() ?? null,
    spfResult: str(evaluated.spf)?.toLowerCase() ?? null,
    headerFrom: str(identifiers.header_from)?.toLowerCase() ?? null,
    dkimDomain: dkim ? (str(dkim.domain)?.toLowerCase() ?? null) : null,
    dkimSelector: dkim ? str(dkim.selector) : null,
    dkimAuthResult: dkim ? (str(dkim.result)?.toLowerCase() ?? null) : null,
    spfDomain: spf ? (str(spf.domain)?.toLowerCase() ?? null) : null,
    spfAuthResult: spf ? (str(spf.result)?.toLowerCase() ?? null) : null,
  }
}

// ============================================
// TLS-RPT parser (RFC 8460 — JSON)
// ============================================

export function parseTlsRptReport(json: string): ParsedTlsRptReport {
  let doc: Record<string, unknown>
  try {
    doc = JSON.parse(json) as Record<string, unknown>
  } catch (error) {
    throw new ReportParseError(
      `not valid JSON: ${error instanceof Error ? error.message : error}`,
    )
  }

  const orgName = str(doc['organization-name'])
  const reportId = str(doc['report-id'])
  const range = (doc['date-range'] ?? {}) as Record<string, unknown>

  // RFC 8460 dates are RFC 3339 strings, not epochs — the one structural
  // difference from DMARC that catches a shared parser out.
  const begin = parseRfc3339(range['start-datetime'])
  const end = parseRfc3339(range['end-datetime'])

  if (!orgName) throw new ReportParseError('missing organization-name')
  if (!reportId) throw new ReportParseError('missing report-id')
  if (!begin) throw new ReportParseError('missing or invalid start-datetime')
  if (!end) throw new ReportParseError('missing or invalid end-datetime')

  const policies = asArray<Record<string, unknown>>(doc.policies)
  if (policies.length === 0) throw new ReportParseError('no policies')

  // One row per report, aggregating its policies. A TLS report covers one
  // recipient domain in practice, and splitting per policy would key on a
  // field the RFC does not require to be unique.
  const first = (policies[0].policy ?? {}) as Record<string, unknown>
  const policyDomain =
    str(first['policy-domain']) ?? str(doc['policy-domain']) ?? ''
  if (!policyDomain) throw new ReportParseError('missing policy-domain')

  let totalSuccessful = 0
  let totalFailed = 0
  const failures: ParsedTlsRptFailure[] = []

  for (const entry of policies) {
    const summary = (entry.summary ?? {}) as Record<string, unknown>
    totalSuccessful += num(summary['total-successful-session-count']) ?? 0
    totalFailed += num(summary['total-failure-session-count']) ?? 0

    for (const detail of asArray<Record<string, unknown>>(
      entry['failure-details'],
    )) {
      const resultType = str(detail['result-type'])
      if (!resultType) continue
      failures.push({
        resultType,
        sendingMtaIp: str(detail['sending-mta-ip']),
        receivingMxHostname: str(detail['receiving-mx-hostname']),
        receivingIp: str(detail['receiving-ip']),
        failedSessionCount: num(detail['failed-session-count']) ?? 0,
        additionalInfo:
          str(detail['additional-information']) ??
          str(detail['failure-reason-code']),
      })
    }
  }

  return {
    orgName,
    contactInfo: str(doc['contact-info']),
    reportId,
    dateRangeBegin: begin,
    dateRangeEnd: end,
    policyDomain: policyDomain.toLowerCase(),
    policyType: str(first['policy-type']),
    totalSuccessful,
    totalFailed,
    failures,
  }
}

function parseRfc3339(value: unknown): Date | null {
  const s = str(value)
  if (!s) return null
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d
}

// ============================================
// Classification and rollup
// ============================================

/**
 * DMARC passes when *either* identifier aligns and passes — it is not an AND.
 *
 * `policy_evaluated` already reports the aligned results, which is the
 * distinction that makes this one line rather than a re-implementation of
 * relaxed/strict alignment: `auth_results` says whether SPF passed at all,
 * `policy_evaluated` says whether it passed *and* aligned with the header
 * From. Recomputing alignment from `auth_results` would also mean guessing at
 * the organizational domain, which needs a public-suffix list.
 */
export function isAligned(record: ParsedDmarcRecord): boolean {
  return record.dkimResult === 'pass' || record.spfResult === 'pass'
}

export function classifyRecords(
  records: ParsedDmarcRecord[],
  knownIps: ReadonlySet<string>,
): ClassifiedRecord[] {
  return records.map((record) => ({
    ...record,
    isKnownSource: knownIps.has(record.sourceIp),
    aligned: isAligned(record),
  }))
}

export function rollup(records: ClassifiedRecord[]): DmarcRollup {
  let total = 0
  let passing = 0
  let failingKnown = 0
  let failingUnknown = 0

  for (const record of records) {
    total += record.count
    if (record.aligned) {
      passing += record.count
    } else if (record.isKnownSource) {
      failingKnown += record.count
    } else {
      failingUnknown += record.count
    }
  }

  return {
    totalMessages: total,
    passingMessages: passing,
    failingMessages: failingKnown + failingUnknown,
    failingKnown,
    failingUnknown,
  }
}

/**
 * How many failing messages from an unknown source it takes to be worth
 * paging about.
 *
 * Not zero. Every domain sees a trickle of unaligned mail from forwarders,
 * mailing lists and backscatter, and a threshold of zero would fire on all 74
 * domains permanently — which is the same as no alert at all. This is the
 * level at which someone is running a campaign, not a list rewriting a header.
 */
export const SPOOFING_MESSAGE_THRESHOLD = 50

/**
 * Failures from our own IPs are a different alert with a different fix, and at
 * a much lower threshold: if a host we run is emitting unaligned mail at all,
 * its signing or SPF is broken and every message it sends is at risk.
 */
export const OWN_SOURCE_FAILURE_THRESHOLD = 5

export function buildAlerts(
  organizationId: string,
  report: ParsedDmarcReport,
  records: ClassifiedRecord[],
  totals: DmarcRollup,
): DmarcAlert[] {
  const alerts: DmarcAlert[] = []

  if (totals.failingUnknown >= SPOOFING_MESSAGE_THRESHOLD) {
    const sources = topSources(
      records.filter((r) => !r.aligned && !r.isKnownSource),
    )
    alerts.push({
      kind: 'dmarc_spoofing',
      organizationId,
      domain: report.policyDomain,
      severity: 'critical',
      message:
        `${totals.failingUnknown} messages claiming to be from ` +
        `${report.policyDomain} failed DMARC from IPs we do not own ` +
        `(reported by ${report.orgName}).`,
      metadata: {
        reporter: report.orgName,
        reportId: report.reportId,
        failingUnknown: totals.failingUnknown,
        totalMessages: totals.totalMessages,
        topSources: sources,
        // The remedy differs from the own-source case and the alert has to
        // say which one it is, because "DMARC failures" alone leads people to
        // loosen the policy — the exact opposite of the right move here.
        remedy: 'tighten policy / investigate sender',
      },
    })
  }

  if (totals.failingKnown >= OWN_SOURCE_FAILURE_THRESHOLD) {
    const sources = topSources(
      records.filter((r) => !r.aligned && r.isKnownSource),
    )
    alerts.push({
      kind: 'dmarc_own_source_failing',
      organizationId,
      domain: report.policyDomain,
      severity: 'critical',
      message:
        `${totals.failingKnown} messages from our own IPs failed DMARC for ` +
        `${report.policyDomain} (reported by ${report.orgName}). ` +
        `Signing or SPF is broken on those hosts.`,
      metadata: {
        reporter: report.orgName,
        reportId: report.reportId,
        failingKnown: totals.failingKnown,
        topSources: sources,
        remedy: 'fix DKIM signing or SPF on the listed hosts',
      },
    })
  }

  return alerts
}

function topSources(
  records: ClassifiedRecord[],
  limit = 5,
): Array<{
  ip: string
  count: number
  dkim: string | null
  spf: string | null
}> {
  const byIp = new Map<
    string,
    { ip: string; count: number; dkim: string | null; spf: string | null }
  >()
  for (const record of records) {
    const existing = byIp.get(record.sourceIp)
    if (existing) {
      existing.count += record.count
    } else {
      byIp.set(record.sourceIp, {
        ip: record.sourceIp,
        count: record.count,
        dkim: record.dkimAuthResult,
        spf: record.spfAuthResult,
      })
    }
  }
  return [...byIp.values()].sort((a, b) => b.count - a.count).slice(0, limit)
}

export function buildTlsAlerts(
  organizationId: string,
  report: ParsedTlsRptReport,
): DmarcAlert[] {
  if (report.totalFailed === 0) return []

  // A handful of failed sessions against thousands is normal internet weather
  // — a transient handshake, a receiver rotating a certificate. A failure
  // *rate* is the signal; a raw count just tracks volume.
  const attempted = report.totalSuccessful + report.totalFailed
  const rate = attempted === 0 ? 0 : report.totalFailed / attempted
  if (rate < 0.1 || report.totalFailed < 10) return []

  const byType = new Map<string, number>()
  for (const failure of report.failures) {
    byType.set(
      failure.resultType,
      (byType.get(failure.resultType) ?? 0) + failure.failedSessionCount,
    )
  }

  return [
    {
      kind: 'tlsrpt_failure',
      organizationId,
      domain: report.policyDomain,
      severity: 'warning',
      message:
        `${report.totalFailed} of ${attempted} TLS sessions to ` +
        `${report.policyDomain} failed (${Math.round(rate * 100)}%), ` +
        `reported by ${report.orgName}.`,
      metadata: {
        reporter: report.orgName,
        reportId: report.reportId,
        totalFailed: report.totalFailed,
        totalSuccessful: report.totalSuccessful,
        failureRate: rate,
        byResultType: Object.fromEntries(byType),
      },
    },
  ]
}

// ============================================
// Ports
// ============================================

export interface IngestMailboxRef {
  id: string
  organizationId: string
  address: string
  role: string
  domainId: string | null
  lastUid: number | null
  lastParsedUid: number | null
}

export interface StoredReportKey {
  orgName: string
  reportId: string
}

export interface DmarcDeps {
  /** Role mailboxes to poll, already filtered to active ones with credentials. */
  listMailboxes(organizationId: string): Promise<IngestMailboxRef[]>
  /** Messages above `sinceUid`, newest-safe ordering not required. */
  fetchMessages(
    mailbox: IngestMailboxRef,
    sinceUid: number | null,
  ): Promise<ReportMessage[]>
  /** Every IP the estate sends from, for the known/unknown split. */
  knownIps(organizationId: string): Promise<ReadonlySet<string>>
  /** domain name (lowercased) -> domain.id, for the ones we hold. */
  resolveDomainIds(
    organizationId: string,
    domains: string[],
  ): Promise<ReadonlyMap<string, string>>
  storeDmarcReport(input: {
    organizationId: string
    domainId: string | null
    ingestMailboxId: string
    receivedAt: Date
    report: ParsedDmarcReport
    records: ClassifiedRecord[]
    totals: DmarcRollup
  }): Promise<'inserted' | 'duplicate'>
  storeTlsRptReport(input: {
    organizationId: string
    domainId: string | null
    ingestMailboxId: string
    receivedAt: Date
    report: ParsedTlsRptReport
  }): Promise<'inserted' | 'duplicate'>
  markPolled(
    mailboxId: string,
    state: {
      lastUid: number | null
      lastParsedUid: number | null
      error: string | null
    },
  ): Promise<void>
  emitAlert(alert: DmarcAlert): Promise<void>
  decompressors: Decompressors
  now(): Date
  log(
    level: 'info' | 'warn' | 'error',
    message: string,
    meta?: Record<string, unknown>,
  ): void
}

export interface IngestSummary {
  mailboxesPolled: number
  mailboxesFailed: number
  messagesSeen: number
  dmarcInserted: number
  dmarcDuplicate: number
  tlsInserted: number
  tlsDuplicate: number
  unparseable: number
  alerts: number
  errors: Array<{ mailbox: string; error: string }>
}

// ============================================
// Orchestration
// ============================================

/**
 * Poll every role mailbox and ingest what it holds.
 *
 * Errors are per-mailbox, not per-run. There are 74 of these and one
 * unreachable host must not stop the other 73 — the first version of the
 * bootstrap CLI failed that way and it took a second run to notice.
 */
export async function ingestReports(
  deps: DmarcDeps,
  organizationId: string,
  options: { dryRun?: boolean; limit?: number } = {},
): Promise<IngestSummary> {
  const summary: IngestSummary = {
    mailboxesPolled: 0,
    mailboxesFailed: 0,
    messagesSeen: 0,
    dmarcInserted: 0,
    dmarcDuplicate: 0,
    tlsInserted: 0,
    tlsDuplicate: 0,
    unparseable: 0,
    alerts: 0,
    errors: [],
  }

  const mailboxes = await deps.listMailboxes(organizationId)
  const selected = options.limit ? mailboxes.slice(0, options.limit) : mailboxes
  if (selected.length === 0) return summary

  const knownIps = await deps.knownIps(organizationId)

  for (const mailbox of selected) {
    try {
      // Resume from the last *parsed* UID, not the last fetched one. A report
      // that failed to parse is left behind the bookmark so a fixed parser
      // picks it up on the next run; moving the bookmark past it would lose it
      // permanently and silently.
      const since = mailbox.lastParsedUid ?? mailbox.lastUid
      const messages = await deps.fetchMessages(mailbox, since)
      summary.messagesSeen += messages.length

      let highestUid = since
      let highestParsed = since

      for (const message of messages) {
        const outcome = await ingestMessage(
          deps,
          mailbox,
          message,
          knownIps,
          organizationId,
          summary,
          options.dryRun ?? false,
        )
        highestUid = Math.max(highestUid ?? 0, message.uid)
        if (outcome === 'parsed') {
          highestParsed = Math.max(highestParsed ?? 0, message.uid)
        }
      }

      if (!options.dryRun) {
        await deps.markPolled(mailbox.id, {
          lastUid: highestUid,
          lastParsedUid: highestParsed,
          error: null,
        })
      }
      summary.mailboxesPolled += 1
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      summary.mailboxesFailed += 1
      summary.errors.push({ mailbox: mailbox.address, error: msg })
      deps.log('warn', 'Report mailbox poll failed', {
        mailbox: mailbox.address,
        error: msg,
      })
      if (!options.dryRun) {
        await deps
          .markPolled(mailbox.id, {
            lastUid: mailbox.lastUid,
            lastParsedUid: mailbox.lastParsedUid,
            error: msg,
          })
          .catch(() => {})
      }
    }
  }

  return summary
}

async function ingestMessage(
  deps: DmarcDeps,
  mailbox: IngestMailboxRef,
  message: ReportMessage,
  knownIps: ReadonlySet<string>,
  organizationId: string,
  summary: IngestSummary,
  dryRun: boolean,
): Promise<'parsed' | 'unparseable'> {
  const bodies: string[] = []

  for (const attachment of message.attachments) {
    try {
      bodies.push(decodeReportBody(attachment, deps.decompressors))
    } catch (error) {
      deps.log('warn', 'Could not decompress report attachment', {
        mailbox: mailbox.address,
        filename: attachment.filename,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
  // Some reporters inline the XML in the body rather than attaching it.
  if (bodies.length === 0 && message.textBody) bodies.push(message.textBody)

  let parsedAny = false

  for (const body of bodies) {
    const kind = classifyReportBody(body)
    try {
      if (kind === 'dmarc') {
        await ingestDmarcBody(
          deps,
          mailbox,
          message,
          body,
          knownIps,
          organizationId,
          summary,
          dryRun,
        )
        parsedAny = true
      } else if (kind === 'tlsrpt') {
        await ingestTlsBody(
          deps,
          mailbox,
          message,
          body,
          organizationId,
          summary,
          dryRun,
        )
        parsedAny = true
      } else {
        deps.log('warn', 'Unrecognised report body', {
          mailbox: mailbox.address,
          uid: message.uid,
          subject: message.subject,
        })
      }
    } catch (error) {
      deps.log('warn', 'Report parse failed', {
        mailbox: mailbox.address,
        uid: message.uid,
        kind,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  if (!parsedAny) summary.unparseable += 1
  return parsedAny ? 'parsed' : 'unparseable'
}

async function ingestDmarcBody(
  deps: DmarcDeps,
  mailbox: IngestMailboxRef,
  message: ReportMessage,
  body: string,
  knownIps: ReadonlySet<string>,
  organizationId: string,
  summary: IngestSummary,
  dryRun: boolean,
): Promise<void> {
  const report = parseAggregateReport(body)
  const records = classifyRecords(report.records, knownIps)
  const totals = rollup(records)

  const domainIds = await deps.resolveDomainIds(organizationId, [
    report.policyDomain,
  ])
  const domainId = domainIds.get(report.policyDomain) ?? null

  if (dryRun) {
    summary.dmarcInserted += 1
    return
  }

  const outcome = await deps.storeDmarcReport({
    organizationId,
    domainId,
    ingestMailboxId: mailbox.id,
    receivedAt: message.receivedAt,
    report,
    records,
    totals,
  })

  if (outcome === 'inserted') {
    summary.dmarcInserted += 1
    // Alerts only on a first insert. A report re-delivered — which happens
    // whenever a mailbox is re-polled from a reset UID — must not page again
    // for the same twenty-four hours of mail.
    for (const alert of buildAlerts(organizationId, report, records, totals)) {
      await deps.emitAlert(alert)
      summary.alerts += 1
    }
  } else {
    summary.dmarcDuplicate += 1
  }
}

async function ingestTlsBody(
  deps: DmarcDeps,
  mailbox: IngestMailboxRef,
  message: ReportMessage,
  body: string,
  organizationId: string,
  summary: IngestSummary,
  dryRun: boolean,
): Promise<void> {
  const report = parseTlsRptReport(body)
  const domainIds = await deps.resolveDomainIds(organizationId, [
    report.policyDomain,
  ])
  const domainId = domainIds.get(report.policyDomain) ?? null

  if (dryRun) {
    summary.tlsInserted += 1
    return
  }

  const outcome = await deps.storeTlsRptReport({
    organizationId,
    domainId,
    ingestMailboxId: mailbox.id,
    receivedAt: message.receivedAt,
    report,
  })

  if (outcome === 'inserted') {
    summary.tlsInserted += 1
    for (const alert of buildTlsAlerts(organizationId, report)) {
      await deps.emitAlert(alert)
      summary.alerts += 1
    }
  } else {
    summary.tlsDuplicate += 1
  }
}

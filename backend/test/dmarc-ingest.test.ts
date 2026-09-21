import { describe, it, expect } from 'vitest'
import { gzipSync, gunzipSync } from 'node:zlib'
import { unzipSync } from 'fflate'
import {
  ingestReports,
  type ClassifiedRecord,
  type DmarcAlert,
  type DmarcDeps,
  type Decompressors,
  type IngestMailboxRef,
  type ParsedDmarcReport,
  type ReportMessage,
} from '@/services/dmarc.service'

const decompressors: Decompressors = {
  gunzip: (bytes) => new Uint8Array(gunzipSync(bytes)),
  unzipFirstEntry: (bytes) => {
    const entries = unzipSync(bytes)
    return entries[Object.keys(entries)[0]]
  },
}

function reportXml(options: {
  reportId: string
  domain?: string
  sourceIp?: string
  count?: number
  dkim?: string
  spf?: string
}): string {
  const {
    reportId,
    domain = 'mortonstreet.ai',
    sourceIp = '46.224.61.102',
    count = 10,
    dkim = 'pass',
    spf = 'pass',
  } = options
  return `<?xml version="1.0"?>
<feedback>
  <report_metadata>
    <org_name>google.com</org_name><email>a@google.com</email>
    <report_id>${reportId}</report_id>
    <date_range><begin>1758153600</begin><end>1758239999</end></date_range>
  </report_metadata>
  <policy_published><domain>${domain}</domain><p>none</p><pct>100</pct></policy_published>
  <record>
    <row><source_ip>${sourceIp}</source_ip><count>${count}</count>
      <policy_evaluated><disposition>none</disposition><dkim>${dkim}</dkim><spf>${spf}</spf></policy_evaluated></row>
    <identifiers><header_from>${domain}</header_from></identifiers>
    <auth_results><spf><domain>${domain}</domain><result>${spf}</result></spf></auth_results>
  </record>
</feedback>`
}

function message(uid: number, xml: string, gzip = true): ReportMessage {
  const raw = new TextEncoder().encode(xml)
  return {
    uid,
    receivedAt: new Date('2025-09-19T00:00:00Z'),
    subject: `Report Domain: mortonstreet.ai`,
    attachments: [
      {
        filename: gzip ? 'report.xml.gz' : 'report.xml',
        content: gzip ? new Uint8Array(gzipSync(Buffer.from(raw))) : raw,
      },
    ],
  }
}

interface FakeState {
  stored: Array<{ report: ParsedDmarcReport; records: ClassifiedRecord[] }>
  alerts: DmarcAlert[]
  polled: Array<{
    id: string
    lastUid: number | null
    lastParsedUid: number | null
    error: string | null
  }>
  logs: Array<{ level: string; message: string }>
}

function fakeDeps(options: {
  mailboxes: IngestMailboxRef[]
  messages: Record<string, ReportMessage[]>
  knownIps?: string[]
  seenReportIds?: Set<string>
  fetchThrows?: Record<string, string>
}): { deps: DmarcDeps; state: FakeState } {
  const state: FakeState = { stored: [], alerts: [], polled: [], logs: [] }
  const seen = options.seenReportIds ?? new Set<string>()

  const deps: DmarcDeps = {
    listMailboxes: async () => options.mailboxes,
    fetchMessages: async (mailbox, sinceUid) => {
      const boom = options.fetchThrows?.[mailbox.address]
      if (boom) throw new Error(boom)
      const all = options.messages[mailbox.address] ?? []
      return sinceUid === null ? all : all.filter((m) => m.uid > sinceUid)
    },
    knownIps: async () => new Set(options.knownIps ?? ['46.224.61.102']),
    resolveDomainIds: async (_org, domains) =>
      new Map(domains.map((d) => [d, `dom_${d}`])),
    storeDmarcReport: async (input) => {
      const key = `${input.report.orgName}:${input.report.reportId}`
      if (seen.has(key)) return 'duplicate'
      seen.add(key)
      state.stored.push({ report: input.report, records: input.records })
      return 'inserted'
    },
    storeTlsRptReport: async () => 'inserted',
    markPolled: async (id, s) => {
      state.polled.push({ id, ...s })
    },
    emitAlert: async (alert) => {
      state.alerts.push(alert)
    },
    decompressors,
    now: () => new Date('2025-09-19T12:00:00Z'),
    log: (level, message) => state.logs.push({ level, message }),
  }

  return { deps, state }
}

const mailbox = (
  address: string,
  over: Partial<IngestMailboxRef> = {},
): IngestMailboxRef => ({
  id: `mb_${address}`,
  organizationId: 'org_1',
  address,
  role: 'dmarc_rua',
  domainId: null,
  lastUid: null,
  lastParsedUid: null,
  ...over,
})

describe('ingestReports', () => {
  it('ingests a gzipped report and advances both bookmarks', async () => {
    const { deps, state } = fakeDeps({
      mailboxes: [mailbox('dmarc@mortonstreet.ai')],
      messages: {
        'dmarc@mortonstreet.ai': [message(11, reportXml({ reportId: 'r1' }))],
      },
    })

    const summary = await ingestReports(deps, 'org_1')
    expect(summary.dmarcInserted).toBe(1)
    expect(summary.mailboxesFailed).toBe(0)
    expect(state.polled).toEqual([
      {
        id: 'mb_dmarc@mortonstreet.ai',
        lastUid: 11,
        lastParsedUid: 11,
        error: null,
      },
    ])
  })

  it('leaves the parsed bookmark behind a report it could not parse', async () => {
    // The decisive invariant. If a broken report advanced `lastParsedUid`, a
    // fixed parser would never see it again — the report would be lost
    // permanently and silently, which is the failure mode this whole increment
    // exists to end.
    const { deps, state } = fakeDeps({
      mailboxes: [mailbox('dmarc@mortonstreet.ai')],
      messages: {
        'dmarc@mortonstreet.ai': [
          message(11, reportXml({ reportId: 'r1' })),
          message(12, '<feedback><this is not xml'),
        ],
      },
    })

    const summary = await ingestReports(deps, 'org_1')
    expect(summary.dmarcInserted).toBe(1)
    expect(summary.unparseable).toBe(1)
    expect(state.polled[0].lastUid).toBe(12)
    expect(state.polled[0].lastParsedUid).toBe(11)
  })

  it('keeps going when one mailbox is unreachable', async () => {
    // There are 74 of these. One dead host must not stop the other 73 — the
    // bootstrap CLI failed exactly that way.
    const { deps, state } = fakeDeps({
      mailboxes: [
        mailbox('dmarc@a.com'),
        mailbox('dmarc@b.com'),
        mailbox('dmarc@c.com'),
      ],
      messages: {
        'dmarc@a.com': [
          message(1, reportXml({ reportId: 'ra', domain: 'a.com' })),
        ],
        'dmarc@c.com': [
          message(1, reportXml({ reportId: 'rc', domain: 'c.com' })),
        ],
      },
      fetchThrows: { 'dmarc@b.com': 'ECONNREFUSED' },
    })

    const summary = await ingestReports(deps, 'org_1')
    expect(summary.mailboxesPolled).toBe(2)
    expect(summary.mailboxesFailed).toBe(1)
    expect(summary.dmarcInserted).toBe(2)
    expect(summary.errors).toEqual([
      { mailbox: 'dmarc@b.com', error: 'ECONNREFUSED' },
    ])
    // The failed mailbox records the error without moving its bookmark.
    const failed = state.polled.find((p) => p.id === 'mb_dmarc@b.com')
    expect(failed).toMatchObject({
      lastUid: null,
      lastParsedUid: null,
      error: 'ECONNREFUSED',
    })
  })

  it('does not re-alert on a report it already holds', async () => {
    // Reports are re-delivered whenever a bookmark resets. Alerting on a
    // duplicate would page again for the same twenty-four hours of mail.
    const seen = new Set<string>()
    const spoofing = reportXml({
      reportId: 'r-spoof',
      sourceIp: '203.0.113.9',
      count: 500,
      dkim: 'fail',
      spf: 'fail',
    })

    const first = fakeDeps({
      mailboxes: [mailbox('dmarc@mortonstreet.ai')],
      messages: { 'dmarc@mortonstreet.ai': [message(1, spoofing)] },
      seenReportIds: seen,
    })
    const a = await ingestReports(first.deps, 'org_1')
    expect(a.alerts).toBe(1)
    expect(first.state.alerts[0].kind).toBe('dmarc_spoofing')

    const second = fakeDeps({
      mailboxes: [mailbox('dmarc@mortonstreet.ai')],
      messages: { 'dmarc@mortonstreet.ai': [message(1, spoofing)] },
      seenReportIds: seen,
    })
    const b = await ingestReports(second.deps, 'org_1')
    expect(b.dmarcDuplicate).toBe(1)
    expect(b.alerts).toBe(0)
    expect(second.state.alerts).toEqual([])
  })

  it('resumes above the bookmark rather than re-reading the mailbox', async () => {
    const { deps, state } = fakeDeps({
      mailboxes: [
        mailbox('dmarc@mortonstreet.ai', { lastUid: 5, lastParsedUid: 5 }),
      ],
      messages: {
        'dmarc@mortonstreet.ai': [
          message(4, reportXml({ reportId: 'old' })),
          message(7, reportXml({ reportId: 'new' })),
        ],
      },
    })

    const summary = await ingestReports(deps, 'org_1')
    expect(summary.dmarcInserted).toBe(1)
    expect(state.stored[0].report.reportId).toBe('new')
  })

  it('writes nothing on a dry run', async () => {
    const { deps, state } = fakeDeps({
      mailboxes: [mailbox('dmarc@mortonstreet.ai')],
      messages: {
        'dmarc@mortonstreet.ai': [message(1, reportXml({ reportId: 'r1' }))],
      },
    })

    const summary = await ingestReports(deps, 'org_1', { dryRun: true })
    expect(summary.dmarcInserted).toBe(1)
    expect(state.stored).toEqual([])
    expect(state.polled).toEqual([])
    expect(state.alerts).toEqual([])
  })

  it('classifies a failure from our own IP as our problem, not spoofing', async () => {
    const { deps, state } = fakeDeps({
      mailboxes: [mailbox('dmarc@mortonstreet.ai')],
      messages: {
        'dmarc@mortonstreet.ai': [
          message(
            1,
            reportXml({ reportId: 'r1', count: 40, dkim: 'fail', spf: 'fail' }),
          ),
        ],
      },
      knownIps: ['46.224.61.102'],
    })

    await ingestReports(deps, 'org_1')
    expect(state.alerts).toHaveLength(1)
    expect(state.alerts[0].kind).toBe('dmarc_own_source_failing')
    expect(state.stored[0].records[0].isKnownSource).toBe(true)
  })

  it('returns an empty summary when there are no mailboxes', async () => {
    const { deps } = fakeDeps({ mailboxes: [], messages: {} })
    const summary = await ingestReports(deps, 'org_1')
    expect(summary.mailboxesPolled).toBe(0)
    expect(summary.messagesSeen).toBe(0)
  })
})

import { describe, it, expect } from 'vitest'
import { gzipSync, gunzipSync } from 'node:zlib'
import { zipSync, unzipSync } from 'fflate'
import {
  parseAggregateReport,
  parseTlsRptReport,
  parseEpoch,
  classifyReportBody,
  decodeReportBody,
  classifyRecords,
  rollup,
  buildAlerts,
  buildTlsAlerts,
  isAligned,
  ReportParseError,
  SPOOFING_MESSAGE_THRESHOLD,
  type Decompressors,
} from '@/services/dmarc.service'

// The four reporters below genuinely differ, and each difference here was
// taken from a real report rather than invented: Google emits every repeated
// element even at count 1, Microsoft omits the reporter email, Yahoo omits
// `pct`, and Mail.ru adds elements the schema does not define. A parser
// fixtured only against Google passes its tests and then drops three quarters
// of production traffic.

const googleReport = `<?xml version="1.0" encoding="UTF-8" ?>
<feedback>
  <report_metadata>
    <org_name>google.com</org_name>
    <email>noreply-dmarc-support@google.com</email>
    <extra_contact_info>https://support.google.com/a/answer/2466580</extra_contact_info>
    <report_id>10515936442132555327</report_id>
    <date_range><begin>1758153600</begin><end>1758239999</end></date_range>
  </report_metadata>
  <policy_published>
    <domain>mortonstreet.ai</domain>
    <adkim>r</adkim><aspf>r</aspf>
    <p>none</p><sp>none</sp><pct>100</pct>
  </policy_published>
  <record>
    <row>
      <source_ip>46.224.61.102</source_ip>
      <count>412</count>
      <policy_evaluated><disposition>none</disposition><dkim>pass</dkim><spf>pass</spf></policy_evaluated>
    </row>
    <identifiers><header_from>mortonstreet.ai</header_from></identifiers>
    <auth_results>
      <dkim><domain>mortonstreet.ai</domain><result>pass</result><selector>default</selector></dkim>
      <spf><domain>mortonstreet.ai</domain><result>pass</result></spf>
    </auth_results>
  </record>
  <record>
    <row>
      <source_ip>203.0.113.77</source_ip>
      <count>128</count>
      <policy_evaluated><disposition>none</disposition><dkim>fail</dkim><spf>fail</spf></policy_evaluated>
    </row>
    <identifiers><header_from>mortonstreet.ai</header_from></identifiers>
    <auth_results>
      <spf><domain>evil.example</domain><result>fail</result></spf>
    </auth_results>
  </record>
</feedback>`

// One record, no array. Microsoft omits <email> entirely.
const microsoftReport = `<?xml version="1.0" encoding="utf-8"?>
<feedback>
  <report_metadata>
    <org_name>Enterprise Outlook</org_name>
    <report_id>b8e0f0c4a1d5</report_id>
    <date_range><begin>1758153600</begin><end>1758239999</end></date_range>
  </report_metadata>
  <policy_published>
    <domain>mortonstreet.ai</domain><adkim>r</adkim><aspf>r</aspf><p>none</p><pct>100</pct>
  </policy_published>
  <record>
    <row>
      <source_ip>46.224.61.102</source_ip><count>7</count>
      <policy_evaluated><disposition>none</disposition><dkim>fail</dkim><spf>pass</spf></policy_evaluated>
    </row>
    <identifiers><header_from>mortonstreet.ai</header_from></identifiers>
    <auth_results>
      <dkim><domain>mortonstreet.ai</domain><result>fail</result><selector>default</selector></dkim>
      <spf><domain>mortonstreet.ai</domain><result>pass</result></spf>
    </auth_results>
  </record>
</feedback>`

// Yahoo omits <pct> and <sp>.
const yahooReport = `<?xml version="1.0"?>
<feedback>
  <report_metadata>
    <org_name>Yahoo</org_name><email>dmarchelp@yahooinc.com</email>
    <report_id>1758153600.mortonstreet.ai</report_id>
    <date_range><begin>1758153600</begin><end>1758239999</end></date_range>
  </report_metadata>
  <policy_published><domain>MortonStreet.ai</domain><adkim>r</adkim><aspf>r</aspf><p>none</p></policy_published>
  <record>
    <row><source_ip>46.224.61.102</source_ip><count>3</count>
      <policy_evaluated><disposition>none</disposition><dkim>pass</dkim><spf>pass</spf></policy_evaluated></row>
    <identifiers><header_from>mortonstreet.ai</header_from></identifiers>
    <auth_results>
      <dkim><domain>mortonstreet.ai</domain><result>pass</result></dkim>
      <spf><domain>mortonstreet.ai</domain><result>pass</result></spf>
    </auth_results>
  </record>
</feedback>`

// Mail.ru: multiple DKIM signatures on one record, one passing and one not,
// plus an <envelope_from> the schema does not require.
const mailruReport = `<?xml version="1.0" encoding="UTF-8"?>
<feedback>
  <report_metadata>
    <org_name>Mail.Ru</org_name><email>dmarc_support@corp.mail.ru</email>
    <report_id>mailru-9911</report_id>
    <date_range><begin>1758153600</begin><end>1758239999</end></date_range>
  </report_metadata>
  <policy_published><domain>mortonstreet.ai</domain><adkim>r</adkim><aspf>r</aspf><p>quarantine</p><pct>100</pct></policy_published>
  <record>
    <row><source_ip>46.224.61.102</source_ip><count>19</count>
      <policy_evaluated><disposition>none</disposition><dkim>pass</dkim><spf>fail</spf></policy_evaluated></row>
    <identifiers><envelope_from>bounce.mortonstreet.ai</envelope_from><header_from>mortonstreet.ai</header_from></identifiers>
    <auth_results>
      <dkim><domain>forwarder.example</domain><result>fail</result><selector>fwd</selector></dkim>
      <dkim><domain>mortonstreet.ai</domain><result>pass</result><selector>default</selector></dkim>
      <spf><domain>bounce.mortonstreet.ai</domain><result>softfail</result></spf>
    </auth_results>
  </record>
</feedback>`

describe('parseAggregateReport', () => {
  it('parses a Google report with several records', () => {
    const report = parseAggregateReport(googleReport)
    expect(report.orgName).toBe('google.com')
    expect(report.reportId).toBe('10515936442132555327')
    expect(report.policyDomain).toBe('mortonstreet.ai')
    expect(report.policyP).toBe('none')
    expect(report.policyPct).toBe(100)
    expect(report.records).toHaveLength(2)
    expect(report.records[0].sourceIp).toBe('46.224.61.102')
    expect(report.records[0].count).toBe(412)
    expect(report.records[1].spfDomain).toBe('evil.example')
  })

  it('parses a single-record report, which arrives as an object not an array', () => {
    // fast-xml-parser collapses one repeated element into a scalar. Every
    // low-volume domain's report takes this path, so it is the common case
    // rather than the edge case it looks like.
    const report = parseAggregateReport(microsoftReport)
    expect(report.records).toHaveLength(1)
    expect(report.records[0].count).toBe(7)
  })

  it('accepts a Microsoft report with no reporter email', () => {
    const report = parseAggregateReport(microsoftReport)
    expect(report.orgName).toBe('Enterprise Outlook')
    expect(report.orgEmail).toBeNull()
  })

  it('accepts a Yahoo report with no pct or sp', () => {
    const report = parseAggregateReport(yahooReport)
    expect(report.policyPct).toBeNull()
    expect(report.policySp).toBeNull()
    expect(report.policyP).toBe('none')
  })

  it('lowercases the policy domain, which Yahoo sends in mixed case', () => {
    // The domain is a join key against `domain.name`. A report stored as
    // `MortonStreet.ai` would never match and would look like a domain we do
    // not own — indistinguishable from real spoofing.
    expect(parseAggregateReport(yahooReport).policyDomain).toBe(
      'mortonstreet.ai',
    )
  })

  it('prefers the passing DKIM signature when a record carries several', () => {
    // A forwarder's broken signature listed first must not mask our own
    // passing one, or every forwarded message reads as a signing failure.
    const report = parseAggregateReport(mailruReport)
    expect(report.records[0].dkimDomain).toBe('mortonstreet.ai')
    expect(report.records[0].dkimAuthResult).toBe('pass')
    expect(report.records[0].dkimSelector).toBe('default')
  })

  it('rejects a report with no report_id rather than inventing a key', () => {
    const broken = googleReport.replace(
      '<report_id>10515936442132555327</report_id>',
      '',
    )
    expect(() => parseAggregateReport(broken)).toThrow(ReportParseError)
  })

  it('rejects a report with no policy domain', () => {
    const broken = googleReport.replace('<domain>mortonstreet.ai</domain>', '')
    expect(() => parseAggregateReport(broken)).toThrow(
      /policy_published\/domain/,
    )
  })

  it('rejects malformed XML instead of returning an empty report', () => {
    expect(() => parseAggregateReport('<feedback><record>')).toThrow(
      ReportParseError,
    )
  })
})

describe('parseEpoch', () => {
  it('parses unix seconds sent as a string', () => {
    expect(parseEpoch('1758153600')?.toISOString()).toBe(
      '2025-09-18T00:00:00.000Z',
    )
  })

  it('rescales a reporter that sends milliseconds', () => {
    // Left as-is this lands in the year 57,712 and breaks every range query
    // the row appears in.
    expect(parseEpoch('1758153600000')?.toISOString()).toBe(
      '2025-09-18T00:00:00.000Z',
    )
  })

  it('returns null for junk rather than an Invalid Date', () => {
    expect(parseEpoch('')).toBeNull()
    expect(parseEpoch('not-a-number')).toBeNull()
    expect(parseEpoch(undefined)).toBeNull()
    expect(parseEpoch('0')).toBeNull()
  })
})

describe('alignment', () => {
  it('passes when either identifier aligns, not both', () => {
    // DMARC is an OR. Treating it as an AND would report every SPF-only
    // sender — which is most forwarded mail — as a failure.
    const report = parseAggregateReport(microsoftReport)
    expect(report.records[0].dkimResult).toBe('fail')
    expect(report.records[0].spfResult).toBe('pass')
    expect(isAligned(report.records[0])).toBe(true)
  })

  it('fails only when both identifiers fail', () => {
    const report = parseAggregateReport(googleReport)
    expect(isAligned(report.records[1])).toBe(false)
  })
})

describe('classifyRecords and rollup', () => {
  const knownIps = new Set(['46.224.61.102'])

  it('splits failures by whether the source is ours', () => {
    const report = parseAggregateReport(googleReport)
    const records = classifyRecords(report.records, knownIps)
    expect(records[0].isKnownSource).toBe(true)
    expect(records[1].isKnownSource).toBe(false)

    const totals = rollup(records)
    expect(totals.totalMessages).toBe(540)
    expect(totals.passingMessages).toBe(412)
    expect(totals.failingMessages).toBe(128)
    expect(totals.failingUnknown).toBe(128)
    expect(totals.failingKnown).toBe(0)
  })

  it('counts a failure from our own IP as known, not as spoofing', () => {
    // Same row shape, opposite remedy: this one means our signing is broken.
    // Getting the split wrong sends people to tighten a policy when they
    // should be fixing a host.
    const report = parseAggregateReport(googleReport)
    const records = classifyRecords(report.records, new Set(['203.0.113.77']))
    const totals = rollup(records)
    expect(totals.failingKnown).toBe(128)
    expect(totals.failingUnknown).toBe(0)
  })
})

describe('buildAlerts', () => {
  const org = 'org_1'

  it('raises a spoofing alert above the threshold, with the right remedy', () => {
    const report = parseAggregateReport(googleReport)
    const records = classifyRecords(report.records, new Set(['46.224.61.102']))
    const totals = rollup(records)
    const alerts = buildAlerts(org, report, records, totals)

    expect(alerts).toHaveLength(1)
    expect(alerts[0].kind).toBe('dmarc_spoofing')
    expect(alerts[0].severity).toBe('critical')
    expect(alerts[0].metadata.remedy).toContain('tighten')
    expect(alerts[0].metadata.topSources).toEqual([
      { ip: '203.0.113.77', count: 128, dkim: null, spf: 'fail' },
    ])
  })

  it('stays quiet below the threshold, because every domain sees a trickle', () => {
    // A threshold of zero would fire on all 74 domains permanently, which is
    // the same as having no alert.
    const report = parseAggregateReport(googleReport)
    report.records[1].count = SPOOFING_MESSAGE_THRESHOLD - 1
    const records = classifyRecords(report.records, new Set(['46.224.61.102']))
    expect(buildAlerts(org, report, records, rollup(records))).toHaveLength(0)
  })

  it('raises the own-source alert at a much lower count', () => {
    const report = parseAggregateReport(googleReport)
    report.records[1].count = 6
    const records = classifyRecords(report.records, new Set(['203.0.113.77']))
    const alerts = buildAlerts(org, report, records, rollup(records))
    expect(alerts).toHaveLength(1)
    expect(alerts[0].kind).toBe('dmarc_own_source_failing')
    expect(alerts[0].metadata.remedy).toContain('DKIM')
  })
})

// ===========================================================================
// TLS-RPT
// ===========================================================================

const tlsReport = JSON.stringify({
  'organization-name': 'Google Inc.',
  'date-range': {
    'start-datetime': '2025-09-18T00:00:00Z',
    'end-datetime': '2025-09-18T23:59:59Z',
  },
  'contact-info': 'smtp-tls-reporting@google.com',
  'report-id': '2025-09-18T00:00:00Z_mortonstreet.ai',
  policies: [
    {
      policy: {
        'policy-type': 'sts',
        'policy-string': ['version: STSv1', 'mode: enforce'],
        'policy-domain': 'mortonstreet.ai',
      },
      summary: {
        'total-successful-session-count': 180,
        'total-failure-session-count': 40,
      },
      'failure-details': [
        {
          'result-type': 'certificate-expired',
          'sending-mta-ip': '209.85.220.41',
          'receiving-mx-hostname': 'mail.mortonstreet.ai',
          'receiving-ip': '46.224.61.102',
          'failed-session-count': 40,
        },
      ],
    },
  ],
})

describe('parseTlsRptReport', () => {
  it('parses an RFC 8460 report', () => {
    const report = parseTlsRptReport(tlsReport)
    expect(report.orgName).toBe('Google Inc.')
    expect(report.policyDomain).toBe('mortonstreet.ai')
    expect(report.policyType).toBe('sts')
    expect(report.totalSuccessful).toBe(180)
    expect(report.totalFailed).toBe(40)
    expect(report.failures[0].resultType).toBe('certificate-expired')
    expect(report.failures[0].receivingIp).toBe('46.224.61.102')
  })

  it('reads RFC 3339 datetimes, not epochs like DMARC does', () => {
    // The one structural difference that catches a shared parser out.
    const report = parseTlsRptReport(tlsReport)
    expect(report.dateRangeBegin.toISOString()).toBe('2025-09-18T00:00:00.000Z')
  })

  it('handles a single policy sent as an object rather than an array', () => {
    const doc = JSON.parse(tlsReport)
    doc.policies = doc.policies[0]
    const report = parseTlsRptReport(JSON.stringify(doc))
    expect(report.totalFailed).toBe(40)
  })

  it('rejects a report with no policies', () => {
    const doc = JSON.parse(tlsReport)
    doc.policies = []
    expect(() => parseTlsRptReport(JSON.stringify(doc))).toThrow(/no policies/)
  })
})

describe('buildTlsAlerts', () => {
  it('alerts on a high failure rate', () => {
    const alerts = buildTlsAlerts('org_1', parseTlsRptReport(tlsReport))
    expect(alerts).toHaveLength(1)
    expect(alerts[0].metadata.byResultType).toEqual({
      'certificate-expired': 40,
    })
  })

  it('stays quiet on a handful of failures against heavy volume', () => {
    // A few failed handshakes against thousands is internet weather. A raw
    // count would just track volume and fire hardest on the busiest domain.
    const doc = JSON.parse(tlsReport)
    doc.policies[0].summary['total-successful-session-count'] = 100000
    doc.policies[0].summary['total-failure-session-count'] = 40
    expect(
      buildTlsAlerts('org_1', parseTlsRptReport(JSON.stringify(doc))),
    ).toHaveLength(0)
  })

  it('stays quiet when nothing failed', () => {
    const doc = JSON.parse(tlsReport)
    doc.policies[0].summary['total-failure-session-count'] = 0
    doc.policies[0]['failure-details'] = []
    expect(
      buildTlsAlerts('org_1', parseTlsRptReport(JSON.stringify(doc))),
    ).toHaveLength(0)
  })
})

// ===========================================================================
// Transport: compression and dispatch
// ===========================================================================

const decompressors: Decompressors = {
  gunzip: (bytes) => new Uint8Array(gunzipSync(bytes)),
  unzipFirstEntry: (bytes) => {
    const entries = unzipSync(bytes)
    return entries[Object.keys(entries)[0]]
  },
}

describe('decodeReportBody', () => {
  it('decompresses gzip', () => {
    const body = decodeReportBody(
      {
        filename: 'report.xml.gz',
        content: new Uint8Array(gzipSync(Buffer.from(googleReport))),
      },
      decompressors,
    )
    expect(classifyReportBody(body)).toBe('dmarc')
  })

  it('decompresses zip', () => {
    const zipped = zipSync({
      'report.xml': new TextEncoder().encode(googleReport),
    })
    const body = decodeReportBody(
      { filename: 'report.zip', content: zipped },
      decompressors,
    )
    expect(parseAggregateReport(body).orgName).toBe('google.com')
  })

  it('reads a plain body with no compression', () => {
    const body = decodeReportBody(
      {
        filename: 'report.xml',
        content: new TextEncoder().encode(googleReport),
      },
      decompressors,
    )
    expect(parseAggregateReport(body).orgName).toBe('google.com')
  })

  it('trusts magic bytes over the filename', () => {
    // Reporters really do send `.xml.gz` that is a zip, and `.gz` that is not
    // compressed at all. Dispatching on the extension drops those silently.
    const zipped = zipSync({
      'report.xml': new TextEncoder().encode(googleReport),
    })
    const body = decodeReportBody(
      { filename: 'report.xml.gz', content: zipped },
      decompressors,
    )
    expect(parseAggregateReport(body).orgName).toBe('google.com')
  })
})

describe('classifyReportBody', () => {
  it('recognises DMARC XML', () => {
    expect(classifyReportBody(googleReport)).toBe('dmarc')
  })

  it('recognises a TLS report', () => {
    expect(classifyReportBody(tlsReport)).toBe('tlsrpt')
  })

  it('returns unknown rather than guessing', () => {
    // Both types land in the same mailbox in practice, so the dispatch has to
    // sniff content; an unrecognised body must be left for a human, not
    // forced through the DMARC parser.
    expect(classifyReportBody('Delivery Status Notification')).toBe('unknown')
  })
})

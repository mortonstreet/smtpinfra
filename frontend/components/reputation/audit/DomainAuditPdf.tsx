import { Document, Font, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import type { DomainAuditReport, DomainAuditZone } from '@shared/types/src'
import {
  SEVERITY,
  STATUS,
  auditLede,
  blocklistCell,
  dkimCell,
  dmarcCell,
  expiresCell,
  formatDate,
  mailHostLabel,
  spfCell,
  statusTone,
  zoneResult,
  type Cell,
  type Tone,
} from '@/lib/domain-audit-format'

/**
 * The client-facing audit PDF.
 *
 * Deliberately print-styled and brand-neutral apart from the "prepared by"
 * name: this is a document handed to someone else's client, so it follows the
 * house style of the rest of the agency collateral (Helvetica, slate header
 * rows, red/amber/green used only for meaning), not the app's theme.
 */

// Domain names and provider names must never be hyphenated across lines:
// "theperillogroupplace-ment.com" reads as a different domain.
Font.registerHyphenationCallback((word) => [word])

const INK = '#111111'
const SLATE = '#1f2937'
const MUTED = '#6b7280'
const RULE = '#e3e5e8'

const TONE_COLOR: Record<Tone, string> = {
  bad: '#b91c1c',
  warn: '#b45309',
  good: '#15803d',
  muted: MUTED,
  plain: INK,
}

const PILL: Record<Tone, { bg: string; fg: string }> = {
  bad: { bg: '#fee2e2', fg: '#991b1b' },
  warn: { bg: '#fef3c7', fg: '#92400e' },
  good: { bg: '#dcfce7', fg: '#166534' },
  muted: { bg: '#f3f4f6', fg: '#4b5563' },
  plain: { bg: '#f3f4f6', fg: INK },
}

const s = StyleSheet.create({
  page: {
    paddingTop: 40,
    paddingBottom: 52,
    paddingHorizontal: 44,
    fontFamily: 'Helvetica',
    fontSize: 9.5,
    // No lineHeight here: set on the Page, react-pdf silently drops every
    // `render` Text (the page numbers). Text styles set their own.
    color: INK,
  },
  brand: { fontFamily: 'Helvetica-Bold', fontSize: 12.5 },
  meta: { color: MUTED, fontSize: 9, marginTop: 2 },
  h1: { fontFamily: 'Helvetica-Bold', fontSize: 20, marginTop: 14, marginBottom: 8 },
  lede: { fontSize: 10, lineHeight: 1.5 },
  h2: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 11,
    marginTop: 16,
    paddingBottom: 5,
    borderBottomWidth: 2,
    borderBottomColor: SLATE,
  },
  stats: { flexDirection: 'row', marginTop: 12 },
  stat: {
    flex: 1,
    borderWidth: 1,
    borderColor: RULE,
    borderTopWidth: 3,
    paddingVertical: 7,
    paddingHorizontal: 9,
  },
  statValue: { fontFamily: 'Helvetica-Bold', fontSize: 18, lineHeight: 1.1 },
  statLabel: { color: '#4b5563', fontSize: 8, marginTop: 2 },
  action: {
    flexDirection: 'row',
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: RULE,
  },
  actionNumber: {
    width: 18,
    height: 18,
    borderRadius: 9,
    color: '#ffffff',
    fontFamily: 'Helvetica-Bold',
    fontSize: 8.5,
    textAlign: 'center',
    paddingTop: 4,
    marginRight: 12,
  },
  actionTitle: { fontFamily: 'Helvetica-Bold', fontSize: 9.5 },
  actionDetail: { fontSize: 9, lineHeight: 1.4 },
  actionDomains: { color: '#4b5563', fontSize: 7.5, marginTop: 2 },
  tableHead: {
    flexDirection: 'row',
    backgroundColor: SLATE,
    color: '#ffffff',
    fontFamily: 'Helvetica-Bold',
    fontSize: 7.5,
  },
  row: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: RULE },
  th: { paddingVertical: 5, paddingHorizontal: 5 },
  td: { paddingVertical: 4, paddingHorizontal: 5, fontSize: 7.5, lineHeight: 1.35 },
  pill: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 7,
    borderRadius: 7,
    paddingVertical: 1.5,
    paddingHorizontal: 5,
    alignSelf: 'flex-start',
  },
  note: { color: '#4b5563', fontSize: 7.5, lineHeight: 1.45, marginTop: 6 },
  body: { fontSize: 9, lineHeight: 1.5, marginTop: 7 },
  columns: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 },
  columnItem: { width: '33.33%', fontSize: 8, paddingVertical: 1.5 },
  footer: {
    position: 'absolute',
    bottom: 24,
    left: 44,
    right: 44,
    borderTopWidth: 1,
    borderTopColor: '#d9d9d9',
    paddingTop: 6,
    color: MUTED,
    fontSize: 7,
  },
  pageNumber: {
    position: 'absolute',
    bottom: 24,
    right: 44,
    width: 80,
    paddingTop: 7,
    textAlign: 'right',
    color: MUTED,
    fontSize: 7,
  },
})

function Lines({ value, bold }: { value: Cell; bold?: boolean }) {
  return (
    <>
      {value.lines.map((line, i) => (
        <Text
          key={i}
          style={{
            color: TONE_COLOR[line.tone],
            fontFamily: bold || line.tone === 'bad' ? 'Helvetica-Bold' : 'Helvetica',
          }}
        >
          {line.text}
        </Text>
      ))}
    </>
  )
}

function Footer({ report }: { report: DomainAuditReport }) {
  return (
    <Text style={s.footer} fixed>
      {report.preparedBy} · Email deliverability audit
      {report.preparedFor ? ` for ${report.preparedFor}` : ''} · {formatDate(report.generatedAt)}
    </Text>
  )
}

const SCORE_COLUMNS = [
  { label: 'Domain', width: '25%' },
  { label: 'Mail host', width: '8.5%' },
  { label: 'Blocklists', width: '10.5%' },
  { label: 'SPF', width: '14%' },
  { label: 'DMARC', width: '11%' },
  { label: 'DKIM', width: '13%' },
  { label: 'Expires', width: '8.5%' },
  { label: 'Status', width: '9.5%' },
]

/** Usable width of the domain column in points: 25% of the text block, less padding. */
const DOMAIN_COLUMN_PT = (612 - 88) * 0.25 - 10

/**
 * A domain that fits stays on one line at the table's size. A longer one may
 * wrap only before its TLD, never mid-name (hyphenation is off because a
 * hyphenated domain reads as a different domain), and shrinks just enough
 * for the longest part to fit. The 0.6 is Helvetica-Bold's average
 * lowercase advance per point of font size.
 */
function DomainName({ domain }: { domain: string }) {
  const dot = domain.lastIndexOf('.')
  const parts = dot > 0 ? [domain.slice(0, dot), domain.slice(dot)] : [domain]
  const fits = (text: string, size: number) => text.length * 0.6 * size <= DOMAIN_COLUMN_PT
  const size = fits(domain, 7.5)
    ? 7.5
    : Math.min(7.5, DOMAIN_COLUMN_PT / (Math.max(...parts.map((p) => p.length)) * 0.6))
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {parts.map((part) => (
        <Text key={part} style={{ fontFamily: 'Helvetica-Bold', fontSize: size }}>
          {part}
        </Text>
      ))}
    </View>
  )
}

export function DomainAuditPdf({ report }: { report: DomainAuditReport }) {
  const now = new Date(report.generatedAt)
  const sm = report.summary
  const actions = report.findings.filter((f) => f.severity !== 'info')
  const info = report.findings.filter((f) => f.severity === 'info')
  const domainZones = report.zones.filter((z) => z.targetType === 'domain')
  const ipZones = report.zones.filter((z) => z.targetType === 'ip')
  const cleanIpZones = ipZones.filter(
    (z) => z.availability !== 'unavailable' && z.listed === 0 && z.unavailable < z.checked,
  )
  const listedIps = report.ips.filter((ip) => ip.listings.length > 0)
  const unverified = domainZones.concat(ipZones).filter((z) => z.availability === 'unverified')
  const unavailable = report.zones.filter(
    (z) => z.availability === 'unavailable' || (z.checked > 0 && z.unavailable === z.checked),
  )
  const optional = report.domains.filter((d) => d.mtaSts || d.tlsRpt || d.bimi).length

  const tiles: { value: string; label: string; tone: Tone }[] = [
    {
      value: `${sm.domainsListed} / ${sm.domains}`,
      label: 'domains on a blocklist',
      tone: sm.domainsListed > 0 ? 'bad' : 'good',
    },
    sm.domainsOnSpamhausDbl === null
      ? { value: '—', label: 'Spamhaus DBL could not be checked', tone: 'muted' }
      : {
          value: String(sm.domainsOnSpamhausDbl),
          label: 'domains on Spamhaus DBL',
          tone: sm.domainsOnSpamhausDbl > 0 ? 'bad' : 'good',
        },
    {
      value: `${sm.mailIpsListed} / ${sm.mailIps}`,
      label: 'mail server IPs on a blocklist',
      tone: sm.mailIpsListed > 0 ? 'bad' : 'good',
    },
    {
      value: String(sm.domainsWithoutDkim),
      label: 'domains with no DKIM key found',
      tone: sm.domainsWithoutDkim > 0 ? 'warn' : 'good',
    },
  ]

  return (
    <Document
      title={`${report.preparedFor ? `${report.preparedFor} ` : ''}Deliverability Audit`}
      author={report.preparedBy}
      subject="Email deliverability audit"
    >
      {/* ---------- summary and actions ---------- */}
      <Page size="LETTER" style={s.page}>
        <Text style={s.brand}>{report.preparedBy}</Text>
        <Text style={s.meta}>
          {report.preparedFor ? `Prepared for ${report.preparedFor} · ` : ''}Scan date{' '}
          {formatDate(report.generatedAt)}
        </Text>
        <Text style={s.h1}>Email deliverability audit</Text>
        <Text style={s.lede}>{auditLede(report)}</Text>

        <View style={s.stats}>
          {tiles.map((t, i) => (
            <View
              key={t.label}
              style={[s.stat, { borderTopColor: TONE_COLOR[t.tone], marginLeft: i === 0 ? 0 : 8 }]}
            >
              <Text style={[s.statValue, { color: TONE_COLOR[t.tone] }]}>{t.value}</Text>
              <Text style={s.statLabel}>{t.label}</Text>
            </View>
          ))}
        </View>

        <Text style={s.h2}>Priority actions</Text>
        {actions.length === 0 && (
          <Text style={s.body}>Nothing needs action. Every domain passed every check that answered.</Text>
        )}
        {actions.map((f, i) => (
          <View key={f.id} style={s.action} wrap={false}>
            <Text
              style={[
                s.actionNumber,
                { backgroundColor: f.severity === 'advisory' ? SLATE : TONE_COLOR[SEVERITY[f.severity].tone] },
              ]}
            >
              {i + 1}
            </Text>
            <View style={{ flex: 1 }}>
              <Text style={s.actionTitle}>{f.title}</Text>
              <Text style={s.actionDetail}>{f.detail}</Text>
              <Text style={s.actionDomains}>{f.domains.join(', ')}</Text>
            </View>
          </View>
        ))}

        {/* ---------- scorecard ---------- */}
        <Text style={s.h2} minPresenceAhead={90}>
          Domain scorecard
        </Text>
        <View style={[s.tableHead, { marginTop: 8 }]}>
          {SCORE_COLUMNS.map((c) => (
            <Text key={c.label} style={[s.th, { width: c.width }]}>
              {c.label}
            </Text>
          ))}
        </View>
        {report.domains.map((d) => {
          const tone = statusTone(d, report)
          return (
            <View key={d.domain} style={s.row} wrap={false}>
              <View style={[s.td, { width: SCORE_COLUMNS[0].width }]}>
                <DomainName domain={d.domain} />
              </View>
              <View style={[s.td, { width: SCORE_COLUMNS[1].width }]}>
                <Text>{mailHostLabel(d.mailHost)}</Text>
              </View>
              <View style={[s.td, { width: SCORE_COLUMNS[2].width }]}>
                <Lines value={blocklistCell(d, report.zones)} />
              </View>
              <View style={[s.td, { width: SCORE_COLUMNS[3].width }]}>
                <Lines value={spfCell(d)} />
              </View>
              <View style={[s.td, { width: SCORE_COLUMNS[4].width }]}>
                <Lines value={dmarcCell(d)} />
              </View>
              <View style={[s.td, { width: SCORE_COLUMNS[5].width }]}>
                <Lines value={dkimCell(d)} />
              </View>
              <View style={[s.td, { width: SCORE_COLUMNS[6].width }]}>
                <Lines value={expiresCell(d, now)} />
              </View>
              <View style={[s.td, { width: SCORE_COLUMNS[7].width }]}>
                <Text style={[s.pill, { backgroundColor: PILL[tone].bg, color: PILL[tone].fg }]}>
                  {STATUS[d.status].label}
                </Text>
              </View>
            </View>
          )
        })}
        <Text style={s.note}>
          Mail host is where inbound mail is delivered (M365 = Microsoft 365). DKIM: we checked{' '}
          {report.dkimSelectorsChecked} common selectors, including Google, Microsoft 365 and
          GoDaddy&apos;s; a domain using an unusual selector could have a key we didn&apos;t find.
          {report.domains.some((d) => d.status === 'incomplete')
            ? ' Incomplete means some lookups did not answer; those checks produced no finding either way.'
            : ''}{' '}
          {optional === 0
            ? `None of the ${sm.domains} domains publishes MTA-STS, TLS reporting or BIMI; these are optional and not needed for delivery.`
            : `${optional} of ${sm.domains} domains publish at least one of MTA-STS, TLS reporting or BIMI (optional extras).`}
        </Text>

        {/* ---------- coverage and method ---------- */}
        <Text style={s.h2} minPresenceAhead={120}>
          Domain blocklists checked
        </Text>
        <ZoneTable zones={domainZones} targetCount={sm.domains} />

        <View wrap={false}>
          <Text style={s.h2}>IP blocklists checked</Text>
          <Text style={s.body}>
            We checked {sm.ipsChecked} IP addresses: each domain&apos;s website, its inbound mail
            servers, and any single addresses listed in its SPF record. Where mail is sent through
            a provider such as Google, Microsoft or Proofpoint, it leaves from that provider&apos;s
            shared pools, so reputation depends on the domain rather than any one IP.
          </Text>
          {cleanIpZones.length > 0 && (
            <>
              <Text style={[s.body, { fontFamily: 'Helvetica-Bold', color: TONE_COLOR.good }]}>
                {listedIps.length === 0 ? `All ${sm.ipsChecked} IPs` : 'No IP'} {listedIps.length === 0 ? 'were' : 'was'} listed on these{' '}
                {cleanIpZones.length} lists:
              </Text>
              <View style={s.columns}>
                {cleanIpZones.map((z) => (
                  <Text key={z.name} style={s.columnItem}>
                    {z.name}
                    {z.availability === 'unverified' ? ' †' : ''}
                  </Text>
                ))}
              </View>
            </>
          )}
          {listedIps.length > 0 && (
            <Text style={s.note}>
              <Text style={{ fontFamily: 'Helvetica-Bold' }}>Listed: </Text>
              {listedIps
                .map(
                  (ip) =>
                    `${ip.ip} (${ip.roles.includes('web') && ip.roles.length === 1 ? 'website' : 'mail'}, ${ip.usedBy
                      .map((u) => u.domain)
                      .filter((v, i, a) => a.indexOf(v) === i)
                      .slice(0, 2)
                      .join(', ')}${new Set(ip.usedBy.map((u) => u.domain)).size > 2 ? '…' : ''}) on ${ip.listings
                      .map((l) => l.zone)
                      .join(', ')}`,
                )
                .join('; ')}
              .{' '}
              {info.map((f) => (f.id === 'web-ip-listings' ? 'Website addresses do not send email, so those listings do not affect delivery.' : '')).join('')}
            </Text>
          )}
        </View>

        {(unverified.length > 0 || unavailable.length > 0) && (
          <Text style={s.note}>
            {unavailable.length > 0
              ? `Unavailable: ${unavailable
                  .map((z) => `${z.name}${z.unavailableReason ? ` (${z.unavailableReason.toLowerCase()})` : ''}`)
                  .join(', ')}. These lists gave no usable answer, so they count neither for nor against any domain. `
              : ''}
            {unverified.length > 0
              ? `† ${unverified.map((z) => z.name).join(', ')} publish no test entry, so a clean answer from them cannot be independently confirmed.`
              : ''}
          </Text>
        )}

        <View wrap={false}>
          <Text style={s.h2}>Method and scope</Text>
          <Text style={s.body}>
            We checked all DNS records live on {formatDate(report.generatedAt)}. Before trusting any
            &quot;clean&quot; result, we confirmed that each blocklist returned its own known test
            entry as listed; a list that could not is reported as unavailable, never as clean. DNS
            lookups that timed out were retried, and any that still failed are marked rather than
            treated as missing records. Registration dates come from the registry&apos;s public
            RDAP records.
          </Text>
          <Text style={s.body}>
            This audit covers DNS configuration and public blocklists. It doesn&apos;t include
            sending volume, complaint rates (Google Postmaster Tools, Microsoft SNDS) or
            inbox-placement tests, which need access to your sending accounts.
          </Text>
        </View>
        <Footer report={report} />
        {/* The label must not start with a digit: react-pdf 4.x silently
            drops a `render` Text whose output begins with one ("1 / 4"). */}
        <Text
          style={s.pageNumber}
          fixed
          render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
        />
      </Page>
    </Document>
  )
}

function ZoneTable({ zones, targetCount }: { zones: DomainAuditZone[]; targetCount: number }) {
  return (
    <View style={{ marginTop: 8 }}>
      <View style={s.tableHead}>
        <Text style={[s.th, { width: '26%' }]}>Blocklist</Text>
        <Text style={[s.th, { width: '48%' }]}>What it covers</Text>
        <Text style={[s.th, { width: '26%' }]}>Result ({targetCount} domains)</Text>
      </View>
      {zones.map((z) => (
        <View key={z.name} style={s.row} wrap={false}>
          <Text style={[s.td, { width: '26%', fontFamily: 'Helvetica-Bold', fontSize: 8 }]}>
            {z.name}
            {z.availability === 'unverified' ? ' †' : ''}
          </Text>
          <Text style={[s.td, { width: '48%', color: MUTED, fontSize: 8 }]}>{z.description}</Text>
          <View style={[s.td, { width: '26%', flexDirection: 'row', fontSize: 8 }]}>
            {zoneResult(z).lines.map((l, i) => (
              <Text key={i} style={{ color: TONE_COLOR[l.tone], fontFamily: l.tone === 'bad' ? 'Helvetica-Bold' : 'Helvetica' }}>
                {i > 0 ? '\u00a0·\u00a0' : ''}
                {l.text}
              </Text>
            ))}
          </View>
        </View>
      ))}
    </View>
  )
}

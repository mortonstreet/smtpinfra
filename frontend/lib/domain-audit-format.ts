import type {
  DomainAuditDomain,
  DomainAuditMailHost,
  DomainAuditReport,
  DomainAuditSeverity,
  DomainAuditZone,
} from '@shared/types/src'

/**
 * Wording shared by the on-screen audit and the PDF, so the two can never
 * describe the same domain differently.
 */

export type Tone = 'bad' | 'warn' | 'good' | 'muted' | 'plain'

export interface Cell {
  lines: { text: string; tone: Tone }[]
}

const cell = (...lines: [string, Tone][]): Cell => ({
  lines: lines.map(([text, tone]) => ({ text, tone })),
})

const MAIL_HOST: Record<DomainAuditMailHost, string> = {
  google: 'Google',
  microsoft: 'M365',
  proofpoint: 'Proofpoint',
  mimecast: 'Mimecast',
  zoho: 'Zoho',
  other: 'Other',
  none: 'No MX',
  unknown: 'Unknown',
}

export const mailHostLabel = (host: DomainAuditMailHost) => MAIL_HOST[host]

export const DAY_MS = 86_400_000

export const daysUntil = (iso: string | null | undefined, from: Date) =>
  iso ? Math.floor((new Date(iso).getTime() - from.getTime()) / DAY_MS) : null

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })

export const blocklistCell = (d: DomainAuditDomain, zones: DomainAuditZone[]): Cell => {
  if (d.listings.length > 0) {
    return cell(...d.listings.map((l): [string, Tone] => [l.zone, l.tier === 3 ? 'warn' : 'bad']))
  }
  // A clean result is only "clean" if the lists that matter answered.
  const tierOneMissing = d.unavailableZones.some(
    (name) => zones.find((z) => z.name === name)?.tier === 1,
  )
  return tierOneMissing ? cell(['Partly checked', 'warn']) : cell(['Clean', 'good'])
}

export const spfCell = (d: DomainAuditDomain): Cell => {
  if (d.incompleteChecks.includes('spf')) return cell(['Not checked', 'muted'])
  if (d.spf.multiple) return cell(['Multiple records', 'bad'])
  if (!d.spf.record) return cell(['Missing', 'bad'])
  const senders = d.spf.senders.length > 0 ? d.spf.senders.join(' + ') : 'Custom'
  return cell([senders, 'plain'], [d.spf.allQualifier ?? 'no all', d.spf.allQualifier === '+all' ? 'bad' : 'muted'])
}

export const dmarcCell = (d: DomainAuditDomain): Cell => {
  if (d.incompleteChecks.includes('dmarc')) return cell(['Not checked', 'muted'])
  if (!d.dmarc.record) return cell(['Missing', 'bad'])
  const policy: [string, Tone] = [
    `p=${d.dmarc.policy ?? '?'}`,
    d.dmarc.policy === 'reject' ? 'good' : d.dmarc.policy === 'quarantine' ? 'plain' : 'muted',
  ]
  const external = d.dmarc.externalReportDomains.map((x): [string, Tone] => [`reports to ${x}`, 'bad'])
  return cell(policy, ...external)
}

export const dkimCell = (d: DomainAuditDomain): Cell => {
  if (d.dkim.length === 0) {
    return d.incompleteChecks.includes('dkim')
      ? cell(['Not checked', 'muted'])
      : cell(['None found', 'warn'])
  }
  return cell(
    ...d.dkim.map((k): [string, Tone] => {
      if (k.revoked) return [`${k.selector} (revoked)`, 'muted']
      if (k.bits) return [`${k.selector} (${k.bits}-bit)`, 'plain']
      if (k.cnameTarget) return [`${k.selector} (CNAME, no key)`, 'muted']
      return [`${k.selector} (unusable)`, 'bad']
    }),
  )
}

export const expiresCell = (d: DomainAuditDomain, now: Date): Cell => {
  const iso = d.registration?.expiresAt
  if (!iso) return cell(['—', 'muted'])
  const days = daysUntil(iso, now)!
  return cell([iso.slice(0, 10), days <= 30 ? 'bad' : days <= 90 ? 'warn' : 'plain'])
}

export const STATUS: Record<DomainAuditDomain['status'], { label: string; tone: Tone }> = {
  listed: { label: 'Listed', tone: 'bad' },
  action: { label: 'Action needed', tone: 'warn' },
  incomplete: { label: 'Incomplete', tone: 'muted' },
  healthy: { label: 'Healthy', tone: 'good' },
}

/** "Action needed" is red when any of its findings is critical. */
export const statusTone = (d: DomainAuditDomain, report: DomainAuditReport): Tone => {
  if (d.status !== 'action') return STATUS[d.status].tone
  return report.findings.some((f) => f.severity === 'critical' && f.domains.includes(d.domain))
    ? 'bad'
    : 'warn'
}

export const SEVERITY: Record<DomainAuditSeverity, { label: string; tone: Tone }> = {
  critical: { label: 'Critical', tone: 'bad' },
  warning: { label: 'Warning', tone: 'warn' },
  advisory: { label: 'Advisory', tone: 'plain' },
  info: { label: 'Info', tone: 'muted' },
}

export const zoneResult = (z: DomainAuditZone): Cell => {
  if (z.availability === 'unavailable' || (z.checked > 0 && z.unavailable === z.checked)) {
    return cell(['Unavailable', 'muted'])
  }
  const answered = z.checked - z.unavailable
  if (z.listed > 0) {
    return cell([`${z.listed} listed`, 'bad'], [`${answered - z.listed} clean`, 'plain'])
  }
  const partial = z.unavailable > 0 ? `, ${z.unavailable} no answer` : ''
  return cell([`All ${answered} clean${partial}`, 'good'])
}

/** The opening paragraph: what was checked and the one-line verdict. */
export const auditLede = (r: DomainAuditReport): string => {
  const s = r.summary
  const parts = [
    `We checked ${s.domains} ${s.domains === 1 ? 'domain' : 'domains'} against ${s.domainZonesChecked} domain blocklists and ${s.ipZonesChecked} IP blocklists, and reviewed each domain's email authentication (SPF, DKIM, DMARC) and registration.`,
  ]
  if (s.domainsListed > 0) {
    parts.push(
      `${s.domainsListed} of ${s.domains} ${s.domainsListed === 1 ? 'is' : 'are'} on a domain blocklist, which is the most important thing to fix.`,
    )
  } else {
    parts.push('None of the domains is on a domain blocklist.')
  }
  const clauses: string[] = []
  if (s.domainsOnSpamhausDbl === 0 && s.domainsListed > 0) {
    clauses.push('none is on Spamhaus, the blocklist Gmail, Microsoft and Yahoo check directly')
  }
  if (s.mailIps > 0 && s.mailIpsListed === 0) {
    clauses.push('no mail server IP is listed anywhere')
  }
  if (clauses.length > 0) {
    const sentence = clauses.join(', and ')
    parts.push(`${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`)
  }
  const actions = r.findings.filter((f) => f.severity === 'critical' || f.severity === 'warning').length
  parts.push(
    actions > 0
      ? `The priority actions below are ordered by how much they affect delivery.`
      : 'We found nothing that needs urgent action.',
  )
  return parts.join(' ')
}

export const auditFileName = (r: DomainAuditReport) => {
  const who = (r.preparedFor || 'Domain').replace(/[^\w .&-]/g, '').trim() || 'Domain'
  return `${who} Deliverability Audit.pdf`
}

export const MAX_AUDIT_DOMAINS = 40

/**
 * Split a pasted blob (one per line, commas, spaces, URLs) into domains.
 * The backend re-validates; this is only so the form can show what it will
 * send and which lines it will ignore.
 */
export const parseDomainList = (text: string) => {
  const valid: string[] = []
  const invalid: string[] = []
  for (const raw of text.split(/[\s,;]+/)) {
    if (!raw) continue
    const cleaned = raw
      .trim()
      .toLowerCase()
      .replace(/^[a-z]+:\/\//, '')
      .replace(/^www\./, '')
      .replace(/[/?#].*$/, '')
      .replace(/\.$/, '')
    if (/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(cleaned)) {
      if (!valid.includes(cleaned)) valid.push(cleaned)
    } else {
      invalid.push(raw)
    }
  }
  return { valid, invalid }
}

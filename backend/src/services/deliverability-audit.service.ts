import dns from 'dns/promises'
import { createPublicKey } from 'node:crypto'
import { db } from '@/lib/db'
import { sql } from 'kysely'
import logger from '@/lib/logger'
import { DEFAULT_CONSTRAINTS } from '@/services/rotation.service'

/**
 * Standing audit of everything that decides whether outbound lands in the
 * inbox, checked against live DNS and live sending data rather than what the
 * provisioning code intended.
 *
 * Written 2026-09-16 after a manual investigation found that the whole estate
 * had correct SPF/DKIM/DMARC/PTR/TLS and was still being blocked by Gmail at
 * 34%, because the failures were in things nothing measured: no warmup, no
 * unsubscribe mechanism, a shared tracking domain, and no Postmaster Tools.
 */

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'unknown'

export interface AuditCheck {
  id: string
  title: string
  status: CheckStatus
  /** What we actually observed. */
  observed: string
  /** Why it matters, and what to do. Empty when passing. */
  remedy: string
  /** Higher runs first in the report. */
  weight: number
}

export interface DomainAudit {
  domain: string
  checks: AuditCheck[]
}

export interface DeliverabilityAudit {
  checkedAt: string
  /** Estate-wide checks: IP density, warmup, unsubscribe, tracking domain. */
  estate: AuditCheck[]
  domains: DomainAudit[]
  summary: { pass: number; warn: number; fail: number; unknown: number }
}

const check = (
  id: string,
  title: string,
  status: CheckStatus,
  observed: string,
  remedy: string,
  weight: number,
): AuditCheck => ({ id, title, status, observed, remedy, weight })

const txt = async (name: string): Promise<string[]> => {
  try {
    return (await dns.resolveTxt(name)).map((parts) => parts.join(''))
  } catch {
    return []
  }
}

// ============================================
// Per-domain DNS checks
// ============================================

/**
 * A DKIM record that merely starts with `v=DKIM1` proves nothing - the key
 * itself has to parse. A truncated key is worse than a missing one: the sender
 * still signs, every receiver fails the signature, and the mail reads as
 * spoofed. Checking only for the prefix is exactly how 23 of 25 live domains
 * were reported healthy while publishing unusable keys.
 */
const validateDkimKey = (
  record: string,
): { status: CheckStatus; observed: string; remedy: string } => {
  const p = record.match(/[;\s]p=([A-Za-z0-9+/=]*)/)?.[1]

  if (p === undefined) {
    return {
      status: 'fail',
      observed: 'Record has no p= tag',
      remedy: 'Republish the DKIM record with the public key.',
    }
  }
  if (p === '') {
    return {
      status: 'fail',
      observed: 'Key is revoked (p= is empty)',
      remedy:
        'Publish the current public key, or remove the record if the selector is retired.',
    }
  }

  try {
    createPublicKey({
      key: `-----BEGIN PUBLIC KEY-----\n${p.replace(/(.{64})/g, '$1\n')}\n-----END PUBLIC KEY-----\n`,
      format: 'pem',
      type: 'spki',
    })
  } catch {
    return {
      status: 'fail',
      observed: `Key does not parse - ${p.length} base64 chars, ends "${p.slice(-6)}"`,
      remedy:
        'The published key is malformed or truncated (a 2048-bit key is ~392 chars and ends in IDAQAB). DNS TXT character-strings are capped at 255 bytes, so a long key must be split across multiple quoted chunks in one record. Every signature this domain produces is currently unverifiable.',
    }
  }

  const bits = p.length > 350 ? 2048 : 1024
  return {
    status: bits === 1024 ? 'warn' : 'pass',
    observed: `Valid ${bits}-bit key`,
    remedy:
      bits === 1024
        ? 'Rotate to 2048-bit; Google requires 1024 minimum and recommends 2048.'
        : '',
  }
}

const auditDomain = async (
  domain: string,
  dkimSelector: string,
): Promise<DomainAudit> => {
  const checks: AuditCheck[] = []

  const spfRecords = (await txt(domain)).filter((r) => /^v=spf1\b/i.test(r))
  if (spfRecords.length === 0) {
    checks.push(
      check(
        'spf',
        'SPF record',
        'fail',
        'No v=spf1 record',
        'Publish an SPF record listing the sending IP.',
        90,
      ),
    )
  } else if (spfRecords.length > 1) {
    checks.push(
      check(
        'spf',
        'SPF record',
        'fail',
        `${spfRecords.length} SPF records (only one is valid)`,
        'Merge into a single v=spf1 record; multiple records make SPF permerror.',
        90,
      ),
    )
  } else {
    const spf = spfRecords[0]
    const soft = /~all\s*$/.test(spf)
    checks.push(
      check(
        'spf',
        'SPF record',
        soft ? 'warn' : 'pass',
        soft ? 'Present, but ends in ~all (softfail)' : 'Present, ends in -all',
        soft
          ? 'Move to -all once the sending sources are confirmed. ~all tells receivers to accept mail that fails SPF, which weakens the signal you get from publishing it.'
          : '',
        soft ? 40 : 0,
      ),
    )
  }

  const dkim = await txt(`${dkimSelector}._domainkey.${domain}`)
  const dkimRecord = dkim.find((r) => /v=DKIM1/i.test(r))
  if (!dkimRecord) {
    checks.push(
      check(
        'dkim',
        'DKIM key',
        'fail',
        `No key at ${dkimSelector}._domainkey`,
        'Publish the DKIM public key; without it Gmail treats the mail as unauthenticated.',
        95,
      ),
    )
  } else {
    const key = validateDkimKey(dkimRecord)
    checks.push(
      check(
        'dkim',
        'DKIM key',
        key.status,
        key.observed,
        key.remedy,
        key.status === 'fail' ? 98 : key.status === 'warn' ? 50 : 0,
      ),
    )
  }

  const dmarc = (await txt(`_dmarc.${domain}`)).find((r) => /v=DMARC1/i.test(r))
  if (!dmarc) {
    checks.push(
      check(
        'dmarc',
        'DMARC policy',
        'fail',
        'No _dmarc record',
        'Required by Google for senders above 5,000 messages/day. Start at p=none with rua reporting.',
        85,
      ),
    )
  } else {
    const policy = dmarc.match(/p=(\w+)/i)?.[1]?.toLowerCase() ?? 'none'
    const hasRua = /rua=/i.test(dmarc)
    checks.push(
      check(
        'dmarc',
        'DMARC policy',
        policy === 'none' ? 'warn' : 'pass',
        `p=${policy}${hasRua ? ' with rua reporting' : ', no rua reporting'}`,
        policy === 'none'
          ? 'p=none satisfies the requirement but enforces nothing. Move to p=quarantine once rua reports show all legitimate mail passing.'
          : '',
        policy === 'none' ? 35 : 0,
      ),
    )
  }

  // Google Postmaster Tools is the only place Gmail reports the spam-complaint
  // rate it actually judges on, and it needs a TXT verification to enable.
  const verified = (await txt(domain)).some((r) =>
    /google-site-verification=/i.test(r),
  )
  checks.push(
    check(
      'postmaster_tools',
      'Google Postmaster Tools',
      verified ? 'pass' : 'fail',
      verified ? 'Domain verified' : 'No google-site-verification TXT record',
      verified
        ? ''
        : 'Without this you cannot see your Gmail spam-complaint rate, which is the number that drives Gmail IP and domain reputation verdicts. Verify the domain and enable Postmaster Tools.',
      80,
    ),
  )

  const mtaSts = (await txt(`_mta-sts.${domain}`)).length > 0
  checks.push(
    check(
      'mta_sts',
      'MTA-STS',
      mtaSts ? 'pass' : 'warn',
      mtaSts ? 'Policy published' : 'Not published',
      mtaSts
        ? ''
        : 'Optional, but it signals a maintained mail domain and enforces TLS for inbound.',
      15,
    ),
  )

  const tlsRpt = (await txt(`_smtp._tls.${domain}`)).length > 0
  checks.push(
    check(
      'tls_rpt',
      'TLS-RPT',
      tlsRpt ? 'pass' : 'warn',
      tlsRpt ? 'Reporting configured' : 'Not configured',
      tlsRpt
        ? ''
        : 'Optional. Reports TLS negotiation failures you would otherwise never see.',
      10,
    ),
  )

  return { domain, checks }
}

// ============================================
// Estate-wide checks (the ones that actually bit us)
// ============================================

const auditPtr = async (ip: string): Promise<AuditCheck> => {
  try {
    const names = await dns.reverse(ip)
    if (names.length === 0) {
      return check(
        'ptr',
        'Reverse DNS (PTR)',
        'fail',
        `No PTR for ${ip}`,
        'Gmail requires a valid PTR. Set it at the hosting provider.',
        95,
      )
    }
    const forward = await dns.resolve4(names[0]).catch(() => [] as string[])
    const confirmed = forward.includes(ip)
    return check(
      'ptr',
      'Reverse DNS (PTR)',
      confirmed ? 'pass' : 'fail',
      confirmed
        ? `${ip} -> ${names[0]} -> ${ip}`
        : `${ip} -> ${names[0]}, but that name does not resolve back to ${ip}`,
      confirmed
        ? ''
        : 'Forward-confirmed reverse DNS is a hard Gmail requirement. Fix the A record or the PTR so they agree.',
      95,
    )
  } catch (error) {
    logger.warn({ error, ip }, 'PTR lookup failed')
    return check('ptr', 'Reverse DNS (PTR)', 'unknown', 'Lookup failed', '', 0)
  }
}

export const runDeliverabilityAudit = async (
  organizationId: string,
  dkimSelector = 'default',
): Promise<DeliverabilityAudit> => {
  const [servers, domains, density, warmup, outbound] = await Promise.all([
    db
      .selectFrom('server')
      .where('organizationId', '=', organizationId)
      .select(['id', 'name', 'ipAddress'])
      .execute(),
    db
      .selectFrom('domain')
      .where('organizationId', '=', organizationId)
      .select(['name'])
      .execute(),
    sql<{ serverIp: string; mailboxes: number; domains: number }>`
      select s."ipAddress" as "serverIp",
             count(distinct i."id")::int as "mailboxes",
             count(distinct d."id")::int as "domains"
      from "server" s
      left join "inbox" i on i."serverId" = s."id"
      left join "domain" d on d."serverId" = s."id"
      where s."organizationId" = ${organizationId}
      group by s."ipAddress"
    `.execute(db),
    sql<{ total: number; configured: number }>`
      select count(*)::int as "total",
             count(*) filter (where "warmupConfig" is not null)::int as "configured"
      from "inbox" where "organizationId" = ${organizationId}
    `.execute(db),
    sql<{ sent: number; withUnsub: number; linkDomains: string | null }>`
      select
        count(*)::int as "sent",
        count(*) filter (where "bodyText" ~* 'unsubscribe|opt.out')::int as "withUnsub",
        (select string_agg(distinct ld, ', ') from (
           select substring("bodyText" from 'https?://([A-Za-z0-9.-]+)') as ld
           from "inbound_email"
           where "organizationId" = ${organizationId} and "direction" = 'outbound'
             and "receivedAt" >= now() - interval '7 days'
             and "bodyText" ~* 'https?://'
           limit 2000
         ) t where ld is not null) as "linkDomains"
      from "inbound_email"
      where "organizationId" = ${organizationId} and "direction" = 'outbound'
        and "receivedAt" >= now() - interval '7 days'
    `.execute(db),
  ])

  const estate: AuditCheck[] = []

  for (const server of servers) {
    if (server.ipAddress) estate.push(await auditPtr(server.ipAddress))
  }

  // Mailbox and domain density per IP. One IP for everything means one
  // reputation verdict takes the entire estate down at once.
  // Thresholds come from the rotation planner rather than being restated here.
  //
  // There used to be three different answers to "how dense is too dense": the
  // planner placed up to 50 mailboxes and 8 domains per IP, this check failed
  // anything over 40 or 10, and its own remedy text advised 20-30 and 5-8. So
  // the system provisioned an estate into a shape it then graded as failing,
  // and told the operator to aim at a third number nothing enforced.
  const { maxMailboxesPerIp, maxDomainsPerIp } = DEFAULT_CONSTRAINTS

  for (const row of density.rows) {
    const mailboxes = Number(row.mailboxes)
    const domainCount = Number(row.domains)
    const tooDense =
      mailboxes > maxMailboxesPerIp || domainCount > maxDomainsPerIp
    estate.push(
      check(
        'ip_density',
        `Sending density on ${row.serverIp}`,
        tooDense ? 'fail' : 'pass',
        `${mailboxes} mailboxes and ${domainCount} domains on one IP`,
        tooDense
          ? `A single reputation verdict on this IP takes all ${mailboxes} mailboxes down together, and there is no way to ramp or isolate a cohort. The cap is ${maxMailboxesPerIp} mailboxes and ${maxDomainsPerIp} domains per IP.`
          : '',
        tooDense ? 100 : 0,
      ),
    )
  }

  const warmupRow = warmup.rows[0]
  const configured = Number(warmupRow?.configured ?? 0)
  const totalInboxes = Number(warmupRow?.total ?? 0)
  estate.push(
    check(
      'warmup',
      'Mailbox warmup',
      configured === 0 && totalInboxes > 0
        ? 'fail'
        : configured < totalInboxes
          ? 'warn'
          : 'pass',
      `${configured} of ${totalInboxes} mailboxes have a warmup config`,
      configured < totalInboxes
        ? 'Unwarmed mailboxes on a new IP are the fastest way to a reputation block. Ramp from ~5 sends/mailbox/day and gate each increase on the measured bounce rate.'
        : '',
      100,
    ),
  )

  const out = outbound.rows[0]
  const sent = Number(out?.sent ?? 0)
  const withUnsub = Number(out?.withUnsub ?? 0)
  if (sent > 0) {
    const missing = withUnsub === 0
    estate.push(
      check(
        'unsubscribe',
        'Unsubscribe mechanism',
        missing ? 'fail' : withUnsub < sent ? 'warn' : 'pass',
        `${withUnsub} of ${sent} messages sent in the last 7 days offer a way to opt out`,
        missing
          ? 'With no unsubscribe path the only way a recipient can stop the mail is the Report Spam button, which is exactly the signal that drives Gmail IP reputation down. Google also requires List-Unsubscribe and List-Unsubscribe-Post: List-Unsubscribe=One-Click above 5,000 messages/day.'
          : '',
        100,
      ),
    )
  }

  const linkDomains = (out?.linkDomains ?? '').split(', ').filter(Boolean)
  const sendingDomains = new Set(domains.map((d) => d.name.toLowerCase()))
  const foreign = linkDomains.filter(
    (ld) => ![...sendingDomains].some((sd) => ld.toLowerCase().endsWith(sd)),
  )
  if (linkDomains.length > 0) {
    estate.push(
      check(
        'tracking_domain',
        'Link and tracking domains',
        foreign.length > 0 ? 'warn' : 'pass',
        foreign.length > 0
          ? `Links point at ${foreign.join(', ')}, which is not one of your sending domains`
          : 'Links stay on your own domains',
        foreign.length > 0
          ? 'A shared tracking domain pools its reputation across every customer of that provider, and a link domain that does not match the From domain is a long-standing spam heuristic. Move to a custom tracking domain on a subdomain you control.'
          : '',
        70,
      ),
    )
  }

  const domainAudits = await Promise.all(
    domains.map((d) => auditDomain(d.name, dkimSelector)),
  )

  const all = [...estate, ...domainAudits.flatMap((d) => d.checks)]
  const summary = {
    pass: all.filter((c) => c.status === 'pass').length,
    warn: all.filter((c) => c.status === 'warn').length,
    fail: all.filter((c) => c.status === 'fail').length,
    unknown: all.filter((c) => c.status === 'unknown').length,
  }

  estate.sort((a, b) => b.weight - a.weight)

  return {
    checkedAt: new Date().toISOString(),
    estate,
    domains: domainAudits,
    summary,
  }
}

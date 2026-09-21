import { db } from '@/lib/db'
import { Resolver } from 'node:dns/promises'
import logger from '@/lib/logger'
import { isParseableDkimKey } from '@/lib/dkim'

/**
 * Prove a delegated domain is actually healthy, not merely resolving.
 *
 * Step 4 of the DNS migration. The mirror diff answered "do the new
 * nameservers agree with the old ones" — a copy can agree perfectly and still
 * be broken, because the zone it copied was broken. Every DKIM key on this
 * estate was truncated at the 255-byte TXT boundary for months while
 * resolving fine, so "a DKIM record exists" was never the question. This asks
 * whether the key parses.
 *
 * Read-only. Nothing here changes a record.
 */

export type CheckResult = 'pass' | 'fail' | 'absent'

export interface DomainVerification {
  domain: string
  /** Nameservers currently answering for it, as the internet sees them. */
  nameservers: string[]
  delegatedToNewPair: boolean
  checks: {
    mx: { result: CheckResult; detail: string }
    spf: { result: CheckResult; detail: string }
    dkim: { result: CheckResult; detail: string }
    dmarc: { result: CheckResult; detail: string }
  }
  healthy: boolean
}

const firstTxtMatching = async (
  resolver: Resolver,
  name: string,
  pattern: RegExp,
): Promise<string | null> => {
  try {
    const records = await resolver.resolveTxt(name)
    // Joined the way a resolver joins character-strings. A 2048-bit DKIM key
    // is published as two chunks, and comparing chunks individually is exactly
    // the mistake that hid the truncation for months.
    const joined = records.map((chunks) => chunks.join(''))
    return joined.find((value) => pattern.test(value)) ?? null
  } catch {
    return null
  }
}

/**
 * Check one domain against the public DNS.
 *
 * Queried through a normal resolver rather than a specific nameserver: after
 * delegation, what matters is what a receiver actually gets, including whether
 * the delegation itself has propagated.
 */
export const verifyDomain = async (
  domain: string,
  expectedNameservers: string[],
  expectedMailHosts: string[] = [],
): Promise<DomainVerification> => {
  const resolver = new Resolver()

  const normalize = (v: string) => v.trim().replace(/\.$/, '').toLowerCase()
  const expectedNs = new Set(expectedNameservers.map(normalize))

  const nameservers = await resolver
    .resolveNs(domain)
    .then((ns) => ns.map(normalize))
    .catch((): string[] => [])

  const delegatedToNewPair =
    nameservers.length > 0 && nameservers.every((ns) => expectedNs.has(ns))

  const mxRecords = await resolver
    .resolveMx(domain)
    .catch((): { priority: number; exchange: string }[] => [])

  const mxHosts = mxRecords.map((r) => normalize(r.exchange))
  const mx: DomainVerification['checks']['mx'] =
    mxHosts.length === 0
      ? { result: 'absent', detail: 'no MX record' }
      : expectedMailHosts.length === 0
        ? { result: 'pass', detail: mxHosts.join(', ') }
        : mxHosts.every((h) => expectedMailHosts.map(normalize).includes(h))
          ? { result: 'pass', detail: mxHosts.join(', ') }
          : {
              result: 'fail',
              detail: `points at ${mxHosts.join(', ')}, expected ${expectedMailHosts.join(', ')}`,
            }

  const spfValue = await firstTxtMatching(resolver, domain, /^v=spf1/i)
  const spf: DomainVerification['checks']['spf'] = !spfValue
    ? { result: 'absent', detail: 'no SPF record' }
    : /[?+]all\s*$/i.test(spfValue)
      ? {
          result: 'fail',
          // +all authorizes the entire internet to send as this domain, and
          // ?all asserts nothing. Both are worse than having no SPF at all,
          // because they look like configuration.
          detail: `ends in a permissive qualifier: ${spfValue.slice(-12)}`,
        }
      : { result: 'pass', detail: spfValue.slice(0, 120) }

  const dkimValue = await firstTxtMatching(
    resolver,
    `default._domainkey.${domain}`,
    /v=DKIM1/i,
  )
  const dkimKey = dkimValue?.match(/p=([A-Za-z0-9+/=]+)/)?.[1] ?? null
  const dkim: DomainVerification['checks']['dkim'] = !dkimValue
    ? { result: 'absent', detail: 'no DKIM record at default._domainkey' }
    : !dkimKey
      ? { result: 'fail', detail: 'DKIM record has no p= value' }
      : isParseableDkimKey(dkimKey)
        ? { result: 'pass', detail: `${dkimKey.length} base64 chars, parses` }
        : {
            result: 'fail',
            // The estate-wide failure: a record that resolves, looks like a
            // key, and cannot be parsed, so every signature fails at every
            // receiver while every dashboard reports DKIM as present.
            detail: `${dkimKey.length} base64 chars but does not parse — almost certainly truncated at the 255-byte TXT boundary`,
          }

  const dmarcValue = await firstTxtMatching(
    resolver,
    `_dmarc.${domain}`,
    /^v=DMARC1/i,
  )
  const dmarc: DomainVerification['checks']['dmarc'] = !dmarcValue
    ? { result: 'absent', detail: 'no DMARC record' }
    : { result: 'pass', detail: dmarcValue.slice(0, 120) }

  const checks = { mx, spf, dkim, dmarc }

  return {
    domain,
    nameservers,
    delegatedToNewPair,
    checks,
    healthy: Object.values(checks).every((c) => c.result === 'pass'),
  }
}

export interface VerificationReport {
  total: number
  healthy: number
  delegated: number
  problems: DomainVerification[]
}

export const verifyAllDomains = async (
  organizationId: string,
  expectedNameservers: string[],
  options: { expectedMailHosts?: string[]; limit?: number } = {},
): Promise<VerificationReport> => {
  const domains = await db
    .selectFrom('domain')
    .select(['name'])
    .where('organizationId', '=', organizationId)
    .orderBy('name')
    .$if(Boolean(options.limit), (qb) => qb.limit(options.limit!))
    .execute()

  const report: VerificationReport = {
    total: domains.length,
    healthy: 0,
    delegated: 0,
    problems: [],
  }

  for (const { name } of domains) {
    const result = await verifyDomain(
      name,
      expectedNameservers,
      options.expectedMailHosts ?? [],
    )

    if (result.delegatedToNewPair) report.delegated += 1
    if (result.healthy) {
      report.healthy += 1
    } else {
      report.problems.push(result)
    }
  }

  logger.info(
    {
      total: report.total,
      healthy: report.healthy,
      delegated: report.delegated,
      problems: report.problems.length,
    },
    'Domain verification pass complete',
  )

  return report
}

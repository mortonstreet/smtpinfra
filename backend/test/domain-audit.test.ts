import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { generateKeyPairSync } from 'node:crypto'
import { RBL_ZONES_BY_NAME } from '@shared/types/src'
import { dkimKeyBits } from '@/lib/dkim'
import {
  AUDIT_ZONES,
  interpretDnsblAnswer,
  normalizeDomain,
  parseSpf,
  externalReportDomains,
  runDomainAudit,
  zoneQueryHost,
  type DnsAnswer,
  type DnsLookup,
  type DomainAuditDeps,
} from '@/services/domain-audit.service'

// ------------------------------------------------------------------
// Catalog
// ------------------------------------------------------------------

/**
 * The audit carries its own query templates, because the Python monitor's are
 * not importable from Node. A template that drifts from the monitor's does not
 * error: it queries a zone that does not exist, gets NXDOMAIN, and reports the
 * client clean. So the two are compared as source text.
 */
describe('audit zone catalog', () => {
  const checker = readFileSync(
    resolve(process.cwd(), '../rbl-monitor/checker.py'),
    'utf8',
  )
  const pythonHosts = new Map(
    [
      ...checker.matchAll(
        /\(\s*f?"(\{\{?(?:rev|domain)\}\}?[^"]*)",\s*\n?\s*"([^"]+)",?\s*\)/g,
      ),
    ].map(([, host, name]) => [
      name,
      host
        .replace(/\{\{?(rev|domain)\}\}?/, '{q}')
        .replace('{dqs_key}', '{dqs}')
        .replace('ABUSIX_KEY_PLACEHOLDER', '{abusix}'),
    ]),
  )

  it('queries every zone exactly as rbl-monitor does', () => {
    for (const zone of AUDIT_ZONES) {
      expect(pythonHosts.get(zone.name), zone.name).toBe(zone.host)
    }
  })

  it('knows every zone in the shared tier catalog', () => {
    for (const zone of AUDIT_ZONES) {
      expect(RBL_ZONES_BY_NAME.get(zone.name)?.targetType, zone.name).toBe(
        zone.targetType,
      )
    }
  })

  it('leaves out the zones that cannot answer', () => {
    const names = AUDIT_ZONES.map((z) => z.name)
    expect(names).not.toContain('Drone BL')
    expect(names).not.toContain('SURBL JP')
    expect(names).not.toContain('SURBL AB')
  })
})

// ------------------------------------------------------------------
// Answer interpretation
// ------------------------------------------------------------------

describe('interpretDnsblAnswer', () => {
  const domainZone = { targetType: 'domain' as const }
  const ipZone = { targetType: 'ip' as const }

  it('reads NXDOMAIN and NODATA as clean', () => {
    expect(
      interpretDnsblAnswer(domainZone, { ok: false, error: 'NXDOMAIN' }).status,
    ).toBe('clean')
    expect(
      interpretDnsblAnswer(ipZone, { ok: false, error: 'NODATA' }).status,
    ).toBe('clean')
  })

  it('never reads a timeout or SERVFAIL as clean', () => {
    expect(
      interpretDnsblAnswer(ipZone, { ok: false, error: 'TIMEOUT' }).status,
    ).toBe('unavailable')
    expect(
      interpretDnsblAnswer(domainZone, { ok: false, error: 'SERVFAIL' }).status,
    ).toBe('unavailable')
  })

  it("reads URIBL/SURBL's 127.0.0.1 as refused on domain lists only", () => {
    expect(
      interpretDnsblAnswer(domainZone, { ok: true, value: ['127.0.0.1'] })
        .status,
    ).toBe('unavailable')
    expect(
      interpretDnsblAnswer(ipZone, { ok: true, value: ['127.0.0.1'] }).status,
    ).toBe('listed')
  })

  it("reads Spamhaus's 127.255.255.x as an error, not a listing", () => {
    expect(
      interpretDnsblAnswer(ipZone, { ok: true, value: ['127.255.255.254'] })
        .status,
    ).toBe('unavailable')
  })

  it('rejects answers outside 127/8 as a hijacking resolver', () => {
    expect(
      interpretDnsblAnswer(ipZone, { ok: true, value: ['198.51.100.7'] })
        .status,
    ).toBe('unavailable')
  })

  it('reports the listing code', () => {
    expect(
      interpretDnsblAnswer(domainZone, { ok: true, value: ['127.0.0.64'] }),
    ).toEqual({
      status: 'listed',
      response: '127.0.0.64',
    })
  })
})

// ------------------------------------------------------------------
// Parsing
// ------------------------------------------------------------------

describe('parsing', () => {
  it('normalises pasted domains and rejects junk', () => {
    expect(normalizeDomain('  https://www.Example.com/path?x ')).toBe(
      'example.com',
    )
    expect(normalizeDomain('staff-tpg.com.')).toBe('staff-tpg.com')
    expect(normalizeDomain('not a domain')).toBeNull()
    expect(normalizeDomain('localhost')).toBeNull()
  })

  it('treats two SPF records as a permanent error', () => {
    const spf = parseSpf(['v=spf1 include:_spf.google.com ~all', 'v=spf1 -all'])
    expect(spf.multiple).toBe(true)
  })

  it('reads the all qualifier, an implicit + included', () => {
    expect(
      parseSpf(['v=spf1 include:secureserver.net -all']).allQualifier,
    ).toBe('-all')
    expect(parseSpf(['v=spf1 a mx all']).allQualifier).toBe('+all')
  })

  it('only takes single-host ip4 entries for blocklist checks', () => {
    const spf = parseSpf([
      'v=spf1 ip4:203.0.113.5 ip4:203.0.113.9/32 ip4:198.51.100.0/24 ~all',
    ])
    expect(spf.ip4).toEqual(['203.0.113.5', '203.0.113.9'])
  })

  it('names recognised senders', () => {
    expect(
      parseSpf([
        'v=spf1 include:secureserver.net include:_spf.bullhornmail.com ~all',
      ]).senders,
    ).toEqual(['GoDaddy', 'Bullhorn'])
  })

  it('flags DMARC reports sent outside the audited set and known processors', () => {
    const audited = new Set(['theperillogroup.com', 'perillo-jobs.com'])
    expect(
      externalReportDomains(
        [
          'dmarcreports@lovable.dev',
          '5079c790@mxtoolbox.dmarc-report.com',
          'kelly@perillo-jobs.com',
        ],
        'theperillogroup.com',
        audited,
      ),
    ).toEqual(['lovable.dev'])
  })

  it('measures DKIM keys, including Ed25519', () => {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
      .publicKey.export({ type: 'spki', format: 'der' })
      .toString('base64')
    expect(dkimKeyBits(rsa)).toBe(2048)
    expect(dkimKeyBits(rsa.slice(0, 250))).toBeNull()
    expect(dkimKeyBits(Buffer.alloc(32, 7).toString('base64'), 'ed25519')).toBe(
      256,
    )
  })
})

// ------------------------------------------------------------------
// Engine
// ------------------------------------------------------------------

type Records = Record<string, DnsAnswer<unknown>>

/** A resolver that knows only what it is told; everything else is NXDOMAIN. */
const fakeDns = (records: Records): DnsLookup => {
  const get = (key: string) =>
    Promise.resolve(
      (records[key] ?? { ok: false, error: 'NXDOMAIN' }) as DnsAnswer<never>,
    )
  return {
    a: (n) => get(`a:${n}`),
    ns: (n) => get(`ns:${n}`),
    mx: (n) => get(`mx:${n}`),
    txt: (n) => get(`txt:${n}`),
    cname: (n) => get(`cname:${n}`),
    ptr: (ip) => get(`ptr:${ip}`),
  }
}

const KEYS = { spamhausDqs: 'dqskey', abusix: 'abxkey' }
const zone = (name: string) => AUDIT_ZONES.find((z) => z.name === name)!

/** Every zone with a test entry lists it, so every zone is verified. */
const passingProbes = (): Records =>
  Object.fromEntries(
    AUDIT_ZONES.filter((z) => z.probe).map((z) => [
      `a:${zoneQueryHost(z, z.probe!, KEYS)}`,
      {
        ok: true,
        value: [z.name === 'Spamhaus DBL' ? '127.0.1.2' : '127.0.0.2'],
      },
    ]),
  )

const healthyDomain = (domain: string): Records => ({
  [`ns:${domain}`]: { ok: true, value: ['ns1.example.net'] },
  [`a:${domain}`]: { ok: true, value: ['192.0.2.10'] },
  [`mx:${domain}`]: {
    ok: true,
    value: [{ exchange: 'smtp.google.com', priority: 1 }],
  },
  [`a:smtp.google.com`]: { ok: true, value: ['192.0.2.25'] },
  [`txt:${domain}`]: {
    ok: true,
    value: ['v=spf1 include:_spf.google.com ~all'],
  },
  [`txt:_dmarc.${domain}`]: {
    ok: true,
    value: [`v=DMARC1; p=reject; rua=mailto:dmarc@${domain}`],
  },
  [`txt:google._domainkey.${domain}`]: {
    ok: true,
    value: [
      `v=DKIM1; k=rsa; p=${generateKeyPairSync('rsa', { modulusLength: 2048 })
        .publicKey.export({ type: 'spki', format: 'der' })
        .toString('base64')}`,
    ],
  },
})

const deps = (
  records: Records,
  overrides: Partial<DomainAuditDeps> = {},
): DomainAuditDeps => ({
  dns: fakeDns(records),
  fallbackResolvers: async () => [],
  registration: async () => ({
    registeredAt: '2024-07-13T00:00:00Z',
    expiresAt: '2027-07-13T00:00:00Z',
    registrar: 'Example Registrar',
    statuses: [],
  }),
  keys: KEYS,
  now: () => new Date('2026-09-29T12:00:00Z'),
  retryDelayMs: 0,
  ...overrides,
})

describe('runDomainAudit', () => {
  it('reports a healthy domain as healthy with no findings that name it', async () => {
    const report = await runDomainAudit(
      { domains: ['good.com'], preparedBy: 'Revcenter Inc.' },
      deps({ ...passingProbes(), ...healthyDomain('good.com') }),
    )
    const d = report.domains[0]
    expect(d.status).toBe('healthy')
    expect(d.mailHost).toBe('google')
    expect(d.dkim[0]).toMatchObject({
      selector: 'google',
      bits: 2048,
      parseable: true,
    })
    expect(
      report.findings.filter((f) => f.domains.includes('good.com')),
    ).toEqual([])
    expect(report.summary.domainsOnSpamhausDbl).toBe(0)
    expect(report.zones.every((z) => z.availability !== 'unavailable')).toBe(
      true,
    )
  })

  it('finds a SURBL listing through the fallback when the normal resolver is refused', async () => {
    const surbl = zone('SURBL Multi')
    const records = { ...passingProbes(), ...healthyDomain('listed.com') }
    // The shared resolver gets SURBL's refusal for everything, test entry included.
    records[`a:${zoneQueryHost(surbl, 'test', KEYS)}`] = {
      ok: true,
      value: ['127.0.0.1'],
    }
    records[`a:${zoneQueryHost(surbl, 'listed.com', KEYS)}`] = {
      ok: true,
      value: ['127.0.0.1'],
    }
    const direct = fakeDns({
      [`a:${zoneQueryHost(surbl, 'test', KEYS)}`]: {
        ok: true,
        value: ['127.0.0.254'],
      },
      [`a:${zoneQueryHost(surbl, 'listed.com', KEYS)}`]: {
        ok: true,
        value: ['127.0.0.64'],
      },
    })

    const report = await runDomainAudit(
      { domains: ['listed.com'], preparedBy: 'x' },
      deps(records, {
        fallbackResolvers: async (family) =>
          family === 'surbl' ? [direct] : [],
      }),
    )

    expect(
      report.zones.find((z) => z.name === 'SURBL Multi')?.availability,
    ).toBe('verified')
    expect(report.domains[0].listings).toEqual([
      expect.objectContaining({
        zone: 'SURBL Multi',
        response: '127.0.0.64',
        tier: 1,
      }),
    ])
    expect(report.domains[0].status).toBe('listed')
    expect(report.findings[0]).toMatchObject({
      severity: 'critical',
      domains: ['listed.com'],
    })
  })

  it('reports a zone that fails its test entry as unavailable, never clean', async () => {
    const dbl = zone('Spamhaus DBL')
    const records = { ...passingProbes(), ...healthyDomain('good.com') }
    delete records[`a:${zoneQueryHost(dbl, 'dbltest.com', KEYS)}`]

    const report = await runDomainAudit(
      { domains: ['good.com'], preparedBy: 'x' },
      deps(records),
    )

    const zoneReport = report.zones.find((z) => z.name === 'Spamhaus DBL')!
    expect(zoneReport.availability).toBe('unavailable')
    expect(zoneReport.unavailable).toBe(1)
    expect(report.domains[0].unavailableZones).toContain('Spamhaus DBL')
    // No false "0 domains on Spamhaus" tile.
    expect(report.summary.domainsOnSpamhausDbl).toBeNull()
  })

  it('marks key-gated lists unavailable when the key is missing', async () => {
    const report = await runDomainAudit(
      { domains: ['good.com'], preparedBy: 'x' },
      deps(
        { ...passingProbes(), ...healthyDomain('good.com') },
        { keys: { spamhausDqs: null, abusix: null } },
      ),
    )
    const spamhaus = report.zones.filter((z) => z.name.startsWith('Spamhaus'))
    expect(spamhaus.every((z) => z.availability === 'unavailable')).toBe(true)
    expect(spamhaus[0].unavailableReason).toMatch(/not configured/)
    expect(report.summary.domainsOnSpamhausDbl).toBeNull()
  })

  it('reports zones without a test entry as unverified', async () => {
    const report = await runDomainAudit(
      { domains: ['good.com'], preparedBy: 'x' },
      deps({ ...passingProbes(), ...healthyDomain('good.com') }),
    )
    expect(report.zones.find((z) => z.name === 'SURBL CR')?.availability).toBe(
      'unverified',
    )
  })

  it('turns authentication gaps into findings', async () => {
    const records: Records = {
      ...passingProbes(),
      ...healthyDomain('good.com'),
      'ns:m365.com': { ok: true, value: ['ns1.example.net'] },
      'mx:m365.com': {
        ok: true,
        value: [
          { exchange: 'm365-com.mail.protection.outlook.com', priority: 0 },
        ],
      },
      'txt:m365.com': {
        ok: true,
        value: ['v=spf1 include:secureserver.net -all', 'v=DMARC1; p=none;'],
      },
      'txt:_dmarc.m365.com': {
        ok: true,
        value: ['v=DMARC1; p=none; rua=mailto:dmarcreports@lovable.dev'],
      },
      'ns:nodmarc.com': { ok: true, value: ['ns1.example.net'] },
      'mx:nodmarc.com': {
        ok: true,
        value: [
          { exchange: 'nodmarc-com.mail.protection.outlook.com', priority: 0 },
        ],
      },
      'txt:nodmarc.com': {
        ok: true,
        value: ['v=spf1 include:secureserver.net -all'],
      },
      'ns:truncated.com': { ok: true, value: ['ns1.example.net'] },
      'mx:truncated.com': {
        ok: true,
        value: [{ exchange: 'mx.truncated.com', priority: 10 }],
      },
      'txt:truncated.com': { ok: true, value: ['v=spf1 mx -all'] },
      'txt:_dmarc.truncated.com': { ok: true, value: ['v=DMARC1; p=reject'] },
      'txt:default._domainkey.truncated.com': {
        ok: true,
        value: [
          'v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtruncated',
        ],
      },
    }

    const report = await runDomainAudit(
      {
        domains: ['good.com', 'm365.com', 'nodmarc.com', 'truncated.com'],
        preparedBy: 'x',
      },
      deps(records),
    )
    const byId = (id: string) => report.findings.find((f) => f.id === id)

    expect(byId('dmarc-missing')?.domains).toEqual(['nodmarc.com'])
    expect(byId('dmarc-external-reports')).toMatchObject({
      domains: ['m365.com'],
      severity: 'warning',
    })
    expect(byId('dmarc-external-reports')?.detail).toContain('lovable.dev')
    expect(byId('dmarc-stray-apex')?.domains).toEqual(['m365.com'])
    expect(byId('dmarc-monitoring-only')?.domains).toEqual(['m365.com'])
    expect(byId('dkim-missing')?.domains).toEqual(['m365.com', 'nodmarc.com'])
    expect(byId('dkim-missing')?.detail).toContain('Microsoft Defender')
    expect(byId('dkim-broken')?.domains).toEqual(['truncated.com'])
    expect(report.summary.domainsWithoutDmarc).toBe(1)
    expect(report.domains.find((d) => d.domain === 'good.com')?.status).toBe(
      'healthy',
    )
    expect(report.domains.find((d) => d.domain === 'nodmarc.com')?.status).toBe(
      'action',
    )
  })

  it('treats a listed website address as information, not a problem', async () => {
    const spfbl = zone('SPFBL')
    const records = { ...passingProbes(), ...healthyDomain('good.com') }
    records[`a:${zoneQueryHost(spfbl, '10.2.0.192', KEYS)}`] = {
      ok: true,
      value: ['127.0.0.4'],
    }

    const report = await runDomainAudit(
      { domains: ['good.com'], preparedBy: 'x' },
      deps(records),
    )

    const web = report.ips.find((ip) => ip.ip === '192.0.2.10')!
    expect(web.roles).toEqual(['web'])
    expect(web.listings.map((l) => l.zone)).toEqual(['SPFBL'])
    expect(
      report.findings.find((f) => f.id === 'web-ip-listings')?.severity,
    ).toBe('info')
    expect(report.domains[0].status).toBe('healthy')
    expect(report.summary.mailIpsListed).toBe(0)
  })

  it('flags domains expiring soon and domains on registry hold', async () => {
    const records = {
      ...passingProbes(),
      ...healthyDomain('soon.com'),
      ...healthyDomain('held.com'),
    }
    const report = await runDomainAudit(
      { domains: ['soon.com', 'held.com'], preparedBy: 'x' },
      deps(records, {
        registration: async (domain) => ({
          registeredAt: null,
          expiresAt:
            domain === 'soon.com'
              ? '2026-12-08T00:00:00Z'
              : '2027-09-01T00:00:00Z',
          registrar: null,
          statuses: domain === 'held.com' ? ['client hold'] : [],
        }),
      }),
    )
    expect(report.findings.find((f) => f.id === 'expiring')).toMatchObject({
      domains: ['soon.com'],
      severity: 'warning',
    })
    expect(
      report.findings.find((f) => f.id === 'registry-hold')?.domains,
    ).toEqual(['held.com'])
    expect(report.findings.find((f) => f.id === 'expiring')?.detail).toBe(
      'soon.com expires on 2026-12-08, in 69 days.',
    )
  })

  it('never turns a timeout into a missing record', async () => {
    const records: Records = {
      ...passingProbes(),
      ...healthyDomain('slow.com'),
    }
    records['txt:_dmarc.slow.com'] = { ok: false, error: 'TIMEOUT' }
    records['txt:slow.com'] = { ok: false, error: 'SERVFAIL' }

    const report = await runDomainAudit(
      { domains: ['slow.com'], preparedBy: 'x' },
      deps(records),
    )

    const d = report.domains[0]
    expect(d.incompleteChecks).toEqual(['spf', 'dmarc'])
    expect(
      report.findings.find((f) => f.id === 'dmarc-missing'),
    ).toBeUndefined()
    expect(report.findings.find((f) => f.id === 'spf-missing')).toBeUndefined()
    expect(report.summary.domainsWithoutDmarc).toBe(0)
    expect(d.status).toBe('incomplete')
  })

  it('retries a transient failure and uses the answer', async () => {
    const records: Records = {
      ...passingProbes(),
      ...healthyDomain('flaky.com'),
    }
    const base = fakeDns(records)
    let dmarcCalls = 0
    const flaky: DnsLookup = {
      ...base,
      txt: (n) => {
        if (n === '_dmarc.flaky.com' && dmarcCalls++ === 0) {
          return Promise.resolve({ ok: false, error: 'TIMEOUT' })
        }
        return base.txt(n)
      },
    }

    const report = await runDomainAudit(
      { domains: ['flaky.com'], preparedBy: 'x' },
      deps(records, { dns: flaky }),
    )

    expect(dmarcCalls).toBe(2)
    expect(report.domains[0].dmarc.policy).toBe('reject')
    expect(report.domains[0].incompleteChecks).toEqual([])
    expect(report.domains[0].status).toBe('healthy')
  })

  it('does not count a minor-list listing on a mail server in the headline', async () => {
    const l2 = zone('UCEPROTECT L2')
    const records = { ...passingProbes(), ...healthyDomain('good.com') }
    // smtp.google.com resolves to 192.0.2.25 in the fixture.
    records[`a:${zoneQueryHost(l2, '25.2.0.192', KEYS)}`] = {
      ok: true,
      value: ['127.0.0.2'],
    }

    const report = await runDomainAudit(
      { domains: ['good.com'], preparedBy: 'x' },
      deps(records),
    )

    expect(report.summary.mailIpsListed).toBe(0)
    const note = report.findings.find((f) => f.id === 'mail-ip-minor-listings')
    expect(note).toMatchObject({ severity: 'info', domains: ['good.com'] })
    expect(note?.detail).toContain('UCEPROTECT L2')
    expect(report.domains[0].status).toBe('healthy')
  })

  it('counts missing DMARC only where the finding does', async () => {
    const records: Records = {
      ...passingProbes(),
      'ns:parked.com': { ok: true, value: ['ns1.example.net'] },
      'a:parked.com': { ok: true, value: ['192.0.2.80'] },
    }
    const report = await runDomainAudit(
      { domains: ['parked.com'], preparedBy: 'x' },
      deps(records),
    )
    expect(report.domains[0].mailHost).toBe('none')
    expect(
      report.findings.find((f) => f.id === 'dmarc-missing'),
    ).toBeUndefined()
    expect(report.summary.domainsWithoutDmarc).toBe(0)
  })

  it('groups expiring domains by date, soonest first', async () => {
    const expiry: Record<string, string> = {
      'b.com': '2026-10-05T00:00:00Z',
      'a.com': '2026-10-05T00:00:00Z',
      'c.com': '2026-10-17T00:00:00Z',
    }
    const records = {
      ...passingProbes(),
      ...healthyDomain('a.com'),
      ...healthyDomain('b.com'),
      ...healthyDomain('c.com'),
    }
    const report = await runDomainAudit(
      { domains: ['c.com', 'b.com', 'a.com'], preparedBy: 'x' },
      deps(records, {
        registration: async (domain) => ({
          registeredAt: null,
          expiresAt: expiry[domain],
          registrar: null,
          statuses: [],
        }),
      }),
    )
    const f = report.findings.find((x) => x.id === 'expiring-soon')!
    expect(f.title).toBe('3 domains expire within 30 days')
    expect(f.domains).toEqual(['a.com', 'b.com', 'c.com'])
    expect(f.detail).toMatch(
      /^Expiring: 2 on 2026-10-05 \(in 5 days\), 1 on 2026-10-17 \(in 17 days\)\./,
    )
  })

  it('dedupes and cleans the pasted list', async () => {
    const report = await runDomainAudit(
      {
        domains: ['Good.com', 'https://www.good.com/', 'nonsense'],
        preparedBy: 'x',
      },
      deps({ ...passingProbes(), ...healthyDomain('good.com') }),
    )
    expect(report.domains.map((d) => d.domain)).toEqual(['good.com'])
  })
})

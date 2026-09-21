import { describe, it, expect } from 'vitest'
import {
  CRITICAL_DAYS,
  WARNING_DAYS,
  buildExpiryAlerts,
  classify,
  classifyScope,
  daysUntil,
  getRegistrationSummary,
  normalizeDomain,
  syncRegistrations,
  syncNameservers,
  type DomainRegistrationDeps,
  type ExpiryAlert,
  type RegistrarDomain,
  type RegistrationRecord,
  type RiskLevel,
  type StoredRegistration,
} from '@/services/domain-registration.service'
import { parsePorkbunDate } from '@/services/domain-registration.deps'

/**
 * The renewal monitor, tested against the incident that motivated it.
 *
 * On 2026-09-10 thirteen domains expired at Porkbun and fifty-two mailboxes
 * went dark for eleven days. Eleven of the thirteen had auto-renew switched on,
 * which means the setting was right and the charge failed — the single most
 * important thing for this code to say out loud, because "expired" alone leads
 * someone to check a toggle that was already correct.
 *
 * The dates below are the real ones.
 */

const NOW = new Date('2026-09-21T04:00:00Z')
const d = (iso: string) => new Date(iso)

function reg(over: Partial<StoredRegistration> = {}): StoredRegistration {
  return {
    id: 'r1',
    domain: 'example.com',
    registrar: 'porkbun',
    domainId: null,
    status: 'ACTIVE',
    expiresAt: d('2027-01-01T00:00:00Z'),
    registeredAt: d('2025-01-01T00:00:00Z'),
    autoRenew: true,
    securityLock: true,
    whoisPrivacy: true,
    labels: [],
    riskLevel: 'ok',
    daysToExpiry: 102,
    inScope: true,
    scopeReason: 'carries mailboxes',
    nameservers: [],
    nameserversSyncedAt: null,
    lastSyncedAt: NOW,
    inboxCount: 0,
    ...over,
  }
}

describe('classify', () => {
  it('calls a lapsed domain expired', () => {
    const result = classify(
      { status: 'EXPIRED', expiresAt: d('2026-09-10T07:57:51Z') },
      NOW,
    )
    expect(result.riskLevel).toBe('expired')
    expect(result.daysToExpiry).toBe(-11)
  })

  it('trusts the registrar saying EXPIRED even when the date has only just passed', () => {
    // Porkbun flips status at expiry; the date alone would still read as 0 days.
    const result = classify(
      { status: 'EXPIRED', expiresAt: d('2026-09-21T23:00:00Z') },
      NOW,
    )
    expect(result.riskLevel).toBe('expired')
  })

  it('treats a past date as expired even when the registrar has not caught up', () => {
    const result = classify(
      { status: 'ACTIVE', expiresAt: d('2026-09-20T00:00:00Z') },
      NOW,
    )
    expect(result.riskLevel).toBe('expired')
  })

  it('flags the Oct 4 batch as critical', () => {
    // The six sending domains that expire next, 13 days out.
    const result = classify(
      { status: 'ACTIVE', expiresAt: d('2026-10-04T04:22:56Z') },
      NOW,
    )
    expect(result.riskLevel).toBe('critical')
    expect(result.daysToExpiry).toBe(13)
  })

  it('puts the boundaries on the safe side', () => {
    const at = (days: number) =>
      classify(
        {
          status: 'ACTIVE',
          expiresAt: new Date(NOW.getTime() + days * 86_400_000),
        },
        NOW,
      ).riskLevel

    expect(at(CRITICAL_DAYS)).toBe('critical')
    expect(at(CRITICAL_DAYS + 1)).toBe('warning')
    expect(at(WARNING_DAYS)).toBe('warning')
    expect(at(WARNING_DAYS + 1)).toBe('ok')
  })

  it('reports unknown rather than guessing when there is no expiry date', () => {
    expect(classify({ status: 'ACTIVE', expiresAt: null }, NOW)).toEqual({
      riskLevel: 'unknown',
      daysToExpiry: null,
    })
  })

  it('does not let the hour of the sweep change the day count', () => {
    const expires = d('2026-10-04T04:22:56Z')
    const early = classify(
      { status: 'ACTIVE', expiresAt: expires },
      d('2026-09-21T00:01:00Z'),
    )
    const late = classify(
      { status: 'ACTIVE', expiresAt: expires },
      d('2026-09-21T23:59:00Z'),
    )
    expect(early.daysToExpiry).toBe(late.daysToExpiry)
  })
})

describe('daysUntil', () => {
  it('counts whole days from the start of the current UTC day', () => {
    expect(
      daysUntil(d('2026-09-22T23:00:00Z'), d('2026-09-21T01:00:00Z')),
    ).toBe(1)
    expect(
      daysUntil(d('2026-09-21T23:00:00Z'), d('2026-09-21T01:00:00Z')),
    ).toBe(0)
  })
})

describe('parsePorkbunDate', () => {
  it('reads Porkbun timestamps as UTC, not local time', () => {
    // "2026-09-10 07:57:51" has no zone marker. Node's Date would read it as
    // local, which on a US-Eastern box lands on 11:57:51Z and can shift the
    // day a domain is reported to expire.
    const parsed = parsePorkbunDate('2026-09-10 07:57:51')
    expect(parsed?.toISOString()).toBe('2026-09-10T07:57:51.000Z')
  })

  it('returns null for empty or unparseable input', () => {
    expect(parsePorkbunDate(null)).toBeNull()
    expect(parsePorkbunDate('')).toBeNull()
    expect(parsePorkbunDate('not a date')).toBeNull()
  })
})

describe('buildExpiryAlerts', () => {
  it('names a failed charge rather than blaming the setting', () => {
    const alerts = buildExpiryAlerts(
      [
        reg({
          domain: 'trymortonai.com',
          status: 'EXPIRED',
          expiresAt: d('2026-09-10T07:57:59Z'),
          autoRenew: true,
          domainId: 'dom_1',
          inboxCount: 4,
        }),
      ],
      NOW,
    )

    expect(alerts).toHaveLength(1)
    expect(alerts[0].type).toBe('domain_renewal_failed')
    expect(alerts[0].severity).toBe('critical')
    expect(alerts[0].message).toContain('the renewal charge')
    expect(alerts[0].message).toContain('payment method')
    expect(alerts[0].message).toContain('4 mailboxes')
    // The wrong advice must not appear.
    expect(alerts[0].message).toContain('toggling auto-renew will not fix it')
  })

  it('distinguishes an expired domain that never had auto-renew', () => {
    const alerts = buildExpiryAlerts(
      [
        reg({
          domain: 'getmortonstreet.co',
          status: 'EXPIRED',
          expiresAt: d('2026-09-10T07:57:57Z'),
          autoRenew: false,
          inboxCount: 4,
        }),
      ],
      NOW,
    )
    expect(alerts[0].type).toBe('domain_expired')
  })

  it('warns before the Oct 4 batch goes dark', () => {
    const alerts = buildExpiryAlerts(
      [
        reg({
          domain: 'mrtnstrt.co',
          expiresAt: d('2026-10-04T04:23:06Z'),
          autoRenew: true,
          domainId: 'dom_2',
          inboxCount: 4,
        }),
      ],
      NOW,
    )
    expect(alerts[0].type).toBe('domain_expiring')
    expect(alerts[0].severity).toBe('critical')
    expect(alerts[0].message).toContain('13 days')
    // Auto-renew being on is not treated as reassurance.
    expect(alerts[0].message).toContain('verify the payment method')
  })

  it('says plainly when auto-renew is off on something expiring soon', () => {
    const alerts = buildExpiryAlerts(
      [
        reg({
          domain: 'benlorb.com',
          expiresAt: d('2026-10-04T00:00:00Z'),
          autoRenew: false,
        }),
      ],
      NOW,
    )
    expect(alerts[0].message).toContain('auto-renew is OFF')
  })

  it('stays quiet about healthy domains', () => {
    expect(buildExpiryAlerts([reg()], NOW)).toEqual([])
  })

  it('does not nag about a distant domain that renews itself', () => {
    const alerts = buildExpiryAlerts(
      [reg({ expiresAt: d('2026-10-15T00:00:00Z'), autoRenew: true })],
      NOW,
    )
    expect(alerts).toEqual([])
  })

  it('raises one alert per domain, not one per problem', () => {
    const alerts = buildExpiryAlerts(
      [
        reg({
          domain: 'a.com',
          status: 'EXPIRED',
          expiresAt: d('2026-09-01T00:00:00Z'),
          autoRenew: true,
        }),
        reg({
          domain: 'b.com',
          status: 'EXPIRED',
          expiresAt: d('2026-09-01T00:00:00Z'),
          autoRenew: false,
        }),
        reg({
          domain: 'c.com',
          expiresAt: d('2026-09-25T00:00:00Z'),
          autoRenew: false,
        }),
      ],
      NOW,
    )
    expect(alerts.map((a) => a.resourceId)).toEqual(['a.com', 'b.com', 'c.com'])
  })
})

// ============================================
// Sync, against a fake registrar and store
// ============================================

function makeDeps(
  registrarDomains: RegistrarDomain[],
  over: Partial<DomainRegistrationDeps> = {},
) {
  const stored = new Map<string, RegistrationRecord>()
  const raised: ExpiryAlert[] = []
  const nsCalls: string[] = []
  let deleted: string[] = []

  const deps: DomainRegistrationDeps = {
    registrar: {
      name: 'porkbun',
      listDomains: async () => registrarDomains,
      getNameservers: async (domain) => {
        nsCalls.push(domain)
        if (domain === 'boom.com') throw new Error('registrar 500')
        return ['ns1.smtpinfra.com', 'ns2.smtpinfra.com']
      },
    },
    store: {
      platformDomainIds: async () =>
        new Map([
          ['trymortonai.com', 'dom_1'],
          ['mrtnstrt.co', 'dom_2'],
        ]),
      upsertMany: async (_org, records) => {
        let inserted = 0
        let updated = 0
        for (const r of records) {
          if (stored.has(r.domain)) updated += 1
          else inserted += 1
          stored.set(r.domain, r)
        }
        return { inserted, updated }
      },
      list: async () =>
        [...stored.values()].map((r) => ({
          ...r,
          id: `id_${r.domain}`,
          nameservers: [],
          nameserversSyncedAt: null,
          inboxCount: r.domainId ? 4 : 0,
        })) as StoredRegistration[],
      setNameservers: async () => {},
      deleteMissing: async (_org, _registrar, keep) => {
        deleted = [...stored.keys()].filter((k) => !keep.includes(k))
        for (const k of deleted) stored.delete(k)
        return deleted.length
      },
    },
    alerts: {
      raise: async (alerts) => {
        raised.push(...alerts)
        return { filed: alerts.length, resolved: 0 }
      },
    },
    clock: { now: () => NOW },
    log: { info: () => {}, warn: () => {}, error: () => {} },
    ...over,
  }

  return { deps, stored, raised, nsCalls, deletedRef: () => deleted }
}

const rd = (
  over: Partial<RegistrarDomain> & { domain: string },
): RegistrarDomain => ({
  status: 'ACTIVE',
  expiresAt: d('2027-01-01T00:00:00Z'),
  registeredAt: d('2025-01-01T00:00:00Z'),
  autoRenew: true,
  securityLock: true,
  whoisPrivacy: true,
  labels: [],
  ...over,
})

describe('syncRegistrations', () => {
  it('stores every domain in the account, not just the ones we send from', async () => {
    // 166 at the registrar vs 91 in the platform: the extras still expire.
    const { deps, stored } = makeDeps([
      rd({ domain: 'trymortonai.com' }),
      rd({ domain: 'benlorb.com' }),
      rd({ domain: 'i5invest1.com' }),
    ])

    const result = await syncRegistrations(deps, 'org_1')

    expect(result.fetched).toBe(3)
    expect(result.inserted).toBe(3)
    expect(stored.size).toBe(3)
    // Only one of them is a platform domain.
    expect(result.linkedToPlatform).toBe(1)
  })

  it('links a registration to its platform domain when there is one', async () => {
    const { deps, stored } = makeDeps([
      rd({ domain: 'trymortonai.com' }),
      rd({ domain: 'benlorb.com' }),
    ])
    await syncRegistrations(deps, 'org_1')

    expect(stored.get('trymortonai.com')?.domainId).toBe('dom_1')
    expect(stored.get('benlorb.com')?.domainId).toBeNull()
  })

  it('counts the estate by risk', async () => {
    const { deps } = makeDeps([
      rd({
        domain: 'trymortonai.com',
        status: 'EXPIRED',
        expiresAt: d('2026-09-10T07:57:59Z'),
      }),
      rd({ domain: 'mrtnstrt.co', expiresAt: d('2026-10-04T04:23:06Z') }),
      rd({ domain: 'revcenterhvac.com', expiresAt: d('2026-10-18T00:00:00Z') }),
      rd({ domain: 'mortonstreet.ai', expiresAt: d('2027-06-01T00:00:00Z') }),
      rd({ domain: 'revcenter.ai', expiresAt: null }),
    ])

    const result = await syncRegistrations(deps, 'org_1')

    expect(result.byRisk).toEqual({
      expired: 1,
      critical: 1,
      warning: 1,
      ok: 1,
      unknown: 1,
    })
  })

  it('raises alerts for what it found', async () => {
    const { deps, raised } = makeDeps([
      rd({
        domain: 'trymortonai.com',
        status: 'EXPIRED',
        expiresAt: d('2026-09-10T07:57:59Z'),
        autoRenew: true,
      }),
      rd({ domain: 'safe.com' }),
    ])

    const result = await syncRegistrations(deps, 'org_1')

    expect(result.alertsRaised).toBe(1)
    expect(raised[0].type).toBe('domain_renewal_failed')
  })

  it('can be run without alerting, for a dry look', async () => {
    const { deps, raised } = makeDeps([
      rd({
        domain: 'trymortonai.com',
        status: 'EXPIRED',
        expiresAt: d('2026-09-10T00:00:00Z'),
      }),
    ])
    const result = await syncRegistrations(deps, 'org_1', {
      raiseAlerts: false,
    })
    expect(result.alertsRaised).toBe(0)
    expect(raised).toEqual([])
  })

  it('drops rows the registrar no longer lists', async () => {
    const { deps, stored } = makeDeps([
      rd({ domain: 'a.com' }),
      rd({ domain: 'b.com' }),
    ])
    await syncRegistrations(deps, 'org_1')
    expect(stored.size).toBe(2)

    // b.com was transferred away.
    const second = makeDeps([rd({ domain: 'a.com' })])
    second.stored.set('a.com', {} as RegistrationRecord)
    second.stored.set('b.com', {} as RegistrationRecord)
    const result = await syncRegistrations(second.deps, 'org_1')

    expect(result.removed).toBe(1)
    expect(second.stored.has('b.com')).toBe(false)
  })

  it('normalizes the registrar name before storing it', async () => {
    const { deps, stored } = makeDeps([rd({ domain: '  TryMortonAI.COM.  ' })])
    await syncRegistrations(deps, 'org_1')
    expect(stored.has('trymortonai.com')).toBe(true)
  })
})

describe('syncNameservers', () => {
  it('can be narrowed to platform domains, since it costs a call each', async () => {
    const { deps, nsCalls } = makeDeps([
      rd({ domain: 'trymortonai.com' }),
      rd({ domain: 'benlorb.com' }),
      rd({ domain: 'i5invest1.com' }),
    ])
    await syncRegistrations(deps, 'org_1')

    const result = await syncNameservers(deps, 'org_1', {
      onlyPlatformDomains: true,
    })

    expect(result.checked).toBe(1)
    expect(nsCalls).toEqual(['trymortonai.com'])
  })

  it('keeps going when one domain fails', async () => {
    const { deps } = makeDeps([
      rd({ domain: 'a.com' }),
      rd({ domain: 'boom.com' }),
      rd({ domain: 'c.com' }),
    ])
    await syncRegistrations(deps, 'org_1')

    const result = await syncNameservers(deps, 'org_1')

    expect(result.checked).toBe(2)
    expect(result.failed).toEqual(['boom.com'])
  })
})

describe('getRegistrationSummary', () => {
  it('separates billing failures from plain expiries', async () => {
    const { deps } = makeDeps([
      rd({
        domain: 'trymortonai.com',
        status: 'EXPIRED',
        expiresAt: d('2026-09-10T00:00:00Z'),
        autoRenew: true,
      }),
      rd({
        domain: 'mrtnstrt.co',
        status: 'EXPIRED',
        expiresAt: d('2026-09-10T00:00:00Z'),
        autoRenew: false,
      }),
      rd({ domain: 'mortonstreet.ai' }),
    ])
    await syncRegistrations(deps, 'org_1', { raiseAlerts: false })

    const summary = await getRegistrationSummary(deps, 'org_1')

    expect(summary.total).toBe(3)
    expect(summary.byRisk.expired).toBe(2)
    expect(summary.renewalFailures).toBe(1)
    expect(summary.autoRenewOff).toBe(1)
  })

  it('counts the mailboxes actually at risk', async () => {
    const { deps } = makeDeps([
      // Both are platform domains, so the fake store gives them 4 mailboxes each.
      rd({
        domain: 'trymortonai.com',
        status: 'EXPIRED',
        expiresAt: d('2026-09-10T00:00:00Z'),
      }),
      rd({ domain: 'mrtnstrt.co', expiresAt: d('2026-10-04T00:00:00Z') }),
    ])
    await syncRegistrations(deps, 'org_1', { raiseAlerts: false })

    const summary = await getRegistrationSummary(deps, 'org_1')
    expect(summary.mailboxesAtRisk).toBe(8)
  })

  it('points at the next thing to expire', async () => {
    const { deps } = makeDeps([
      rd({ domain: 'later.com', expiresAt: d('2027-01-01T00:00:00Z') }),
      rd({ domain: 'mrtnstrt.co', expiresAt: d('2026-10-04T04:23:06Z') }),
      rd({ domain: 'middle.com', expiresAt: d('2026-11-01T00:00:00Z') }),
    ])
    await syncRegistrations(deps, 'org_1', { raiseAlerts: false })

    const summary = await getRegistrationSummary(deps, 'org_1')
    expect(summary.nextExpiry?.domain).toBe('mrtnstrt.co')
    expect(summary.nextExpiry?.daysToExpiry).toBe(13)
  })
})

describe('normalizeDomain', () => {
  it('strips case, whitespace and the trailing dot', () => {
    expect(normalizeDomain('  MrtnStrt.CO.  ')).toBe('mrtnstrt.co')
  })
})

describe('getRegistrationSummary — next expiry', () => {
  it('points at the next upcoming renewal, not the oldest lapsed one', async () => {
    // Expired domains hold the earliest dates in the account, so picking the
    // minimum date reported "next expiry: ... in -11 days".
    const { deps } = makeDeps([
      rd({
        domain: 'usemortonstreet.com',
        status: 'EXPIRED',
        expiresAt: d('2026-09-10T07:57:51Z'),
      }),
      rd({ domain: 'mrtnstrt.co', expiresAt: d('2026-10-04T04:23:06Z') }),
      rd({ domain: 'later.com', expiresAt: d('2027-01-01T00:00:00Z') }),
    ])
    await syncRegistrations(deps, 'org_1', { raiseAlerts: false })

    const summary = await getRegistrationSummary(deps, 'org_1')

    expect(summary.nextExpiry?.domain).toBe('mrtnstrt.co')
    expect(summary.nextExpiry?.daysToExpiry).toBeGreaterThan(0)
  })

  it('reports no next expiry when everything has already lapsed', async () => {
    const { deps } = makeDeps([
      rd({
        domain: 'trymortonai.com',
        status: 'EXPIRED',
        expiresAt: d('2026-09-10T00:00:00Z'),
      }),
    ])
    await syncRegistrations(deps, 'org_1', { raiseAlerts: false })

    const summary = await getRegistrationSummary(deps, 'org_1')
    expect(summary.nextExpiry).toBeNull()
    expect(summary.byRisk.expired).toBe(1)
  })
})

// ============================================
// Scope
// ============================================

describe('classifyScope', () => {
  const ctx = (linked = false) => ({
    linkedToPlatform: linked,
    platformZone: 'smtpinfra.com',
  })

  it('keeps anything that carries mailboxes, whatever it is called', () => {
    // Rule 1 outranks branding: if the platform sends from it, its renewal is
    // operational. goopbob.pro is the test inbox and matches no brand.
    const v = classifyScope('goopbob.pro', ctx(true))
    expect(v.inScope).toBe(true)
    expect(v.reason).toBe('carries mailboxes')
  })

  it('always keeps the platform DNS zone', () => {
    // smtpinfra.com is not a sending brand and fails every brand test, but
    // ns1/ns2 and all twelve mx hostnames live under it. If it lapses, every
    // domain delegated to those nameservers goes dark at once.
    const v = classifyScope('smtpinfra.com', ctx(false))
    expect(v.inScope).toBe(true)
    expect(v.reason).toBe('platform DNS zone')
  })

  it('matches the Morton Street family through its spelling variants', () => {
    for (const domain of [
      'mortonstreet.ai',
      'getmortonai.com',
      'usemortonstreetgtm.com',
      'mortonstr.com',
      'mortonstree.com',
      'mortonstret.com',
    ]) {
      expect(classifyScope(domain, ctx()).inScope, domain).toBe(true)
    }
  })

  it('sees through digit-for-letter substitutions', () => {
    // The good names were taken, so the estate spells around them.
    for (const domain of [
      'm0rtonstreet.com',
      'm0rtonstreet.net',
      '1mortonstreet.com',
      '7morton.com',
      '7mortonst.com',
      'mortonst1.com',
      'mortonstreet7.com',
    ]) {
      expect(classifyScope(domain, ctx()).inScope, domain).toBe(true)
    }
  })

  it('sees through dropped vowels', () => {
    for (const domain of ['mrtnstrt.co', 'mrtnstrt.com', 'mrtnstreet.com']) {
      const v = classifyScope(domain, ctx())
      expect(v.inScope, domain).toBe(true)
      expect(v.reason).toContain('compressed')
    }
  })

  it('matches the RevCenter family including the vertical spin-offs', () => {
    for (const domain of [
      'revcenter.ai',
      'revcenterhq.com',
      'revcenterhvac.com',
      'revcenterplumbing.com',
      'userevcentersystems.com',
      'withrevcenterpest.com',
      'tryrevcenterai.com',
    ]) {
      expect(classifyScope(domain, ctx()).inScope, domain).toBe(true)
    }
  })

  it('drops the families that are not production sending estate', () => {
    for (const domain of [
      'benlorb.com',
      'benlorbersports.net',
      'lorberbensports.co',
      'i5invest7.com',
      'responselabs.co',
      'tryrlabs.com',
      'getresponselabs.com',
      'caliheatingcooling.com',
      'dealdog.fun',
      'enrichengine.io',
      'omnidial.io',
      'riverside-company.co',
      'powerhouse-branding.com',
      'signal-os.xyz',
    ]) {
      const v = classifyScope(domain, ctx())
      expect(v.inScope, domain).toBe(false)
      expect(v.reason).toBe('not a tracked brand')
    }
  })

  it('does not let a short vowel-stripped stem match everything', () => {
    // 'rvcntr' and 'mrtn' are the compressed stems. Nothing unrelated in the
    // account collapses onto them — riverside-company is the near miss.
    expect(classifyScope('riverside-company.co', ctx()).inScope).toBe(false)
    expect(classifyScope('powerhouse-branding.com', ctx()).inScope).toBe(false)
  })

  it('matches on the label, not the TLD', () => {
    // A brand stem in the suffix is not the brand.
    expect(classifyScope('example.morton', ctx()).inScope).toBe(false)
  })

  it('honours explicit include and exclude lists', () => {
    const config = {
      brands: ['morton', 'revcenter'],
      alwaysInclude: ['dealdog.fun'],
      alwaysExclude: ['mortonstreet.ai'],
    }
    expect(classifyScope('dealdog.fun', ctx(), config).inScope).toBe(true)
    expect(classifyScope('mortonstreet.ai', ctx(), config).inScope).toBe(false)
  })

  it('will not let an exclusion silence a domain that carries mailboxes', () => {
    const config = {
      brands: ['morton'],
      alwaysInclude: [],
      alwaysExclude: ['trymortonai.com'],
    }
    // Rule 1 wins. Excluding something the platform is actively sending from
    // would reproduce the original failure exactly.
    expect(classifyScope('trymortonai.com', ctx(true), config).inScope).toBe(
      true,
    )
  })
})

describe('scope in the sync', () => {
  it('stores parked domains but leaves them out of the risk totals', async () => {
    const { deps, stored } = makeDeps([
      rd({
        domain: 'trymortonai.com',
        status: 'EXPIRED',
        expiresAt: d('2026-09-10T00:00:00Z'),
      }),
      rd({ domain: 'benlorb.com', expiresAt: d('2026-09-26T04:22:56Z') }),
      rd({ domain: 'i5invest1.com', expiresAt: d('2026-10-01T19:34:59Z') }),
    ])

    const result = await syncRegistrations(deps, 'org_1', {
      raiseAlerts: false,
    })

    // Everything is stored — out of scope means "do not wake anyone", not
    // "do not show".
    expect(result.fetched).toBe(3)
    expect(stored.size).toBe(3)
    expect(result.inScope).toBe(1)
    // The parked pair would otherwise read as two more critical domains.
    expect(result.byRisk.critical).toBe(0)
    expect(result.byRisk.expired).toBe(1)
  })

  it('does not alert on a parked brand lapsing', async () => {
    const { deps, raised } = makeDeps([
      rd({
        domain: 'responselabs.co',
        status: 'EXPIRED',
        expiresAt: d('2026-09-10T08:10:40Z'),
      }),
      rd({ domain: 'benlorb.com', expiresAt: d('2026-09-26T04:22:56Z') }),
    ])

    const result = await syncRegistrations(deps, 'org_1')

    expect(result.alertsRaised).toBe(0)
    expect(raised).toEqual([])
  })

  it('still alerts on the estate that matters', async () => {
    const { deps, raised } = makeDeps([
      rd({
        domain: 'trymortonai.com',
        status: 'EXPIRED',
        expiresAt: d('2026-09-10T00:00:00Z'),
        autoRenew: true,
      }),
      rd({ domain: 'benlorb.com', expiresAt: d('2026-09-26T04:22:56Z') }),
    ])

    const result = await syncRegistrations(deps, 'org_1')

    expect(result.alertsRaised).toBe(1)
    expect(raised[0].type).toBe('domain_renewal_failed')
    expect(raised[0].resourceId).toBe('trymortonai.com')
  })

  it('reports the registrar total alongside the in-scope estate', async () => {
    const { deps } = makeDeps([
      rd({ domain: 'trymortonai.com' }),
      rd({ domain: 'mortonstreet.ai' }),
      rd({ domain: 'benlorb.com' }),
      rd({ domain: 'i5invest1.com' }),
    ])
    await syncRegistrations(deps, 'org_1', { raiseAlerts: false })

    const summary = await getRegistrationSummary(deps, 'org_1')

    // "2 of 4" rather than silently shrinking the account to 2.
    expect(summary.total).toBe(2)
    expect(summary.totalAtRegistrar).toBe(4)
  })
})

describe('alert lifecycle', () => {
  it('closes an alert once the domain is renewed', async () => {
    // The first sweep sees an expiring domain; the second sees it renewed.
    // Without resolution the alert list only ever grows.
    const calls: Array<{ filed: number; resolved: number }> = []
    let openKeys: string[] = []

    const sink = {
      raise: async (alerts: ExpiryAlert[]) => {
        const keys = alerts.map((a) => `${a.type}::${a.resourceId}`)
        const filed = keys.filter((k) => !openKeys.includes(k)).length
        const resolved = openKeys.filter((k) => !keys.includes(k)).length
        openKeys = keys
        const outcome = { filed, resolved }
        calls.push(outcome)
        return outcome
      },
    }

    const expiring = makeDeps(
      [rd({ domain: 'mrtnstrt.co', expiresAt: d('2026-10-04T04:23:06Z') })],
      { alerts: sink },
    )
    const first = await syncRegistrations(expiring.deps, 'org_1')
    expect(first.alertsRaised).toBe(1)
    expect(first.alertsResolved).toBe(0)

    // Renewed for another year.
    const renewed = makeDeps(
      [rd({ domain: 'mrtnstrt.co', expiresAt: d('2027-10-04T04:23:06Z') })],
      { alerts: sink },
    )
    const second = await syncRegistrations(renewed.deps, 'org_1')

    expect(second.alertsRaised).toBe(0)
    expect(second.alertsResolved).toBe(1)
    expect(second.alertsOutstanding).toBe(0)
  })

  it('reconciles even when nothing is currently wrong', async () => {
    // The empty case is exactly when outstanding alerts need closing, so the
    // sink has to be called rather than short-circuited.
    let called = false
    const deps = makeDeps(
      [rd({ domain: 'mortonstreet.ai', expiresAt: d('2027-06-01T00:00:00Z') })],
      {
        alerts: {
          raise: async () => {
            called = true
            return { filed: 0, resolved: 3 }
          },
        },
      },
    )

    const result = await syncRegistrations(deps.deps, 'org_1')

    expect(called).toBe(true)
    expect(result.alertsResolved).toBe(3)
  })
})

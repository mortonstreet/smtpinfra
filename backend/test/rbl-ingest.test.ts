import { describe, it, expect } from 'vitest'
import {
  hasTierOneAnswer,
  reconcileListings,
  type MonitorStatusRow,
  type OpenListing,
} from '@/services/rbl-ingest.service'

/**
 * Joining the Python monitor's 47 zones to listings, alerts and IP status.
 *
 * Until this existed the monitor's results drove nothing at all — only a
 * five-zone Node checker wrote `ip_address.status`, and that checker recorded a
 * DNS error as "not listed". So the single most consequential blocklist in the
 * set was also the one most likely to silently report clean.
 *
 * The three things these tests hold down:
 *   an errored lookup is not a clean one;
 *   tier decides what a listing is allowed to do;
 *   one alert per target per tier, not one per zone.
 */

const NOW = new Date('2026-09-21T12:00:00Z')

const row = (over: Partial<MonitorStatusRow> = {}): MonitorStatusRow => ({
  organizationId: 'org1',
  target: '46.224.61.102',
  targetType: 'ip',
  zone: 'Spamhaus ZEN',
  status: 'clean',
  listed: false,
  response: null,
  lastChecked: NOW,
  ...over,
})

const openListing = (over: Partial<OpenListing> = {}): OpenListing => ({
  id: 'l1',
  organizationId: 'org1',
  target: '46.224.61.102',
  zone: 'Spamhaus ZEN',
  severityTier: 1,
  listedAt: new Date('2026-09-01T00:00:00Z'),
  ...over,
})

describe('opening and closing listings', () => {
  it('opens a listing when a zone reports listed', () => {
    const r = reconcileListings(
      [row({ status: 'listed', listed: true, response: '127.0.0.2' })],
      [],
      NOW,
    )

    expect(r.toOpen).toHaveLength(1)
    expect(r.toOpen[0].zone).toBe('Spamhaus ZEN')
    expect(r.toOpen[0].severityTier).toBe(1)
    expect(r.toOpen[0].delistUrl).toContain('spamhaus.org')
  })

  it('closes a listing when the zone answers clean', () => {
    const r = reconcileListings(
      [row({ status: 'clean' })],
      [openListing()],
      NOW,
    )

    expect(r.toClose).toEqual(['l1'])
    expect(r.toOpen).toEqual([])
  })

  it('refreshes rather than duplicating a listing that is still listed', () => {
    const r = reconcileListings(
      [row({ status: 'listed', listed: true })],
      [openListing()],
      NOW,
    )

    expect(r.toOpen).toEqual([])
    expect(r.toRefresh).toEqual(['l1'])
  })
})

describe('an errored lookup is not a clean one', () => {
  it('does not close an open listing when the zone errored', () => {
    // This is the bug that mattered. The public Spamhaus mirrors refuse queries
    // from cloud resolvers; treating a refusal as "clean" would silently clear
    // a real listing and report the IP healthy.
    for (const status of [
      'error',
      'ratelimit',
      'access_blocked',
      'invalid_response',
    ]) {
      const r = reconcileListings([row({ status })], [openListing()], NOW)
      expect(r.toClose, status).toEqual([])
      expect(r.toOpen, status).toEqual([])
    }
  })

  it('does not open a listing on an errored lookup either', () => {
    const r = reconcileListings([row({ status: 'error' })], [], NOW)
    expect(r.toOpen).toEqual([])
  })

  it('surfaces the errors instead of swallowing them', () => {
    const r = reconcileListings(
      [row({ status: 'ratelimit', zone: 'Spamhaus ZEN' })],
      [],
      NOW,
    )
    expect(r.errors).toEqual([
      { target: '46.224.61.102', zone: 'Spamhaus ZEN', status: 'ratelimit' },
    ])
  })
})

describe('tier decides what a listing may do', () => {
  it('marks a target blacklisted only on a tier-1 listing', () => {
    const r = reconcileListings(
      [row({ zone: 'Spamhaus SBL', status: 'listed', listed: true })],
      [],
      NOW,
    )
    expect(r.blacklistedTargets).toEqual(['46.224.61.102'])
  })

  it('does not blacklist on UCEPROTECT', () => {
    // L2 lists a whole netblock and L3 a whole autonomous system, for other
    // people's traffic. Blocking the estate on that would be self-harm.
    const r = reconcileListings(
      [
        row({ zone: 'UCEPROTECT L2', status: 'listed', listed: true }),
        row({ zone: 'UCEPROTECT L3', status: 'listed', listed: true }),
      ],
      [],
      NOW,
    )

    expect(r.blacklistedTargets).toEqual([])
    expect(r.alerts).toEqual([])
    // Still recorded and visible.
    expect(r.toOpen).toHaveLength(2)
  })

  it('does not blacklist on a tier-2 listing, but does warn', () => {
    const r = reconcileListings(
      [row({ zone: 'SpamCop', status: 'listed', listed: true })],
      [],
      NOW,
    )

    expect(r.blacklistedTargets).toEqual([])
    expect(r.alerts).toHaveLength(1)
    expect(r.alerts[0].severity).toBe('warning')
  })

  it('stays quiet about the new-domain lists every fresh domain trips', () => {
    const r = reconcileListings(
      [
        row({
          target: 'mrtnstrt.co',
          targetType: 'domain',
          zone: 'SEM FRESH',
          status: 'listed',
          listed: true,
        }),
      ],
      [],
      NOW,
    )
    expect(r.alerts).toEqual([])
  })
})

describe('one alert per target per tier', () => {
  it('collapses a multi-zone Spamhaus listing into a single alert', () => {
    // A real Spamhaus listing trips ZEN, SBL and XBL together. Three alerts for
    // one event is how a channel becomes noise.
    const r = reconcileListings(
      [
        row({ zone: 'Spamhaus ZEN', status: 'listed', listed: true }),
        row({ zone: 'Spamhaus SBL', status: 'listed', listed: true }),
        row({ zone: 'Spamhaus XBL', status: 'listed', listed: true }),
      ],
      [],
      NOW,
    )

    expect(r.alerts).toHaveLength(1)
    expect(r.alerts[0].resourceId).toBe('46.224.61.102::tier1')
    expect(r.alerts[0].message).toContain('3 tier-1 blocklists')
    // All three listings are still recorded individually.
    expect(r.toOpen).toHaveLength(3)
  })

  it('separates tier 1 and tier 2 into their own alerts', () => {
    const r = reconcileListings(
      [
        row({ zone: 'Spamhaus ZEN', status: 'listed', listed: true }),
        row({ zone: 'SpamCop', status: 'listed', listed: true }),
      ],
      [],
      NOW,
    )

    expect(r.alerts.map((a) => a.resourceId).sort()).toEqual([
      '46.224.61.102::tier1',
      '46.224.61.102::tier2',
    ])
  })

  it('keeps separate targets separate', () => {
    const r = reconcileListings(
      [
        row({
          target: '1.1.1.1',
          zone: 'Spamhaus ZEN',
          status: 'listed',
          listed: true,
        }),
        row({
          target: '2.2.2.2',
          zone: 'Spamhaus ZEN',
          status: 'listed',
          listed: true,
        }),
      ],
      [],
      NOW,
    )
    expect(r.alerts).toHaveLength(2)
  })
})

describe('unknown zones', () => {
  it('defaults an unrecognised zone to tier 3 rather than dropping it', () => {
    // Silently discarding an unknown listing is how a newly added blocklist
    // becomes invisible. Tier 3 keeps it on screen without letting it block.
    const r = reconcileListings(
      [row({ zone: 'Some New List', status: 'listed', listed: true })],
      [],
      NOW,
    )

    expect(r.toOpen).toHaveLength(1)
    expect(r.toOpen[0].severityTier).toBe(3)
    expect(r.unknownZones).toEqual(['Some New List'])
    expect(r.blacklistedTargets).toEqual([])
  })
})

describe('hasTierOneAnswer', () => {
  it('is false when every tier-1 lookup errored', () => {
    // Nothing is known about the target, so its status must not be rewritten.
    // Writing "active" here publishes "clean" on the strength of a DNS timeout.
    const rows = [
      row({ zone: 'Spamhaus ZEN', status: 'error' }),
      row({ zone: 'Barracuda', status: 'ratelimit' }),
      row({ zone: 'SpamCop', status: 'clean' }),
    ]
    expect(hasTierOneAnswer(rows, '46.224.61.102')).toBe(false)
  })

  it('is true when at least one tier-1 zone answered', () => {
    const rows = [
      row({ zone: 'Spamhaus ZEN', status: 'error' }),
      row({ zone: 'Barracuda', status: 'clean' }),
    ]
    expect(hasTierOneAnswer(rows, '46.224.61.102')).toBe(true)
  })

  it('does not count a tier-2 answer as coverage', () => {
    const rows = [row({ zone: 'SpamCop', status: 'clean' })]
    expect(hasTierOneAnswer(rows, '46.224.61.102')).toBe(false)
  })
})

describe('URI blocklists refusing the query', () => {
  const refused = (over: Partial<MonitorStatusRow> = {}) =>
    row({
      target: '1mortonstreet.com',
      targetType: 'domain',
      zone: 'URIBL Black',
      status: 'listed',
      listed: true,
      response: '127.0.0.1',
      ...over,
    })

  it('does not treat 127.0.0.1 from a URI blocklist as a listing', () => {
    // URIBL and SURBL return 127.0.0.1 to resolvers they do not recognise. It
    // is an error dressed as an answer — the one response in 127.0.0.0/8 that
    // does not mean "listed".
    const r = reconcileListings([refused()], [], NOW)

    expect(r.toOpen).toEqual([])
    expect(r.alerts).toEqual([])
    expect(r.blacklistedTargets).toEqual([])
  })

  it('reports it as a refused query rather than silently dropping it', () => {
    const r = reconcileListings([refused()], [], NOW)
    expect(r.errors).toEqual([
      {
        target: '1mortonstreet.com',
        zone: 'URIBL Black',
        status: 'query_refused',
      },
    ])
  })

  it('does not close an existing listing on a refused query', () => {
    const open = openListing({
      target: '1mortonstreet.com',
      zone: 'URIBL Black',
    })
    const r = reconcileListings([refused()], [open], NOW)
    expect(r.toClose).toEqual([])
  })

  it('still accepts a real listing code from the same zone', () => {
    // 127.0.0.2 and friends are genuine. Only .1 is the refusal.
    const r = reconcileListings([refused({ response: '127.0.0.2' })], [], NOW)
    expect(r.toOpen).toHaveLength(1)
  })

  it('accepts 127.0.0.1 from an IP blocklist, where it is a real code', () => {
    // The refusal convention is specific to the URI lists. On an IP zone the
    // same address is an ordinary listing response.
    const r = reconcileListings(
      [
        row({
          targetType: 'ip',
          zone: 'Barracuda',
          status: 'listed',
          listed: true,
          response: '127.0.0.1',
        }),
      ],
      [],
      NOW,
    )
    expect(r.toOpen).toHaveLength(1)
  })

  it('accepts the real Spamhaus DBL code', () => {
    // 127.0.1.2 — three of this estate's sending domains carry it right now.
    const r = reconcileListings(
      [
        row({
          target: 'mortonsourcing.com',
          targetType: 'domain',
          zone: 'Spamhaus DBL',
          status: 'listed',
          listed: true,
          response: '127.0.1.2',
        }),
      ],
      [],
      NOW,
    )

    expect(r.toOpen).toHaveLength(1)
    expect(r.alerts).toHaveLength(1)
    expect(r.alerts[0].severity).toBe('critical')
    expect(r.blacklistedTargets).toEqual(['mortonsourcing.com'])
  })
})

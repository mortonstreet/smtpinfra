import { describe, it, expect } from 'vitest'
import {
  reconcileAlerts,
  summarizeClosures,
  STALE_HORIZON_DAYS,
  type ConditionFacts,
  type OpenAlert,
} from '@/services/alert-reconciliation.service'

const NOW = new Date('2026-09-21T12:00:00Z')
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000)

const alert = (over: Partial<OpenAlert> = {}): OpenAlert => ({
  id: 'a1',
  type: 'blacklist_added',
  resourceType: 'ip',
  resourceId: 'ip-1',
  createdAt: daysAgo(10),
  ...over,
})

const facts = (
  stillFailing: Record<string, string[]>,
  observed: Record<string, string[]>,
): ConditionFacts => ({
  stillFailing: new Map(
    Object.entries(stillFailing).map(([k, v]) => [k, new Set(v)]),
  ),
  observed: new Map(Object.entries(observed).map(([k, v]) => [k, new Set(v)])),
})

describe('reconcileAlerts', () => {
  it('closes an alert whose condition was re-checked and is gone', () => {
    const result = reconcileAlerts(
      [alert()],
      facts({ blacklist_added: [] }, { blacklist_added: ['ip-1'] }),
      { now: NOW },
    )
    expect(result.close).toHaveLength(1)
    expect(result.close[0].reason).toBe('condition_cleared')
  })

  it('keeps an alert whose condition still holds', () => {
    const result = reconcileAlerts(
      [alert()],
      facts({ blacklist_added: ['ip-1'] }, { blacklist_added: ['ip-1'] }),
      { now: NOW },
    )
    expect(result.close).toEqual([])
    expect(result.keep).toHaveLength(1)
  })

  it('does NOT close an alert that was never re-checked', () => {
    // The rule this codebase keeps needing. A blocklist that did not answer, a
    // host that was unreachable — none of those are grounds to declare the
    // problem over. Treating absence of evidence as resolution is how a burned
    // IP gets reported as clean.
    const result = reconcileAlerts(
      [alert()],
      facts({ blacklist_added: [] }, { blacklist_added: [] }),
      { now: NOW },
    )
    expect(result.close).toEqual([])
    expect(result.unverifiable).toHaveLength(1)
  })

  it('distinguishes "not failing" from "not checked" for the same resource', () => {
    // Two alerts, identical but for whether their resource was observed.
    const result = reconcileAlerts(
      [
        alert({ id: 'seen', resourceId: 'ip-1' }),
        alert({ id: 'unseen', resourceId: 'ip-2' }),
      ],
      facts({ blacklist_added: [] }, { blacklist_added: ['ip-1'] }),
      { now: NOW },
    )
    expect(result.close.map((c) => c.alertId)).toEqual(['seen'])
    expect(result.unverifiable.map((a) => a.id)).toEqual(['unseen'])
  })

  it('closes an alert whose resource no longer exists', () => {
    const result = reconcileAlerts(
      [alert({ resourceId: 'retired-server' })],
      facts({ blacklist_added: [] }, { blacklist_added: ['ip-1'] }),
      { now: NOW, knownResources: new Set(['ip-1']) },
    )
    expect(result.close[0].reason).toBe('resource_gone')
  })

  it('does not call a resource gone when its type is not enumerated', () => {
    // Caught against production. The three `blacklist_listed_critical` alerts
    // key on a composite `<domain>::tier1` with resourceType
    // `blacklist_listing`, which no table enumerates — so all three were about
    // to be closed as "resource gone" while the Spamhaus DBL listings behind
    // them were genuinely open. Closing a live critical alert because we do
    // not recognise its id format is the worst thing this file could do.
    const result = reconcileAlerts(
      [
        alert({
          type: 'blacklist_listed_critical',
          resourceType: 'blacklist_listing',
          resourceId: 'mortonsourcing.com::tier1',
        }),
      ],
      facts(
        { blacklist_listed_critical: ['mortonsourcing.com::tier1'] },
        { blacklist_listed_critical: ['mortonsourcing.com::tier1'] },
      ),
      {
        now: NOW,
        knownResources: new Set(['ip-1']),
        knownResourceTypes: new Set(['ip', 'domain']),
      },
    )
    expect(result.close).toEqual([])
    expect(result.keep).toHaveLength(1)
  })

  it('still closes a gone resource whose type IS enumerated', () => {
    const result = reconcileAlerts(
      [alert({ resourceType: 'ip', resourceId: 'deleted-ip' })],
      facts({ blacklist_added: [] }, { blacklist_added: ['ip-1'] }),
      {
        now: NOW,
        knownResources: new Set(['ip-1']),
        knownResourceTypes: new Set(['ip']),
      },
    )
    expect(result.close[0].reason).toBe('resource_gone')
  })

  it('does not call a resource gone when nothing was checked at all', () => {
    // Without an observation pass we have no basis to claim the resource is
    // missing rather than simply unqueried.
    const result = reconcileAlerts(
      [alert({ resourceId: 'unknown-thing' })],
      { stillFailing: new Map(), observed: new Map() },
      { now: NOW, knownResources: new Set(['ip-1']) },
    )
    expect(result.close).toEqual([])
  })

  it('closes an alert older than the stale horizon that no check covers', () => {
    // The 202 auth_failure rows point at domain ids from a checker that has
    // since been replaced, so no amount of re-checking will ever produce
    // evidence about them either way. This is the only path that closes
    // without positive evidence.
    const result = reconcileAlerts(
      [
        alert({
          type: 'auth_failure',
          createdAt: daysAgo(STALE_HORIZON_DAYS + 1),
        }),
      ],
      { stillFailing: new Map(), observed: new Map() },
      { now: NOW },
    )
    expect(result.close[0].reason).toBe('stale_beyond_horizon')
    expect(result.close[0].detail).toMatch(/no longer runs/)
  })

  it('leaves a recent unverifiable alert open rather than ageing it out', () => {
    const result = reconcileAlerts(
      [alert({ createdAt: daysAgo(STALE_HORIZON_DAYS - 1) })],
      { stillFailing: new Map(), observed: new Map() },
      { now: NOW },
    )
    expect(result.close).toEqual([])
    expect(result.unverifiable).toHaveLength(1)
  })

  it('prefers positive evidence over the stale horizon', () => {
    // An old alert that IS re-checked and still failing must stay open, not be
    // aged out because it happens to be old.
    const result = reconcileAlerts(
      [alert({ createdAt: daysAgo(200) })],
      facts({ blacklist_added: ['ip-1'] }, { blacklist_added: ['ip-1'] }),
      { now: NOW },
    )
    expect(result.close).toEqual([])
    expect(result.keep).toHaveLength(1)
  })

  it('scopes facts by alert type', () => {
    // A resource cleared of one condition is not cleared of another.
    const result = reconcileAlerts(
      [
        alert({ id: 'bl', type: 'blacklist_added', resourceId: 'ip-1' }),
        alert({ id: 'auth', type: 'auth_failure', resourceId: 'ip-1' }),
      ],
      facts(
        { blacklist_added: [], auth_failure: ['ip-1'] },
        { blacklist_added: ['ip-1'], auth_failure: ['ip-1'] },
      ),
      { now: NOW },
    )
    expect(result.close.map((c) => c.alertId)).toEqual(['bl'])
    expect(result.keep.map((a) => a.id)).toEqual(['auth'])
  })

  it('handles an empty alert list', () => {
    const result = reconcileAlerts(
      [],
      { stillFailing: new Map(), observed: new Map() },
      { now: NOW },
    )
    expect(result).toEqual({ close: [], keep: [], unverifiable: [] })
  })
})

describe('summarizeClosures', () => {
  it('groups by type and reason so an operator sees counts, not 191 lines', () => {
    const closures = [
      ...Array.from({ length: 3 }, (_, i) => ({
        alertId: `a${i}`,
        type: 'auth_failure',
        resourceId: `r${i}`,
        reason: 'stale_beyond_horizon' as const,
        detail: '',
      })),
      {
        alertId: 'b1',
        type: 'blacklist_added',
        resourceId: 'ip-1',
        reason: 'condition_cleared' as const,
        detail: '',
      },
    ]
    expect(summarizeClosures(closures)).toEqual([
      { type: 'auth_failure', reason: 'stale_beyond_horizon', count: 3 },
      { type: 'blacklist_added', reason: 'condition_cleared', count: 1 },
    ])
  })

  it('keeps the two close reasons distinct in the summary', () => {
    // An operator needs to know whether the automation is actually observing
    // conditions clear, or just ageing rows out.
    const closures = [
      {
        alertId: '1',
        type: 'x',
        resourceId: 'r',
        reason: 'condition_cleared' as const,
        detail: '',
      },
      {
        alertId: '2',
        type: 'x',
        resourceId: 'r',
        reason: 'stale_beyond_horizon' as const,
        detail: '',
      },
    ]
    expect(summarizeClosures(closures)).toHaveLength(2)
  })
})

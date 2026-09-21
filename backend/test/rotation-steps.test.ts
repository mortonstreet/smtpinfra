import { describe, it, expect } from 'vitest'

/**
 * The decisions inside the live rotation steps that are worth pinning.
 *
 * These reproduce the pure logic rather than importing the steps themselves:
 * every step talks to SSH, Smartlead, DNS and the database, so testing them
 * end to end would be testing the mocks. What is reproduced here is the part
 * that would silently do damage if it were wrong — how domains are packed onto
 * IPs, and what retire refuses to run over.
 */

interface Bin {
  serverId: string
  domains: number
  mailboxes: number
}

/** Mirrors the packing rule in stepSplit. */
const place = (
  sizes: number[],
  servers: number,
  maxDomainsPerIp: number,
  maxMailboxesPerIp: number,
): Bin[] | null => {
  const bins: Bin[] = Array.from({ length: servers }, (_, i) => ({
    serverId: `s${i}`,
    domains: 0,
    mailboxes: 0,
  }))

  for (const size of [...sizes].sort((a, b) => b - a)) {
    const slot = bins
      .filter(
        (b) =>
          b.domains < maxDomainsPerIp &&
          b.mailboxes + size <= maxMailboxesPerIp,
      )
      .sort((a, b) => a.mailboxes - b.mailboxes)[0]
    if (!slot) return null
    slot.domains += 1
    slot.mailboxes += size
  }

  return bins
}

describe('stepSplit packing', () => {
  it('never exceeds the mailbox cap that burned the last IP', () => {
    const bins = place(Array(16).fill(20), 8, 8, 50)
    expect(bins).not.toBeNull()
    for (const bin of bins!) expect(bin.mailboxes).toBeLessThanOrEqual(50)
  })

  it('never exceeds the domain cap', () => {
    const bins = place(Array(24).fill(2), 4, 8, 50)
    expect(bins).not.toBeNull()
    for (const bin of bins!) expect(bin.domains).toBeLessThanOrEqual(8)
  })

  it('refuses rather than overfilling when capacity is short', () => {
    // 360 mailboxes onto one 50-mailbox server is the original failure.
    expect(place(Array(90).fill(4), 1, 8, 50)).toBeNull()
  })

  it('spreads instead of filling the first server', () => {
    const bins = place(Array(8).fill(10), 4, 8, 50)!
    const loads = bins.map((b) => b.mailboxes)
    // Least-loaded-first placement: nothing should be empty while another is full.
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(10)
  })

  it('places the largest domain first so it is not stranded', () => {
    // 90 mailboxes into 2x50. Largest-first packs it: 40 alone, then the five
    // 10s fill the other bin and top the first back up to 50. Smallest-first
    // would scatter the 10s across both bins and leave no room for the 40.
    expect(place([40, 10, 10, 10, 10, 10], 2, 8, 50)).not.toBeNull()
  })

  it('refuses a set that genuinely cannot be packed', () => {
    // 100 mailboxes into 2x50 looks like an exact fit, but 40+15 is 55, so no
    // arrangement works. Refusing beats silently exceeding the cap.
    expect(place([40, 15, 15, 15, 15], 2, 8, 50)).toBeNull()
  })

  it('is deterministic across runs', () => {
    const a = place([30, 20, 10, 5], 2, 8, 50)
    const b = place([30, 20, 10, 5], 2, 8, 50)
    expect(a).toEqual(b)
  })
})

/** Mirrors the drain gate in stepRetire. */
const mayRetire = (drainUntil: string | undefined, now: number) => {
  if (!drainUntil) return false
  return now >= Date.parse(drainUntil)
}

describe('stepRetire drain gate', () => {
  const until = '2026-09-24T00:00:00.000Z'

  it('refuses without a drain window', () => {
    expect(mayRetire(undefined, Date.parse(until))).toBe(false)
  })

  it('refuses while the window is open', () => {
    expect(mayRetire(until, Date.parse('2026-09-23T23:00:00.000Z'))).toBe(false)
  })

  it('permits once the window has elapsed', () => {
    expect(mayRetire(until, Date.parse('2026-09-24T00:00:01.000Z'))).toBe(true)
  })
})

/** Mirrors the ramp rule in stepWarm. */
const nextLimit = (current: number) =>
  Math.min(current === 0 ? 5 : current * 2, 30)

describe('stepWarm ramp', () => {
  it('starts low on a cold IP', () => {
    expect(nextLimit(0)).toBe(5)
  })

  it('climbs but never past the cap', () => {
    const path = [0, 5, 10, 20, 30].map(nextLimit)
    expect(path).toEqual([5, 10, 20, 30, 30])
  })

  it('never jumps straight to the volume that burned the last IP', () => {
    // 360 mailboxes went to ~10/day each immediately, ~3,600/day from one IP.
    expect(nextLimit(0)).toBeLessThan(10)
  })
})

/** Mirrors the gate-approval rule in runRotationPlan. */
const gateApproved = (step: string, approved: string[]) =>
  approved.includes(step)

describe('gate approval is per step', () => {
  it('approving cutover does not approve retire', () => {
    expect(gateApproved('retire', ['cutover'])).toBe(false)
  })

  it('approving nothing approves nothing', () => {
    expect(gateApproved('cutover', [])).toBe(false)
  })

  it('approves only what is named', () => {
    expect(gateApproved('cutover', ['cutover'])).toBe(true)
  })
})

/** Mirrors the repeat signal that keeps the warmup ramp going. */
const REPEAT = '__repeatStep'
const shouldRepeat = (output: Record<string, unknown>) =>
  Boolean(output[REPEAT])

describe('warm repeats until it reaches the ceiling', () => {
  const ceiling = 30
  const step = (current: number) => {
    const next = Math.min(current === 0 ? 5 : current * 2, ceiling)
    return { ...(next >= ceiling ? {} : { [REPEAT]: true }), dailyLimit: next }
  }

  it('asks to run again on every rung below the ceiling', () => {
    for (const current of [0, 5, 10]) {
      expect(shouldRepeat(step(current))).toBe(true)
    }
  })

  it('stops asking once the ceiling is reached', () => {
    expect(shouldRepeat(step(20))).toBe(false)
    expect(step(20).dailyLimit).toBe(ceiling)
  })

  it('climbs the whole ramp rather than stopping at the first rung', () => {
    // Without the repeat signal the state machine marks warm complete after
    // one run and the estate sits at 5/day forever, looking like success.
    let limit = 0
    const path: number[] = []
    for (let day = 0; day < 6; day++) {
      const result = step(limit)
      limit = result.dailyLimit
      path.push(limit)
      if (!shouldRepeat(result)) break
    }
    expect(path).toEqual([5, 10, 20, 30])
  })
})

/** Mirrors the scoped bounce gate in stepWarm. */
const mayRamp = (
  newIpRows: { label: string; ratePct: number }[],
  ceiling: number,
) => {
  if (newIpRows.length === 0) return true
  const worst = newIpRows.reduce((m, r) => (r.ratePct > m.ratePct ? r : m))
  return worst.ratePct <= ceiling
}

describe('warm gates on the new IPs, not the estate', () => {
  it('allows the first ramp when the new IPs have no history', () => {
    // The estate is still bouncing at ~39% from the burned IP here. Gating on
    // that would refuse every ramp forever and strand the estate at 5/day.
    expect(mayRamp([], 2)).toBe(true)
  })

  it('refuses when a new IP is itself bouncing', () => {
    expect(mayRamp([{ label: '1.2.3.4', ratePct: 6 }], 2)).toBe(false)
  })

  it('refuses on the worst IP, not the average', () => {
    // Averaging would let a failing IP hide behind a healthy one and keep
    // ramping it into a block.
    expect(
      mayRamp(
        [
          { label: '1.2.3.4', ratePct: 0.1 },
          { label: '5.6.7.8', ratePct: 9 },
        ],
        2,
      ),
    ).toBe(false)
  })

  it('allows when every new IP is healthy', () => {
    expect(
      mayRamp(
        [
          { label: '1.2.3.4', ratePct: 0.4 },
          { label: '5.6.7.8', ratePct: 1.1 },
        ],
        2,
      ),
    ).toBe(true)
  })
})

import * as steps from '@/services/rotation-steps.service'

/**
 * Every step in the plan must have something behind it.
 *
 * The eight steps after preflight existed as plan rows for a while with no
 * implementation, so a plan could be created, displayed, and run — and would
 * fail at `split` with "not implemented yet" after having already provisioned
 * and billed servers. This asserts the dispatch surface is complete rather
 * than trusting a switch statement to stay exhaustive.
 */
describe('every live rotation step is implemented', () => {
  const liveSteps = [
    'stepSplit',
    'stepMailboxes',
    'stepDns',
    'stepCutover',
    'stepRepoint',
    'stepDrain',
    'stepWarm',
    'stepRetire',
  ] as const

  for (const name of liveSteps) {
    it(`${name} exists and is callable`, () => {
      expect(typeof steps[name]).toBe('function')
    })
  }

  it('exposes the repeat signal the state machine depends on', () => {
    // If this helper disappeared, warm would silently complete at the first
    // rung again rather than failing loudly.
    expect(typeof steps.shouldRepeatStep).toBe('function')
    expect(steps.shouldRepeatStep({ [steps.REPEAT_STEP]: true })).toBe(true)
    expect(steps.shouldRepeatStep({})).toBe(false)
    expect(steps.shouldRepeatStep(null)).toBe(false)
  })
})

// ============================================
// What the split is allowed to migrate
// ============================================

/**
 * Mirrors the two filters `stepSplit` applies before packing.
 *
 * Both were added after the plan created on 2026-09-17 went stale underneath
 * itself: three days later thirteen of its ninety domains lapsed at the
 * registrar, and 155 of its 360 mailboxes were reconciled to `paused` after
 * being found not to have sent in weeks. Re-running the plan unchanged would
 * have migrated all thirteen dead domains and sized the new IPs for 155
 * mailboxes that do not send.
 */
interface SplitCandidate {
  name: string
  riskLevel: string | null
  mailboxes: Array<{ status: string }>
}

const deliverable = (d: SplitCandidate) => d.riskLevel !== 'expired'
const activeCount = (d: SplitCandidate) =>
  d.mailboxes.filter((m) => m.status === 'active').length

describe('split eligibility', () => {
  const estate: SplitCandidate[] = [
    {
      name: 'mrtnstrt.co',
      riskLevel: 'ok',
      mailboxes: [
        { status: 'active' },
        { status: 'active' },
        { status: 'paused' },
        { status: 'paused' },
      ],
    },
    {
      name: 'trymortonai.com',
      riskLevel: 'expired',
      mailboxes: [{ status: 'active' }, { status: 'active' }],
    },
    {
      name: 'm0rtonstreet.com',
      riskLevel: 'critical',
      mailboxes: [{ status: 'active' }],
    },
    {
      name: 'goopbob.pro',
      riskLevel: null,
      mailboxes: [{ status: 'active' }],
    },
  ]

  it('refuses to migrate a domain whose registration lapsed', () => {
    // No MX, SPF, DKIM or DMARC. Migrating it spends a fresh IP's first
    // impressions on mail that cannot authenticate.
    const placed = estate.filter(deliverable).map((d) => d.name)
    expect(placed).not.toContain('trymortonai.com')
  })

  it('still migrates a domain that merely expires soon', () => {
    // `critical` means renew it, not that mail cannot route today. Dropping it
    // would take working capacity out of the rotation for a problem that has
    // not happened.
    expect(estate.filter(deliverable).map((d) => d.name)).toContain(
      'm0rtonstreet.com',
    )
  })

  it('migrates a domain the registrar does not know about', () => {
    // Unknown is not expired. goopbob.pro is the test inbox and is held
    // elsewhere; excluding it on absence of evidence would silently shrink the
    // estate.
    expect(estate.filter(deliverable).map((d) => d.name)).toContain(
      'goopbob.pro',
    )
  })

  it('sizes a domain by mailboxes that actually send', () => {
    // The per-IP cap is expressed in mailboxes, so counting paused ones
    // reserves capacity on the new IP for mail that will never be sent.
    const mrtn = estate.find((d) => d.name === 'mrtnstrt.co')!
    expect(mrtn.mailboxes).toHaveLength(4)
    expect(activeCount(mrtn)).toBe(2)
  })

  it('leaves a domain with nothing left to send out of the plan', () => {
    const emptied: SplitCandidate = {
      name: 'dormant.com',
      riskLevel: 'ok',
      mailboxes: [{ status: 'paused' }, { status: 'paused' }],
    }
    expect(activeCount(emptied)).toBe(0)
  })
})

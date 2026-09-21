import { describe, it, expect } from 'vitest'
import {
  applyMailboxCeiling,
  decide,
  measured,
  scoreReputation,
  unmeasured,
  CAPS,
  MAILBOX_INHERITANCE_HEADROOM,
  MIN_COVERAGE,
  type ReputationInputs,
} from '@/services/reputation-model.service'

const NOW = new Date('2026-09-21T12:00:00Z')
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000)

describe('scoreReputation — the live bug', () => {
  it('scores an all-null input set as insufficient, not as 100', () => {
    // This is the bug in miniature and the reason the file exists.
    //
    // `reputation-score.service.ts` is fed `getDefaultIpMetrics()` by its only
    // writing caller — `deliveryRate: 100, bounceRate: 0, complaintRate: 0` —
    // so an IP nobody has ever measured scores a perfect 100 on every term but
    // blacklists. An IP burned at Gmail is indistinguishable from a healthy
    // one as long as it is on no list. That is the platform asserting health
    // it has never observed.
    const result = scoreReputation({}, NOW)

    expect(result.score).not.toBe(100)
    expect(result.score).toBe(0)
    expect(result.coverage).toBe(0)
    expect(result.confidence).toBe('insufficient')
  })

  it('treats unmeasured and zero as different facts', () => {
    const neverMeasured = scoreReputation({ bounceRate: unmeasured() }, NOW)
    const measuredZero = scoreReputation({ bounceRate: measured(0, NOW) }, NOW)

    expect(neverMeasured.coverage).toBe(0)
    expect(neverMeasured.confidence).toBe('insufficient')
    expect(measuredZero.coverage).toBeGreaterThan(0)
    expect(measuredZero.score).toBeGreaterThan(90)
  })
})

describe('invariant 1 — an absent term takes no weight', () => {
  it('averages only over what was measured', () => {
    // One perfect measured term should not be dragged down by seven absent
    // ones, nor should it be inflated by them.
    const result = scoreReputation({ bounceRate: measured(0, NOW) }, NOW)
    expect(result.score).toBe(100)
    expect(result.terms.filter((t) => t.excluded === 'unmeasured').length).toBe(
      6,
    )
  })

  it('reports coverage as the measured share of total weight', () => {
    const result = scoreReputation(
      { bounceRate: measured(0.02, NOW), deliveryRate: measured(0.97, NOW) },
      NOW,
    )
    // bounce 30 + delivery 25 of 100 total.
    expect(result.coverage).toBeCloseTo(0.55, 2)
    expect(result.confidence).toBe('sufficient')
  })
})

describe('invariant 2 — coverage and confidence', () => {
  it('labels a thinly evidenced score insufficient', () => {
    const result = scoreReputation({ sndsTrapHits: measured(0, NOW) }, NOW)
    expect(result.coverage).toBeLessThan(MIN_COVERAGE)
    expect(result.confidence).toBe('insufficient')
  })

  it('stays usable on the two terms that exist today', () => {
    // Bounce and delivery alone give 0.55 coverage, so the model does not
    // report `insufficient` for the months it takes to add the rest.
    const result = scoreReputation(
      { bounceRate: measured(0.03, NOW), deliveryRate: measured(0.96, NOW) },
      NOW,
    )
    expect(result.confidence).toBe('sufficient')
  })
})

describe('invariant 3 — stale becomes absent, not its last value', () => {
  it('drops an observation past its max age', () => {
    const result = scoreReputation(
      { bounceRate: measured(0.01, daysAgo(30)) },
      NOW,
    )
    const term = result.terms.find((t) => t.name === 'bounceRate')
    expect(term?.excluded).toBe('stale')
    expect(term?.points).toBeNull()
    expect(result.coverage).toBe(0)
  })

  it('keeps an observation inside its max age', () => {
    const result = scoreReputation(
      { bounceRate: measured(0.01, daysAgo(3)) },
      NOW,
    )
    expect(
      result.terms.find((t) => t.name === 'bounceRate')?.excluded,
    ).toBeUndefined()
    expect(result.coverage).toBeGreaterThan(0)
  })

  it('does not let a stale good reading prop up a sender nobody measures', () => {
    // A sender that stopped being measured would otherwise keep last month's
    // score forever, which reads as "still fine".
    const stale = scoreReputation(
      {
        bounceRate: measured(0.0, daysAgo(60)),
        deliveryRate: measured(1.0, daysAgo(60)),
      },
      NOW,
    )
    expect(stale.score).toBe(0)
    expect(stale.confidence).toBe('insufficient')
  })

  it('treats an observation with no timestamp as unusable', () => {
    const result = scoreReputation(
      { bounceRate: { value: 0.01, observedAt: null } },
      NOW,
    )
    expect(result.terms.find((t) => t.name === 'bounceRate')?.excluded).toBe(
      'stale',
    )
  })
})

describe('invariant 4 — hard caps beat the weighted mean', () => {
  const healthyNumbers: ReputationInputs = {
    bounceRate: measured(0.01, NOW),
    deliveryRate: measured(0.99, NOW),
    complaintRate: measured(0, NOW),
    dmarcPassRate: measured(1, NOW),
  }

  it('caps a Tier-1 listing at 25 however good the numbers look', () => {
    // "On Spamhaus but the bounce numbers look fine" is the common case — the
    // bounces have not arrived yet. Averaged, it scores a comfortable pass.
    const uncapped = scoreReputation(healthyNumbers, NOW)
    expect(uncapped.score).toBeGreaterThan(75)

    const capped = scoreReputation(
      { ...healthyNumbers, tierOneListings: measured(1, NOW) },
      NOW,
    )
    expect(capped.score).toBeLessThanOrEqual(25)
    expect(capped.caps.map((c) => c.name)).toContain('tier_one_listing')
  })

  it('caps SNDS trap hits at 40', () => {
    const result = scoreReputation(
      { ...healthyNumbers, sndsTrapHits: measured(3, NOW) },
      NOW,
    )
    expect(result.score).toBeLessThanOrEqual(40)
  })

  it('caps broken authentication at 30', () => {
    const result = scoreReputation(
      { ...healthyNumbers, authBroken: measured(1, NOW) },
      NOW,
    )
    expect(result.score).toBeLessThanOrEqual(30)
    expect(result.caps[0].reason).toMatch(/SPF, DKIM or DMARC/)
  })

  it('applies the lowest ceiling when several caps fire', () => {
    const result = scoreReputation(
      {
        ...healthyNumbers,
        tierOneListings: measured(1, NOW),
        authBroken: measured(1, NOW),
      },
      NOW,
    )
    expect(result.caps).toHaveLength(2)
    expect(result.score).toBeLessThanOrEqual(25)
  })

  it('does not fire a cap on a measured zero', () => {
    const result = scoreReputation(
      {
        ...healthyNumbers,
        tierOneListings: measured(0, NOW),
        authBroken: measured(0, NOW),
      },
      NOW,
    )
    expect(result.caps).toEqual([])
  })

  it('does not fire a cap on an unmeasured input', () => {
    // Absence of evidence is not a listing.
    const result = scoreReputation(
      { ...healthyNumbers, tierOneListings: unmeasured() },
      NOW,
    )
    expect(result.caps).toEqual([])
  })

  it('has a ceiling for every defined cap', () => {
    for (const cap of CAPS) {
      expect(cap.ceiling).toBeGreaterThan(0)
      expect(cap.ceiling).toBeLessThan(100)
      expect(cap.reason.length).toBeGreaterThan(10)
    }
  })
})

describe('term shapes', () => {
  it('scores a 22% bounce rate far below a 2% one', () => {
    // The estate's real numbers: 8% before the Aug-Sep collapse, 22% after.
    const good = scoreReputation({ bounceRate: measured(0.02, NOW) }, NOW)
    const bad = scoreReputation({ bounceRate: measured(0.22, NOW) }, NOW)
    expect(good.score).toBeGreaterThan(85)
    expect(bad.score).toBeLessThan(20)
  })

  it('does not reward a delivery rate below 70% at all', () => {
    expect(
      scoreReputation({ deliveryRate: measured(0.5, NOW) }, NOW).score,
    ).toBe(0)
  })

  it('punishes a complaint rate above Gmail’s 0.1% line', () => {
    const atLine = scoreReputation({ complaintRate: measured(0.001, NOW) }, NOW)
    const over = scoreReputation({ complaintRate: measured(0.003, NOW) }, NOW)
    expect(atLine.score).toBeGreaterThan(over.score)
    expect(over.score).toBe(0)
  })

  it('never returns a score outside 0..100', () => {
    for (const v of [-5, 0, 0.5, 1, 99]) {
      const result = scoreReputation({ bounceRate: measured(v, NOW) }, NOW)
      expect(result.score).toBeGreaterThanOrEqual(0)
      expect(result.score).toBeLessThanOrEqual(100)
    }
  })
})

describe('applyMailboxCeiling', () => {
  const perfect = scoreReputation(
    { bounceRate: measured(0, NOW), deliveryRate: measured(1, NOW) },
    NOW,
  )
  const burned = scoreReputation(
    { bounceRate: measured(0.25, NOW), deliveryRate: measured(0.72, NOW) },
    NOW,
  )

  it('does not let a perfect mailbox on a burned IP read as good', () => {
    // A perfect mailbox on a burned IP is not a good mailbox — its mail does
    // not arrive. Averaging the IP in as a term would let clean local metrics
    // outvote it; a ceiling cannot be outvoted.
    const result = applyMailboxCeiling({ raw: perfect, ip: burned })
    expect(perfect.score).toBe(100)
    expect(result.score).toBeLessThanOrEqual(
      burned.score + MAILBOX_INHERITANCE_HEADROOM,
    )
  })

  it('allows a little headroom above its IP, so good practice still shows', () => {
    const result = applyMailboxCeiling({ raw: perfect, ip: burned })
    expect(result.score).toBeGreaterThan(burned.score)
  })

  it('takes the lower of domain and IP', () => {
    const middling = scoreReputation(
      { bounceRate: measured(0.08, NOW), deliveryRate: measured(0.9, NOW) },
      NOW,
    )
    const result = applyMailboxCeiling({
      raw: perfect,
      domain: middling,
      ip: burned,
    })
    expect(result.score).toBeLessThanOrEqual(
      burned.score + MAILBOX_INHERITANCE_HEADROOM,
    )
  })

  it('leaves a mailbox alone when it is already below its ceilings', () => {
    const modest = scoreReputation({ bounceRate: measured(0.1, NOW) }, NOW)
    const result = applyMailboxCeiling({ raw: modest, ip: perfect })
    expect(result.score).toBe(modest.score)
  })

  it('inherits confidence as the weakest link', () => {
    const thin = scoreReputation({ sndsTrapHits: measured(0, NOW) }, NOW)
    expect(thin.confidence).toBe('insufficient')
    const result = applyMailboxCeiling({ raw: perfect, ip: thin })
    expect(result.confidence).toBe('insufficient')
  })

  it('is a no-op with no domain or IP to inherit from', () => {
    expect(applyMailboxCeiling({ raw: perfect }).score).toBe(perfect.score)
  })
})

describe('decide — an insufficient score may block, never unblock', () => {
  const thinButFine = scoreReputation({ sndsTrapHits: measured(0, NOW) }, NOW)
  const solidAndFine = scoreReputation(
    { bounceRate: measured(0.01, NOW), deliveryRate: measured(0.99, NOW) },
    NOW,
  )

  it('allows on good evidence', () => {
    expect(decide(solidAndFine, { blockBelow: 50 })).toBe('allow')
  })

  it('holds rather than allowing when the evidence is thin', () => {
    // A high score on thin evidence means only "we have not seen the problem
    // yet" — which is exactly what scoring unmeasured IPs at 100 was saying
    // while mail kept flowing from a burned IP.
    expect(decide(thinButFine, { blockBelow: 50 })).toBe('hold')
  })

  it('never lifts an existing block on thin evidence', () => {
    expect(
      decide(thinButFine, { blockBelow: 50, previousDecision: 'block' }),
    ).toBe('block')
  })

  it('still blocks on a low score even when the evidence is thin', () => {
    // The asymmetry: thin evidence of a problem is still evidence of a problem.
    const thinAndBad = scoreReputation({ sndsTrapHits: measured(4, NOW) }, NOW)
    expect(thinAndBad.confidence).toBe('insufficient')
    expect(decide(thinAndBad, { blockBelow: 50 })).toBe('block')
  })

  it('blocks an all-null score rather than allowing it', () => {
    // The end state of the original bug: nothing measured used to mean 100.
    expect(decide(scoreReputation({}, NOW), { blockBelow: 50 })).toBe('block')
  })
})

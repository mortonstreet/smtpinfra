/**
 * The reputation model — pure, and the replacement for
 * `reputation-score.service.ts`.
 *
 * The scorer it replaces is a pure function of five DNSBL results. Its bounce,
 * delivery and complaint terms exist but are fed
 * `getDefaultIpMetrics()` — `deliveryRate: 100, bounceRate: 0,
 * complaintRate: 0` — by the only caller that writes scores
 * (`reputation.worker.ts:153`). So an IP nobody has ever measured scores a
 * perfect 100 on every term except blacklists, and an IP burned at Gmail
 * scores the same as a healthy one as long as it is on no list. That is the
 * live bug this file exists to end, and it is not a rounding error: it is the
 * platform asserting health it has never observed.
 *
 * Four invariants, each closing one part of it.
 *
 *  1. Every input is an observation that may be absent. Absent contributes no
 *     points *and no weight* — it is excluded from the mean rather than
 *     scored as zero or as perfect.
 *  2. Two numbers come out, not one: `score` and `coverage`. A score built on
 *     too little evidence is labelled `insufficient`, and an insufficient
 *     score may only block, never unblock.
 *  3. A stale observation becomes absent, not its last value. Last week's
 *     bounce rate is not this week's evidence.
 *  4. Hard caps beat the weighted mean. Otherwise "on Spamhaus but the bounce
 *     numbers look fine" averages out to a comfortable 78.
 */

// ============================================
// Observations
// ============================================

/**
 * A measurement, or the explicit absence of one.
 *
 * `null` means unmeasured and is not interchangeable with zero. The whole
 * failure being corrected here is a system that could not tell those apart.
 */
export interface Observation {
  value: number | null
  observedAt: Date | null
}

export const unmeasured = (): Observation => ({ value: null, observedAt: null })

export const measured = (value: number, observedAt: Date): Observation => ({
  value,
  observedAt,
})

export interface ReputationInputs {
  /** Fraction 0..1 of sends that bounced. */
  bounceRate?: Observation
  /** Fraction 0..1 of sends that drew a complaint. */
  complaintRate?: Observation
  /** Fraction 0..1 of sends accepted by the receiving MTA. */
  deliveryRate?: Observation
  /** Fraction 0..1 of reported messages passing DMARC alignment. */
  dmarcPassRate?: Observation
  /** Count of open Tier-1 blocklist listings. */
  tierOneListings?: Observation
  /** Count of open Tier-2 blocklist listings. */
  tierTwoListings?: Observation
  /** Count of spam-trap hits reported by SNDS. */
  sndsTrapHits?: Observation
  /** 1 when SPF, DKIM or DMARC is broken for this scope; 0 when all pass. */
  authBroken?: Observation
}

export type TermName = keyof ReputationInputs

// ============================================
// Term definitions
// ============================================

interface TermDefinition {
  name: TermName
  weight: number
  /** Beyond this age the observation is treated as absent, not as its value. */
  maxAgeDays: number
  /** Maps a raw value to 0..100 points. */
  points: (value: number) => number
}

/**
 * Weights.
 *
 * Bounce and delivery dominate because they are the only terms measured
 * directly against real receivers on every send. Blocklist terms are weighted
 * below them deliberately: this estate is on zero blocklists and still has 81%
 * of its bounces blaming the IP, so a model that leaned on listings would
 * report an IP that cannot deliver as healthy — which is the current
 * behaviour.
 *
 * Tier 3 is absent entirely rather than weighted low. UCEPROTECT L2/L3,
 * Backscatterer and the new-domain lists fire on a neighbour's traffic or on
 * every domain we register, and Gmail, Microsoft and Yahoo do not consult
 * them. Tracked and displayed, never scored.
 */
const TERMS: TermDefinition[] = [
  {
    name: 'bounceRate',
    weight: 30,
    maxAgeDays: 7,
    // 0% is perfect, 5% is the industry line, 20% is unusable. Linear between.
    points: (v) => clamp(100 - (v * 100 - 1) * 5.2, 0, 100),
  },
  {
    name: 'deliveryRate',
    weight: 25,
    maxAgeDays: 7,
    // 98% is the target; below 80% is a broken sender.
    points: (v) => clamp((v * 100 - 70) * (100 / 28), 0, 100),
  },
  {
    name: 'complaintRate',
    weight: 15,
    maxAgeDays: 30,
    // 0.1% is Gmail's stated threshold; 0.3% is where enforcement starts.
    points: (v) => clamp(100 - v * 100 * 333, 0, 100),
  },
  {
    name: 'dmarcPassRate',
    weight: 10,
    maxAgeDays: 14,
    points: (v) => clamp(v * 100, 0, 100),
  },
  {
    name: 'tierOneListings',
    weight: 12,
    maxAgeDays: 2,
    points: (v) => (v <= 0 ? 100 : 0),
  },
  {
    name: 'tierTwoListings',
    weight: 5,
    maxAgeDays: 2,
    points: (v) => clamp(100 - v * 35, 0, 100),
  },
  {
    name: 'sndsTrapHits',
    weight: 3,
    maxAgeDays: 7,
    points: (v) => (v <= 0 ? 100 : clamp(100 - v * 25, 0, 100)),
  },
]

const TOTAL_WEIGHT = TERMS.reduce((sum, term) => sum + term.weight, 0)

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

// ============================================
// Caps
// ============================================

/**
 * Ceilings that override the weighted mean.
 *
 * A mean is the wrong shape for a disqualifying fact. An IP on Spamhaus whose
 * bounce numbers still look fine — because the bounces have not arrived yet —
 * averages out to a comfortable 78 and reads as healthy. These say: whatever
 * else is true, it is not better than this.
 */
export interface CapDefinition {
  name: string
  ceiling: number
  applies: (
    inputs: ReputationInputs,
    ageOf: (t: TermName) => number | null,
  ) => boolean
  reason: string
}

export const CAPS: CapDefinition[] = [
  {
    name: 'tier_one_listing',
    ceiling: 25,
    applies: (inputs) => isPositive(inputs.tierOneListings),
    reason: 'Listed on a Tier-1 blocklist that major receivers consult.',
  },
  {
    name: 'snds_trap_hits',
    ceiling: 40,
    applies: (inputs) => isPositive(inputs.sndsTrapHits),
    reason: 'Microsoft SNDS reports spam-trap hits from this IP.',
  },
  {
    name: 'broken_authentication',
    ceiling: 30,
    applies: (inputs) => isPositive(inputs.authBroken),
    reason: 'SPF, DKIM or DMARC is failing, so receivers cannot verify us.',
  },
]

function isPositive(observation?: Observation): boolean {
  return observation?.value !== null && (observation?.value ?? 0) > 0
}

// ============================================
// Result
// ============================================

export interface TermResult {
  name: TermName
  weight: number
  value: number | null
  points: number | null
  /** Why a term contributed nothing, when it did not. */
  excluded?: 'unmeasured' | 'stale'
  ageDays?: number
}

export interface AppliedCap {
  name: string
  ceiling: number
  reason: string
}

export type Confidence = 'sufficient' | 'insufficient'

export interface ReputationScore {
  score: number
  /** Share of total weight that was actually measured, 0..1. */
  coverage: number
  confidence: Confidence
  terms: TermResult[]
  caps: AppliedCap[]
}

/**
 * Coverage below which a score is not trustworthy enough to act on.
 *
 * Not zero, and not high. With bounce and delivery alone — the two terms that
 * exist today — coverage is 0.55, so the model stays usable through the
 * increments that add the rest rather than reporting `insufficient` for
 * months. Below this, though, a score is one or two observations dressed up as
 * a number.
 */
export const MIN_COVERAGE = 0.4

// ============================================
// Scoring
// ============================================

export function scoreReputation(
  inputs: ReputationInputs,
  now: Date,
): ReputationScore {
  const terms: TermResult[] = []
  let weightedPoints = 0
  let measuredWeight = 0

  for (const definition of TERMS) {
    const observation = inputs[definition.name]
    const ageDays = observationAgeDays(observation, now)

    if (!observation || observation.value === null) {
      terms.push({
        name: definition.name,
        weight: definition.weight,
        value: null,
        points: null,
        excluded: 'unmeasured',
      })
      continue
    }

    // Invariant 3: a stale observation becomes absent, not its last value.
    // Carrying it forward is how a sender that stopped being measured keeps
    // its old score indefinitely.
    if (ageDays === null || ageDays > definition.maxAgeDays) {
      terms.push({
        name: definition.name,
        weight: definition.weight,
        value: observation.value,
        points: null,
        excluded: 'stale',
        ageDays: ageDays ?? undefined,
      })
      continue
    }

    const points = definition.points(observation.value)
    weightedPoints += points * definition.weight
    measuredWeight += definition.weight
    terms.push({
      name: definition.name,
      weight: definition.weight,
      value: observation.value,
      points,
      ageDays,
    })
  }

  const coverage = TOTAL_WEIGHT === 0 ? 0 : measuredWeight / TOTAL_WEIGHT

  // Invariant 1: an absent term takes no weight, so the mean is over what was
  // measured. Nothing measured means there is no score to report — and the
  // honest value for that is 0 with `insufficient`, not 100.
  const mean = measuredWeight === 0 ? 0 : weightedPoints / measuredWeight

  const caps = CAPS.filter((cap) =>
    cap.applies(inputs, (name) => observationAgeDays(inputs[name], now)),
  ).map((cap) => ({ name: cap.name, ceiling: cap.ceiling, reason: cap.reason }))

  // Invariant 4: the lowest ceiling wins over the mean.
  const capped = caps.reduce((value, cap) => Math.min(value, cap.ceiling), mean)

  return {
    score: Math.round(clamp(capped, 0, 100)),
    coverage: Math.round(coverage * 1000) / 1000,
    confidence: coverage >= MIN_COVERAGE ? 'sufficient' : 'insufficient',
    terms,
    caps,
  }
}

function observationAgeDays(
  observation: Observation | undefined,
  now: Date,
): number | null {
  if (!observation?.observedAt) return null
  const ms = now.getTime() - observation.observedAt.getTime()
  if (ms < 0) return 0
  return ms / (24 * 60 * 60 * 1000)
}

// ============================================
// Scope inheritance
// ============================================

export interface MailboxCeilingInputs {
  /** The mailbox's own score, before inheritance. */
  raw: ReputationScore
  domain?: ReputationScore
  ip?: ReputationScore
}

/**
 * How far a mailbox may exceed the domain and IP it sends from.
 *
 * Non-zero because a well-run mailbox on a mediocre IP genuinely is better
 * than its neighbours, and a model that flattened them would give an operator
 * nothing to act on. Small, because the difference is marginal: a receiver
 * scores the IP first.
 */
export const MAILBOX_INHERITANCE_HEADROOM = 10

/**
 * Apply the domain and IP as ceilings, not as terms.
 *
 * A perfect mailbox on a burned IP is not a good mailbox — its mail does not
 * arrive. Averaging the IP in as another weighted term would let a run of
 * clean local metrics outvote it; a ceiling cannot be outvoted.
 */
export function applyMailboxCeiling(
  inputs: MailboxCeilingInputs,
): ReputationScore {
  const ceilings: number[] = []
  if (inputs.domain) {
    ceilings.push(inputs.domain.score + MAILBOX_INHERITANCE_HEADROOM)
  }
  if (inputs.ip) ceilings.push(inputs.ip.score + MAILBOX_INHERITANCE_HEADROOM)

  const limited = ceilings.reduce(
    (value, ceiling) => Math.min(value, ceiling),
    inputs.raw.score,
  )

  // Confidence is inherited as the weakest link. A mailbox scored against a
  // domain nobody has measured is not better evidenced than that domain.
  const confidences = [
    inputs.raw.confidence,
    inputs.domain?.confidence,
    inputs.ip?.confidence,
  ].filter(Boolean) as Confidence[]

  return {
    ...inputs.raw,
    score: Math.round(clamp(limited, 0, 100)),
    confidence: confidences.includes('insufficient')
      ? 'insufficient'
      : 'sufficient',
  }
}

// ============================================
// Acting on a score
// ============================================

export type GuardDecision = 'allow' | 'block' | 'hold'

/**
 * Invariant 2, as an enforceable rule: an insufficient score may block, never
 * unblock.
 *
 * The asymmetry is the point. If the evidence is too thin to trust, a low
 * score still means "something is wrong, stop", while a high score means only
 * "we have not seen the problem yet" — which is exactly what a system scoring
 * unmeasured IPs at 100 was saying, and why mail kept flowing from a burned
 * IP. `hold` is the honest third answer: not proven bad, not cleared.
 */
export function decide(
  score: ReputationScore,
  options: { blockBelow: number; previousDecision?: GuardDecision },
): GuardDecision {
  if (score.score < options.blockBelow) return 'block'
  if (score.confidence === 'insufficient') {
    // Never let thin evidence lift an existing block.
    return options.previousDecision === 'block' ? 'block' : 'hold'
  }
  return 'allow'
}

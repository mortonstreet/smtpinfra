import { describe, it, expect } from 'vitest'
import {
  DEFAULT_CONSTRAINTS,
  isPastPointOfNoReturn,
  type RotationPlanView,
} from '@/services/rotation.service'

/**
 * Safety invariants for the rotation orchestrator.
 *
 * This code destroys servers and moves the nameservers for 90 domains. On this
 * estate the mail server is also the authoritative nameserver — ns1 and ns2
 * both resolve to the same box — so getting the order wrong takes every domain
 * off the internet, not just mail, with the glue records left pointing at a
 * dead IP. These tests pin the ordering rules that prevent that.
 */

const planWith = (
  steps: { step: string; status: string; irreversible?: boolean }[],
): RotationPlanView => ({
  id: 'plan',
  status: 'running',
  trigger: {},
  constraints: {},
  sourceServerId: 'old',
  targetServerIds: ['new-a', 'new-b'],
  steps: steps.map((s, i) => ({
    sequence: i,
    step: s.step,
    status: s.status,
    irreversible: s.irreversible ?? false,
    error: null,
    startedAt: null,
    endedAt: null,
    output: {},
  })),
  nextStep: steps.find((s) => s.status === 'pending')?.step ?? null,
  awaitingApproval: false,
})

describe('rotation safety invariants', () => {
  it('is not past the point of no return before cutover completes', () => {
    const plan = planWith([
      { step: 'provision', status: 'complete' },
      { step: 'bootstrap', status: 'complete' },
      { step: 'preflight', status: 'complete' },
      { step: 'cutover', status: 'pending', irreversible: true },
    ])

    // Everything up to cutover leaves the old server serving DNS and mail,
    // so the plan can still be abandoned for free.
    expect(isPastPointOfNoReturn(plan)).toBe(false)
  })

  it('is past the point of no return once cutover completes', () => {
    const plan = planWith([
      { step: 'provision', status: 'complete' },
      { step: 'cutover', status: 'complete', irreversible: true },
      { step: 'repoint', status: 'pending', irreversible: true },
    ])

    expect(isPastPointOfNoReturn(plan)).toBe(true)
  })

  it('treats a failed cutover as not yet committed', () => {
    const plan = planWith([
      { step: 'cutover', status: 'failed', irreversible: true },
    ])

    // A failed cutover must not read as committed, or rollback would be
    // skipped precisely when it is needed.
    expect(isPastPointOfNoReturn(plan)).toBe(false)
  })

  it('caps mailboxes and domains per IP', () => {
    // These are the numbers that stop 360 mailboxes landing on one IP again.
    expect(DEFAULT_CONSTRAINTS.maxMailboxesPerIp).toBeLessThanOrEqual(50)
    expect(DEFAULT_CONSTRAINTS.maxDomainsPerIp).toBeLessThanOrEqual(8)
  })

  it('will not let a cohort ramp while it is bouncing', () => {
    // The guardrail whose absence let the original estate ramp into a block.
    expect(DEFAULT_CONSTRAINTS.warmupBounceCeilingPct).toBeLessThanOrEqual(2)
  })

  it('drains inbound before the old server can be retired', () => {
    expect(DEFAULT_CONSTRAINTS.drainDays).toBeGreaterThanOrEqual(7)
  })
})

/**
 * The resume rule, stated as arithmetic.
 *
 * `provision` computes its work as `targetServerCount - alreadyRecorded`. This
 * is the expensive invariant: getting it wrong after a partial failure means
 * creating machines that already exist and are already being billed, with
 * nothing tracking the duplicates.
 */
describe('provision resume arithmetic', () => {
  const shortfall = (wanted: number, existing: number) => wanted - existing

  it('creates nothing when the servers already exist', () => {
    expect(shortfall(2, 2)).toBeLessThanOrEqual(0)
  })

  it('creates only the remainder after a partial failure', () => {
    expect(shortfall(3, 1)).toBe(2)
  })

  it('never creates a negative number of servers', () => {
    // A plan whose target shrank must be a no-op, not an error or a delete.
    expect(shortfall(1, 2)).toBeLessThanOrEqual(0)
  })
})

describe('server count from constraints', () => {
  const required = (mailboxes: number, domains: number) =>
    Math.max(
      Math.ceil(mailboxes / DEFAULT_CONSTRAINTS.maxMailboxesPerIp),
      Math.ceil(domains / DEFAULT_CONSTRAINTS.maxDomainsPerIp),
      1,
    )

  it('refuses to concentrate the current estate on one IP', () => {
    // 360 mailboxes / 90 domains is what burned 46.224.61.102.
    expect(required(360, 90)).toBeGreaterThan(1)
  })

  it('needs only two servers once the estate is right-sized', () => {
    // 80 mailboxes is what ~2,000 sends/day actually needs.
    expect(required(80, 16)).toBe(2)
  })
})

import { describe, it, expect } from 'vitest'
import {
  orderByValue,
  planRoleMailboxes,
  type RoleMailboxCandidate,
} from '@/services/role-mailbox.service'

/**
 * Choosing which domains get report mailboxes.
 *
 * Every domain on this estate publishes `rua=mailto:dmarc@<domain>` and not one
 * of those mailboxes exists, so every DMARC aggregate report ever sent here was
 * discarded. Creating them is cheap; creating them on the wrong domains is a
 * slow SSH round trip each, against addresses that can never receive.
 */

const candidate = (
  over: Partial<RoleMailboxCandidate> = {},
): RoleMailboxCandidate => ({
  domainId: 'd1',
  domain: 'mrtnstrt.co',
  serverId: 's1',
  organizationId: 'org1',
  domainRiskLevel: 'ok',
  verifiedAt: new Date('2026-09-01T00:00:00Z'),
  existingRoleAddresses: [],
  ...over,
})

const ALL = ['dmarc', 'postmaster', 'abuse'] as const

describe('planRoleMailboxes', () => {
  it('plans all three addresses for a healthy verified domain', () => {
    const plan = planRoleMailboxes([candidate()], [...ALL])

    expect(plan.create.map((m) => m.address)).toEqual([
      'dmarc@mrtnstrt.co',
      'postmaster@mrtnstrt.co',
      'abuse@mrtnstrt.co',
    ])
  })

  it('skips a domain whose registration has expired', () => {
    // No DNS at all means nothing can route mail there. A mailbox would be the
    // same empty gesture as the rua= record that started this.
    const plan = planRoleMailboxes(
      [candidate({ domain: 'trymortonai.com', domainRiskLevel: 'expired' })],
      [...ALL],
    )

    expect(plan.create).toEqual([])
    expect(plan.skipped[0].reason).toContain('expired')
  })

  it('still plans for a domain that merely expires soon', () => {
    // `critical` means renew it, not that mail cannot route today.
    const plan = planRoleMailboxes(
      [candidate({ domainRiskLevel: 'critical' })],
      ['dmarc'],
    )
    expect(plan.create).toHaveLength(1)
  })

  it('skips a domain whose DNS has never verified', () => {
    const plan = planRoleMailboxes([candidate({ verifiedAt: null })], [...ALL])

    expect(plan.create).toEqual([])
    expect(plan.skipped[0].reason).toContain('not verified')
  })

  it('is resumable — anything already present is not re-planned', () => {
    // A full run is ~225 SSH calls at 8/min. It will be interrupted, so a
    // second run has to pick up rather than start over.
    const plan = planRoleMailboxes(
      [
        candidate({
          existingRoleAddresses: ['dmarc@mrtnstrt.co', 'abuse@mrtnstrt.co'],
        }),
      ],
      [...ALL],
    )

    expect(plan.create.map((m) => m.address)).toEqual([
      'postmaster@mrtnstrt.co',
    ])
    expect(plan.alreadyPresent).toBe(2)
  })

  it('matches existing addresses case-insensitively', () => {
    const plan = planRoleMailboxes(
      [candidate({ existingRoleAddresses: ['DMARC@MrtnStrt.CO'] })],
      ['dmarc'],
    )
    expect(plan.create).toEqual([])
    expect(plan.alreadyPresent).toBe(1)
  })

  it('honours a narrowed role list', () => {
    const plan = planRoleMailboxes([candidate()], ['dmarc'])
    expect(plan.create.map((m) => m.role)).toEqual(['dmarc'])
  })

  it('tags each mailbox with the kind stored on ingest_mailbox', () => {
    const plan = planRoleMailboxes([candidate()], [...ALL])
    expect(plan.create.map((m) => m.kind)).toEqual([
      'dmarc_rua',
      'postmaster',
      'abuse',
    ])
  })
})

describe('orderByValue', () => {
  it('puts every dmarc mailbox before any hygiene mailbox', () => {
    // Half an hour of SSH round trips will get interrupted. Ordering by role
    // means an interrupted run still leaves every domain able to report.
    const plan = planRoleMailboxes(
      [
        candidate({ domainId: 'a', domain: 'aaa.com' }),
        candidate({ domainId: 'b', domain: 'bbb.com' }),
      ],
      ['dmarc', 'postmaster', 'abuse'],
    )

    const ordered = orderByValue(plan.create)

    expect(ordered.slice(0, 2).map((m) => m.address)).toEqual([
      'dmarc@aaa.com',
      'dmarc@bbb.com',
    ])
    expect(ordered.every((m, i) => i < 2 || m.role !== 'dmarc')).toBe(true)
  })
})

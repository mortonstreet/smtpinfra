import { describe, it, expect } from 'vitest'
import {
  DEFAULT_THRESHOLDS,
  MailboxActivityError,
  buildActivityReport,
  classifyActivity,
  reconcileMailboxActivity,
  type MailboxActivityDeps,
  type MailboxActivityRow,
} from '@/services/mailbox-activity.service'

/**
 * Reconciling stored mailbox status against observed sending.
 *
 * 360 mailboxes read `active` because that is what provisioning wrote and
 * nothing ever revisited it. 115 of them stopped sending between 2026-08-13 and
 * 2026-09-09, in five distinct clusters, during the window bounce rate went
 * from 8% to 22%.
 *
 * That matters beyond tidiness: `status = 'active'` is the filter that picks a
 * sender (`campaign.repository.ts:1019`) and the denominator under every
 * per-mailbox bounce rate. An inflated denominator makes a bad rate look
 * mediocre, which is how this survived four weeks.
 */

const NOW = new Date('2026-09-21T04:00:00Z')
const d = (iso: string) => new Date(iso)

function row(over: Partial<MailboxActivityRow> = {}): MailboxActivityRow {
  return {
    id: 'i1',
    email: 'cam@revcenterhq.com',
    domain: 'revcenterhq.com',
    serverIp: '46.224.61.102',
    status: 'active',
    lastOutboundAt: d('2026-09-21T02:00:00Z'),
    createdAt: d('2026-06-01T00:00:00Z'),
    domainRiskLevel: 'ok',
    ...over,
  }
}

describe('classifyActivity', () => {
  it('calls a mailbox that sent today active', () => {
    expect(classifyActivity(row(), NOW)).toBe('active')
  })

  it('walks through quiet, stale and dormant as idleness grows', () => {
    const at = (iso: string) =>
      classifyActivity(row({ lastOutboundAt: d(iso) }), NOW)

    expect(at('2026-09-20T00:00:00Z')).toBe('active') // 1 day
    expect(at('2026-09-16T00:00:00Z')).toBe('quiet') // 5 days
    expect(at('2026-09-09T00:00:00Z')).toBe('stale') // 12 days
    expect(at('2026-08-13T00:00:00Z')).toBe('dormant') // 39 days
  })

  it('does not punish a freshly provisioned mailbox for not having sent yet', () => {
    // Without the grace window every new mailbox would be paused on creation,
    // which would make provisioning self-defeating.
    const fresh = row({
      lastOutboundAt: null,
      createdAt: d('2026-09-20T00:00:00Z'),
    })
    expect(classifyActivity(fresh, NOW)).toBe('active')
  })

  it('flags an old mailbox that has never sent', () => {
    const neverSent = row({
      lastOutboundAt: null,
      createdAt: d('2026-06-01T00:00:00Z'),
    })
    expect(classifyActivity(neverSent, NOW)).toBe('never_sent')
  })

  it('puts the boundaries on the generous side', () => {
    const atDays = (days: number) =>
      classifyActivity(
        row({
          lastOutboundAt: new Date(NOW.getTime() - days * 86_400_000),
        }),
        NOW,
      )

    expect(atDays(DEFAULT_THRESHOLDS.activeDays)).toBe('active')
    expect(atDays(DEFAULT_THRESHOLDS.activeDays + 1)).toBe('quiet')
    expect(atDays(DEFAULT_THRESHOLDS.staleDays)).toBe('quiet')
    expect(atDays(DEFAULT_THRESHOLDS.staleDays + 1)).toBe('stale')
    expect(atDays(DEFAULT_THRESHOLDS.dormantDays + 1)).toBe('dormant')
  })
})

describe('buildActivityReport', () => {
  it('reports only mailboxes whose stored status disagrees with behaviour', () => {
    const rows = [
      row({ id: 'a', email: 'a@x.com' }),
      // Already paused — known, not drift.
      row({
        id: 'b',
        email: 'b@x.com',
        status: 'paused',
        lastOutboundAt: d('2026-08-13T00:00:00Z'),
      }),
      // Says active, has not sent in weeks. This is the drift.
      row({
        id: 'c',
        email: 'c@x.com',
        lastOutboundAt: d('2026-08-13T00:00:00Z'),
      }),
    ]

    const report = buildActivityReport(rows, NOW)

    expect(report.total).toBe(3)
    expect(report.drifted.map((x) => x.id)).toEqual(['c'])
    expect(report.drifted[0].reason).toBe('stopped_sending')
  })

  it('surfaces stop dates as clusters', () => {
    // The real shape: five clusters, not a trickle. That is what says they were
    // shed together by something external rather than failing individually.
    const rows = [
      ...Array.from({ length: 12 }, (_, i) =>
        row({ id: `x${i}`, lastOutboundAt: d('2026-08-13T10:00:00Z') }),
      ),
      ...Array.from({ length: 23 }, (_, i) =>
        row({ id: `y${i}`, lastOutboundAt: d('2026-08-14T10:00:00Z') }),
      ),
      ...Array.from({ length: 35 }, (_, i) =>
        row({ id: `z${i}`, lastOutboundAt: d('2026-08-31T10:00:00Z') }),
      ),
    ]

    const report = buildActivityReport(rows, NOW)

    expect(report.stoppedOn).toEqual([
      { date: '2026-08-31', count: 35 },
      { date: '2026-08-14', count: 23 },
      { date: '2026-08-13', count: 12 },
    ])
  })
})

// ============================================
// Reconciliation
// ============================================

function makeDeps(rows: MailboxActivityRow[]) {
  const statusWrites: Array<{ ids: string[]; status: string }> = []
  const deps: MailboxActivityDeps = {
    store: {
      listWithActivity: async () => rows,
      setStatus: async (ids, status) => {
        statusWrites.push({ ids, status })
        return ids.length
      },
    },
    clock: { now: () => NOW },
    log: { info: () => {}, warn: () => {} },
  }
  return { deps, statusWrites }
}

const estate = (activeCount: number, stoppedCount: number) => [
  ...Array.from({ length: activeCount }, (_, i) =>
    row({ id: `ok${i}`, lastOutboundAt: d('2026-09-21T02:00:00Z') }),
  ),
  ...Array.from({ length: stoppedCount }, (_, i) =>
    row({ id: `dead${i}`, lastOutboundAt: d('2026-08-13T10:00:00Z') }),
  ),
]

describe('reconcileMailboxActivity', () => {
  it('reports without writing by default', async () => {
    const { deps, statusWrites } = makeDeps(estate(245, 115))

    const result = await reconcileMailboxActivity(deps, 'org_1')

    expect(result.dryRun).toBe(true)
    expect(result.paused).toBe(0)
    expect(result.report.drifted).toHaveLength(115)
    expect(statusWrites).toEqual([])
  })

  it('pauses the drifted mailboxes when applied', async () => {
    // The real estate: 245 sending, 115 stopped.
    const { deps, statusWrites } = makeDeps(estate(245, 115))

    const result = await reconcileMailboxActivity(deps, 'org_1', {
      dryRun: false,
    })

    expect(result.paused).toBe(115)
    expect(statusWrites).toHaveLength(1)
    expect(statusWrites[0].status).toBe('paused')
    expect(statusWrites[0].ids).toHaveLength(115)
  })

  it('refuses to pause most of the estate at once', async () => {
    // A stalled IMAP mirror looks exactly like an estate that stopped sending.
    // Acting on that reading would silence everything, with no external symptom
    // to diagnose from — the platform would have done it to itself.
    const { deps, statusWrites } = makeDeps(estate(10, 350))

    await expect(
      reconcileMailboxActivity(deps, 'org_1', { dryRun: false }),
    ).rejects.toThrow(MailboxActivityError)

    expect(statusWrites).toEqual([])
  })

  it('names the fraction in the refusal so it can be diagnosed', async () => {
    const { deps } = makeDeps(estate(10, 350))

    await expect(
      reconcileMailboxActivity(deps, 'org_1', { dryRun: false }),
    ).rejects.toThrow(/97%/)
  })

  it('does nothing when every status already matches', async () => {
    const { deps, statusWrites } = makeDeps(estate(245, 0))

    const result = await reconcileMailboxActivity(deps, 'org_1', {
      dryRun: false,
    })

    expect(result.paused).toBe(0)
    expect(statusWrites).toEqual([])
  })

  it('is idempotent — a second run finds nothing to do', async () => {
    const rows = estate(245, 115)
    const { deps } = makeDeps(rows)

    await reconcileMailboxActivity(deps, 'org_1', { dryRun: false })
    // Simulate the write having landed.
    for (const r of rows) {
      if (r.id.startsWith('dead')) r.status = 'paused'
    }
    const second = await reconcileMailboxActivity(deps, 'org_1', {
      dryRun: false,
    })

    expect(second.paused).toBe(0)
    expect(second.report.drifted).toEqual([])
  })
})

describe('undeliverable domains', () => {
  it('flags a mailbox still sending from an expired domain', async () => {
    // The dangerous case. It is sending today, so every activity check calls it
    // healthy — but its domain is on registrar hold with no MX, SPF, DKIM or
    // DMARC, so each message fails authentication outright and is scored
    // against the IP that all the healthy domains share.
    const rows = [
      row({
        id: 'live',
        email: 'fox@trymortonai.com',
        domain: 'trymortonai.com',
        domainRiskLevel: 'expired',
        lastOutboundAt: d('2026-09-21T02:00:00Z'),
      }),
    ]

    const report = buildActivityReport(rows, NOW)

    // Genuinely active, and still drifted.
    expect(report.byState.active).toBe(1)
    expect(report.drifted).toHaveLength(1)
    expect(report.drifted[0].reason).toBe('undeliverable_domain')
  })

  it('prefers the domain reason when a mailbox is both stopped and expired', async () => {
    // Both are true; the domain is the actionable one, because renewing it
    // fixes the mailbox and pausing the mailbox does not fix the domain.
    const rows = [
      row({
        id: 'both',
        domainRiskLevel: 'expired',
        lastOutboundAt: d('2026-08-13T10:00:00Z'),
      }),
    ]

    const report = buildActivityReport(rows, NOW)
    expect(report.drifted[0].reason).toBe('undeliverable_domain')
  })

  it('leaves mailboxes on merely soon-expiring domains alone', async () => {
    // `critical` means renew it, not stop sending from it. Pausing on a
    // warning would take working capacity offline for a problem that has not
    // happened yet.
    const rows = [
      row({ id: 'soon', domainRiskLevel: 'critical' }),
      row({ id: 'warn', domainRiskLevel: 'warning' }),
    ]

    expect(buildActivityReport(rows, NOW).drifted).toEqual([])
  })

  it('does not flag a domain that is simply absent from the registrar', async () => {
    // goopbob.pro is the test inbox and is not in the Porkbun account. Unknown
    // is not the same as expired.
    const rows = [row({ id: 'unknown', domainRiskLevel: null })]
    expect(buildActivityReport(rows, NOW).drifted).toEqual([])
  })
})

/**
 * Which mailboxes are actually sending, and which only look like they are.
 *
 * `inbox.status` is written once at provisioning and never revisited, so 360
 * mailboxes have read `active` since the day they were created. 115 of them
 * stopped sending between 2026-08-13 and 2026-09-09 — the exact window the
 * bounce rate climbed from 8% to 22% — and nothing noticed, because nothing
 * compares the stored status against observed behaviour.
 *
 * The cost is not cosmetic. `inbox.status = 'active'` is the filter
 * `campaign.repository.ts:1019` uses to pick a sender, and the denominator
 * behind every per-mailbox rate in `bounce-attribution.service.ts` and
 * `sending-guard.service.ts`. An inflated denominator makes a bad bounce rate
 * look like a mediocre one, which is precisely the reading that let this run
 * for four weeks.
 *
 * Activity is derived from the outbound mirror in `inbound_email` rather than
 * from the warmup provider. That is deliberate: `warmupConfig.smartleadAccountId`
 * is null on all 360 rows, so the platform has no record of which mailboxes the
 * provider knows about, and both stored provider API keys currently return 401.
 * What a mailbox has actually sent is the one signal that does not depend on a
 * third party being reachable or correctly configured.
 */

// ============================================
// Ports
// ============================================

export interface MailboxActivityRow {
  id: string
  email: string
  domain: string
  serverIp: string | null
  status: string
  /** Most recent outbound message, or null if it has never sent. */
  lastOutboundAt: Date | null
  createdAt: Date
  /**
   * Registrar risk for the mailbox's domain, when known: expired | critical |
   * warning | ok | unknown. `null` means the domain is not in the registrar
   * account at all.
   */
  domainRiskLevel: string | null
}

export interface MailboxActivityStore {
  listWithActivity(organizationId: string): Promise<MailboxActivityRow[]>
  setStatus(ids: string[], status: string): Promise<number>
}

export interface MailboxActivityDeps {
  store: MailboxActivityStore
  clock: { now(): Date }
  log: {
    info(obj: unknown, msg?: string): void
    warn(obj: unknown, msg?: string): void
  }
}

// ============================================
// Classification
// ============================================

export type ActivityState =
  | 'active'
  | 'quiet'
  | 'stale'
  | 'dormant'
  | 'never_sent'

/** Why a mailbox should stop being treated as an active sender. */
export type DriftReason = 'stopped_sending' | 'undeliverable_domain'

export interface ActivityThresholds {
  /** Sent within this many days: unambiguously working. */
  activeDays: number
  /** Beyond this, something is wrong rather than merely slow. */
  staleDays: number
  /** Beyond this, treat as stopped. */
  dormantDays: number
  /**
   * A mailbox younger than this that has never sent is still being warmed or
   * registered, not broken. Without this, every freshly provisioned mailbox
   * would be paused the moment it was created.
   */
  graceDays: number
}

export const DEFAULT_THRESHOLDS: ActivityThresholds = {
  activeDays: 2,
  staleDays: 7,
  dormantDays: 30,
  graceDays: 3,
}

const MS_PER_DAY = 86_400_000

const daysBetween = (from: Date, to: Date) =>
  Math.floor((to.getTime() - from.getTime()) / MS_PER_DAY)

export function classifyActivity(
  row: Pick<MailboxActivityRow, 'lastOutboundAt' | 'createdAt'>,
  now: Date,
  thresholds: ActivityThresholds = DEFAULT_THRESHOLDS,
): ActivityState {
  if (!row.lastOutboundAt) {
    // Never sent. Young enough and it has simply not started yet.
    return daysBetween(row.createdAt, now) <= thresholds.graceDays
      ? 'active'
      : 'never_sent'
  }

  const idle = daysBetween(row.lastOutboundAt, now)
  if (idle <= thresholds.activeDays) return 'active'
  if (idle <= thresholds.staleDays) return 'quiet'
  if (idle <= thresholds.dormantDays) return 'stale'
  return 'dormant'
}

/** States that mean the mailbox is not contributing and should not be counted. */
export const STOPPED_STATES: ActivityState[] = [
  'stale',
  'dormant',
  'never_sent',
]

export function isStopped(state: ActivityState): boolean {
  return STOPPED_STATES.includes(state)
}

/**
 * A mailbox whose domain has lapsed cannot deliver, and should not keep trying.
 *
 * This is the more urgent half of the reconciliation. A mailbox that stopped
 * sending is inert; a mailbox still sending from an expired domain is actively
 * harmful. The domain is on registrar hold, so it has no MX, no SPF, no DKIM
 * and no DMARC — every message it emits fails authentication outright and is
 * scored as such by the receiver, against the sending IP that all the healthy
 * domains share.
 *
 * Measured on this estate, 40 mailboxes were still sending from expired domains
 * while the reconciler counted them as perfectly active, because they were.
 */
export function isUndeliverableDomain(riskLevel: string | null): boolean {
  return riskLevel === 'expired'
}

// ============================================
// Reconciliation
// ============================================

export interface ActivityReport {
  total: number
  byState: Record<ActivityState, number>
  /** Rows whose stored status disagrees with observed reality. */
  drifted: Array<{
    id: string
    email: string
    domain: string
    state: ActivityState
    reason: DriftReason
    lastOutboundAt: Date | null
    idleDays: number | null
  }>
  /** Stop dates, so a cluster is visible as a cluster. */
  stoppedOn: Array<{ date: string; count: number }>
}

export function buildActivityReport(
  rows: MailboxActivityRow[],
  now: Date,
  thresholds: ActivityThresholds = DEFAULT_THRESHOLDS,
): ActivityReport {
  const byState: Record<ActivityState, number> = {
    active: 0,
    quiet: 0,
    stale: 0,
    dormant: 0,
    never_sent: 0,
  }

  const drifted: ActivityReport['drifted'] = []
  const stopCounts = new Map<string, number>()

  for (const row of rows) {
    const state = classifyActivity(row, now, thresholds)
    byState[state] += 1

    if (row.status !== 'active') continue

    // Domain first: a lapsed domain outranks activity, because a mailbox that
    // is still sending from one is the case that needs stopping soonest.
    const reason: DriftReason | null = isUndeliverableDomain(
      row.domainRiskLevel,
    )
      ? 'undeliverable_domain'
      : isStopped(state)
        ? 'stopped_sending'
        : null

    if (!reason) continue

    drifted.push({
      id: row.id,
      email: row.email,
      domain: row.domain,
      state,
      reason,
      lastOutboundAt: row.lastOutboundAt,
      idleDays: row.lastOutboundAt
        ? daysBetween(row.lastOutboundAt, now)
        : null,
    })

    if (reason === 'stopped_sending' && row.lastOutboundAt) {
      const day = row.lastOutboundAt.toISOString().slice(0, 10)
      stopCounts.set(day, (stopCounts.get(day) ?? 0) + 1)
    }
  }

  return {
    total: rows.length,
    byState,
    drifted: drifted.sort(
      (a, b) =>
        (b.lastOutboundAt?.getTime() ?? 0) - (a.lastOutboundAt?.getTime() ?? 0),
    ),
    stoppedOn: [...stopCounts]
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => b.date.localeCompare(a.date)),
  }
}

export class MailboxActivityError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message)
    this.name = 'MailboxActivityError'
  }
}

export interface PauseOptions {
  thresholds?: ActivityThresholds
  /**
   * Refuse to pause more than this share of the estate in one run.
   *
   * A misconfigured threshold, a stalled IMAP mirror, or a clock problem would
   * all present the same way: every mailbox looking idle at once. Pausing the
   * whole estate on that reading would stop all sending, and the platform would
   * have done it to itself with no external symptom to diagnose from. Anything
   * above this fraction is treated as a bug in the measurement rather than a
   * fact about the mailboxes.
   */
  maxFraction?: number
  dryRun?: boolean
}

export interface PauseResult {
  report: ActivityReport
  paused: number
  dryRun: boolean
}

export async function reconcileMailboxActivity(
  deps: MailboxActivityDeps,
  organizationId: string,
  options: PauseOptions = {},
): Promise<PauseResult> {
  const now = deps.clock.now()
  const thresholds = options.thresholds ?? DEFAULT_THRESHOLDS
  const maxFraction = options.maxFraction ?? 0.5

  const rows = await deps.store.listWithActivity(organizationId)
  const report = buildActivityReport(rows, now, thresholds)

  if (!report.drifted.length) {
    return { report, paused: 0, dryRun: options.dryRun !== false }
  }

  const fraction = report.drifted.length / Math.max(rows.length, 1)
  if (fraction > maxFraction) {
    throw new MailboxActivityError(
      `Refusing to pause ${report.drifted.length} of ${rows.length} mailboxes ` +
        `(${Math.round(fraction * 100)}%). Above ${Math.round(maxFraction * 100)}% this ` +
        'reads as a measurement fault — a stalled IMAP mirror looks identical to ' +
        'an estate that stopped sending. Investigate before pausing.',
      'PAUSE_FRACTION_EXCEEDED',
    )
  }

  if (options.dryRun !== false) {
    return { report, paused: 0, dryRun: true }
  }

  const paused = await deps.store.setStatus(
    report.drifted.map((d) => d.id),
    'paused',
  )

  deps.log.info(
    {
      organizationId,
      paused,
      byState: report.byState,
      stoppedOn: report.stoppedOn.slice(0, 10),
    },
    'mailbox-activity: paused mailboxes that stopped sending',
  )

  return { report, paused, dryRun: false }
}

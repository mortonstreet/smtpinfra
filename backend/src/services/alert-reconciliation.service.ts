/**
 * Close alerts whose condition has cleared — pure logic.
 *
 * `reputation_alert` had `acknowledgedAt` and nothing else until this work. A
 * human could say "I saw this"; neither a person nor a job could say "this is
 * no longer true". So nothing ever did, and the panel accumulated 292 open
 * rows — 202 `auth_failure` and 20 `blacklist_added` dating from April to
 * August, for conditions long since fixed.
 *
 * Adding `resolvedAt` made closing *possible*. This makes it *happen*, which
 * is the part that matters: an alert list that only grows is an alert list
 * nobody reads, and that is indistinguishable from having no alerting. Simply
 * deleting the 292 rows would have put the next 292 there by Christmas.
 *
 * The rule throughout is the one this codebase keeps needing: an alert is
 * closed only on positive evidence that the condition is gone. Absence of
 * evidence closes nothing. A blocklist that did not answer, a domain we could
 * not re-check, a host that was unreachable — none of those are grounds to
 * declare the problem over, and treating them as such is how a burned IP gets
 * reported as clean.
 */

export interface OpenAlert {
  id: string
  type: string
  resourceType: string
  resourceId: string
  createdAt: Date
}

/**
 * What is currently true, as observed. A resource absent from a set means
 * "not observed to be failing"; a resource absent from `observed` means
 * "not checked at all", which is different.
 */
export interface ConditionFacts {
  /** Resources still exhibiting the condition, per alert type. */
  stillFailing: ReadonlyMap<string, ReadonlySet<string>>
  /** Resources actually re-checked, per alert type. */
  observed: ReadonlyMap<string, ReadonlySet<string>>
}

export type CloseReason =
  | 'condition_cleared'
  | 'resource_gone'
  | 'stale_beyond_horizon'

export interface Closure {
  alertId: string
  type: string
  resourceId: string
  reason: CloseReason
  detail: string
}

export interface ReconcileResult {
  close: Closure[]
  keep: OpenAlert[]
  /** Open alerts whose condition could not be re-checked at all. */
  unverifiable: OpenAlert[]
}

/**
 * How old an alert must be, with its resource never re-observed, before it is
 * closed as stale rather than left open forever.
 *
 * This is the escape hatch for alerts whose check no longer exists — the 202
 * `auth_failure` rows point at domain ids from a checker that has since been
 * replaced, so no amount of re-checking will ever produce evidence about them
 * either way. Ninety days is well past any window in which the original
 * condition could still be actionable.
 *
 * It is deliberately the *only* path that closes an alert without positive
 * evidence, and it is recorded with its own reason so the distinction survives
 * into the audit trail.
 */
export const STALE_HORIZON_DAYS = 90

export function reconcileAlerts(
  open: OpenAlert[],
  facts: ConditionFacts,
  options: {
    now: Date
    knownResources?: ReadonlySet<string>
    /**
     * The resource types `knownResources` actually enumerates.
     *
     * Without this the "resource is gone" rule fires on every alert whose id
     * shape we simply do not index. Caught against production: the three
     * `blacklist_listed_critical` alerts key on a composite
     * `domain::tier1` with resourceType `blacklist_listing`, which no
     * enumeration covers — so all three were about to be closed as gone while
     * the Spamhaus DBL listings behind them were genuinely open. Closing a
     * live critical alert because we do not recognise its id format is the
     * worst thing this file could do.
     */
    knownResourceTypes?: ReadonlySet<string>
  },
): ReconcileResult {
  const close: Closure[] = []
  const keep: OpenAlert[] = []
  const unverifiable: OpenAlert[] = []

  for (const alert of open) {
    const failing = facts.stillFailing.get(alert.type)
    const observed = facts.observed.get(alert.type)

    // The resource no longer exists — a retired server, a deleted domain. The
    // condition cannot be true of something that is gone.
    const typeIsEnumerated =
      !options.knownResourceTypes ||
      options.knownResourceTypes.has(alert.resourceType)

    if (
      options.knownResources &&
      typeIsEnumerated &&
      !options.knownResources.has(alert.resourceId) &&
      observed
    ) {
      close.push({
        alertId: alert.id,
        type: alert.type,
        resourceId: alert.resourceId,
        reason: 'resource_gone',
        detail: 'the resource this alert refers to no longer exists',
      })
      continue
    }

    if (observed?.has(alert.resourceId)) {
      if (failing?.has(alert.resourceId)) {
        keep.push(alert)
      } else {
        // Re-checked, and the condition is gone. This is the only close that
        // rests on positive evidence, and it is the one we want to be common.
        close.push({
          alertId: alert.id,
          type: alert.type,
          resourceId: alert.resourceId,
          reason: 'condition_cleared',
          detail: 're-checked and the condition no longer holds',
        })
      }
      continue
    }

    // Not re-checked. Absence of evidence is not evidence of resolution, so
    // this stays open — unless it is so old that no evidence is ever coming.
    const ageDays =
      (options.now.getTime() - alert.createdAt.getTime()) / 86_400_000
    if (ageDays > STALE_HORIZON_DAYS) {
      close.push({
        alertId: alert.id,
        type: alert.type,
        resourceId: alert.resourceId,
        reason: 'stale_beyond_horizon',
        detail: `raised ${Math.round(ageDays)} days ago and never re-observed; the check that raised it no longer runs`,
      })
      continue
    }

    unverifiable.push(alert)
  }

  return { close, keep, unverifiable }
}

/**
 * Group closures for reporting, so an operator sees "191 auth_failure closed"
 * rather than 191 lines.
 */
export function summarizeClosures(
  closures: Closure[],
): Array<{ type: string; reason: CloseReason; count: number }> {
  const counts = new Map<
    string,
    { type: string; reason: CloseReason; count: number }
  >()
  for (const closure of closures) {
    const key = `${closure.type}::${closure.reason}`
    const existing = counts.get(key)
    if (existing) existing.count += 1
    else
      counts.set(key, { type: closure.type, reason: closure.reason, count: 1 })
  }
  return [...counts.values()].sort((a, b) => b.count - a.count)
}

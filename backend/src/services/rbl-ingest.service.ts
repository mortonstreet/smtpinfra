/**
 * Turn the Python monitor's 47 zone results into listings, alerts and status.
 *
 * `rbl-monitor` has been checking 47 blocklists and its results have driven
 * nothing — not the IP score, not an alert, not the sending guard. Only the
 * five-zone Node checker wrote `ip_address.status`. This is the missing join.
 *
 * Three decisions live here, and each one is a trap avoided:
 *
 *  - **An errored lookup is not a clean one.** `blacklist_status` records
 *    `listed`, `clean` and `error` separately; collapsing `error` into `clean`
 *    is how an unreachable Spamhaus mirror reports a burned IP as healthy.
 *    Errors neither open nor close a listing.
 *  - **Tier decides what a listing is allowed to do.** UCEPROTECT L3 lists an
 *    entire autonomous system for a neighbour's behaviour. Letting it set
 *    `ip_address.status = 'blacklisted'` would stop the estate sending because
 *    of somebody else's traffic.
 *  - **One alert per target per tier, not one per zone.** A Spamhaus listing
 *    usually trips ZEN, SBL and XBL together. Three alerts for one event is how
 *    an alert channel becomes noise.
 */

import {
  RBL_ZONES_BY_NAME,
  UNKNOWN_ZONE_TIER,
  resolveDelistUrl,
  type RblSeverityTier,
} from '@shared/types/src'

// ============================================
// Inputs
// ============================================

/** A row as the monitor stores it, joined to its target's organization. */
export interface MonitorStatusRow {
  organizationId: string
  target: string
  targetType: 'ip' | 'domain'
  /** Display name, matching `rbl-monitor/checker.py`. */
  zone: string
  /** listed | clean | error | ratelimit | access_blocked | invalid_response */
  status: string
  listed: boolean
  response: string | null
  lastChecked: Date | null
}

/** A listing currently open in our own table. */
export interface OpenListing {
  id: string
  organizationId: string
  target: string
  zone: string
  severityTier: RblSeverityTier
  listedAt: Date
}

export interface NewListing {
  organizationId: string
  target: string
  targetType: 'ip' | 'domain'
  zone: string
  severityTier: RblSeverityTier
  listedAt: Date
  lastResponse: string | null
  delistUrl: string | null
}

export interface ListingAlert {
  organizationId: string
  type: string
  severity: 'critical' | 'warning' | 'info'
  resourceType: 'blacklist_listing'
  /** `<target>::tier<N>` — one alert per target per tier. */
  resourceId: string
  message: string
  details: Record<string, unknown>
}

export interface ReconcileResult {
  toOpen: NewListing[]
  /** Ids of listings whose zone now answers clean. */
  toClose: string[]
  /** Ids seen listed again this run, so `lastSeenAt` can advance. */
  toRefresh: string[]
  alerts: ListingAlert[]
  /** Targets that should read `blacklisted`, from tier 1 only. */
  blacklistedTargets: string[]
  /** Lookups that failed, per zone, for visibility. */
  errors: Array<{ target: string; zone: string; status: string }>
  /** Zones the catalog does not know. Defaulted, never dropped. */
  unknownZones: string[]
}

// ============================================
// Reconciliation
// ============================================

const tierOf = (zone: string): RblSeverityTier =>
  RBL_ZONES_BY_NAME.get(zone)?.severityTier ?? UNKNOWN_ZONE_TIER

/**
 * `127.0.0.1` from a URI blocklist means "your query was refused", not "listed".
 *
 * URIBL and SURBL return it to resolvers they do not recognise — public
 * resolvers, cloud resolvers, or anyone over their free-tier query budget. It
 * is the one response in the 127.0.0.0/8 range that is an error dressed as an
 * answer, which is why it needs a name rather than falling through the generic
 * "starts with 127." check.
 *
 * Measured against this estate: 440 of 443 stored domain "listings" carried
 * this response, across 103 domains, none of which were actually listed —
 * confirmed by querying the same zones from a resolver URIBL does accept, which
 * returned NXDOMAIN while their published test point returned a real code.
 * Wiring those through as listings would have opened 440 cases and fired a
 * hundred critical alerts on the day this shipped.
 */
const URI_BLOCKLIST_REFUSED = '127.0.0.1'

const isQueryRefused = (row: MonitorStatusRow) =>
  row.targetType === 'domain' && row.response === URI_BLOCKLIST_REFUSED

/** Only these outcomes are statements about the target. */
const isClean = (row: MonitorStatusRow) =>
  row.status === 'clean' && !isQueryRefused(row)
const isListed = (row: MonitorStatusRow) =>
  (row.status === 'listed' || row.listed === true) && !isQueryRefused(row)

export function reconcileListings(
  current: MonitorStatusRow[],
  open: OpenListing[],
  now: Date,
): ReconcileResult {
  const key = (target: string, zone: string) => `${target}::${zone}`

  const openByKey = new Map(open.map((o) => [key(o.target, o.zone), o]))

  const toOpen: NewListing[] = []
  const toRefresh: string[] = []
  const errors: ReconcileResult['errors'] = []
  const unknownZones = new Set<string>()

  // Tier 1 listings, grouped for alerting and for status.
  const listedByTarget = new Map<
    string,
    { tier: RblSeverityTier; zones: string[]; row: MonitorStatusRow }[]
  >()

  for (const row of current) {
    if (!RBL_ZONES_BY_NAME.has(row.zone)) unknownZones.add(row.zone)

    const k = key(row.target, row.zone)
    const tier = tierOf(row.zone)

    if (isListed(row)) {
      const existing = openByKey.get(k)
      if (existing) {
        toRefresh.push(existing.id)
      } else {
        toOpen.push({
          organizationId: row.organizationId,
          target: row.target,
          targetType: row.targetType,
          zone: row.zone,
          severityTier: tier,
          listedAt: row.lastChecked ?? now,
          lastResponse: row.response,
          delistUrl: resolveDelistUrl(
            RBL_ZONES_BY_NAME.get(row.zone),
            row.target,
          ),
        })
      }

      const bucket = listedByTarget.get(row.target) ?? []
      bucket.push({ tier, zones: [row.zone], row })
      listedByTarget.set(row.target, bucket)
      continue
    }

    if (isClean(row)) continue

    // Anything else — error, ratelimit, access_blocked, invalid_response, or a
    // URI blocklist refusing the query — is a statement about the lookup, not
    // the target. It must not close a listing and must not open one.
    errors.push({
      target: row.target,
      zone: row.zone,
      status: isQueryRefused(row) ? 'query_refused' : row.status,
    })
  }

  // A listing closes only when its zone actually answered clean this run.
  const answeredClean = new Set(
    current.filter(isClean).map((r) => key(r.target, r.zone)),
  )
  const toClose = open
    .filter((o) => answeredClean.has(key(o.target, o.zone)))
    .map((o) => o.id)

  // One alert per (target, tier).
  const alerts: ListingAlert[] = []
  const blacklistedTargets: string[] = []

  for (const [target, entries] of listedByTarget) {
    const byTier = new Map<RblSeverityTier, string[]>()
    for (const e of entries) {
      byTier.set(e.tier, [...(byTier.get(e.tier) ?? []), ...e.zones])
    }

    const organizationId = entries[0].row.organizationId
    const targetType = entries[0].row.targetType

    for (const [tier, zones] of byTier) {
      // Tier 3 is tracked and shown, never alerted on. UCEPROTECT L2/L3 fire on
      // a neighbour's behaviour and the new-domain lists fire on every domain
      // we register; paging on either trains people to ignore the channel.
      if (tier === 3) continue

      if (tier === 1) blacklistedTargets.push(target)

      alerts.push({
        organizationId,
        type: tier === 1 ? 'blacklist_listed_critical' : 'blacklist_listed',
        severity: tier === 1 ? 'critical' : 'warning',
        resourceType: 'blacklist_listing',
        resourceId: `${target}::tier${tier}`,
        message:
          `${targetType === 'ip' ? 'IP' : 'Domain'} ${target} is listed on ` +
          `${zones.length === 1 ? zones[0] : `${zones.length} tier-${tier} blocklists`}` +
          (zones.length > 1 ? ` (${zones.join(', ')})` : '') +
          (tier === 1
            ? ' — receivers consult these directly.'
            : ' — worth fixing, not worth stopping sending over.'),
        details: { target, targetType, tier, zones },
      })
    }
  }

  return {
    toOpen,
    toClose,
    toRefresh,
    alerts,
    blacklistedTargets: [...new Set(blacklistedTargets)],
    errors,
    unknownZones: [...unknownZones],
  }
}

/**
 * Whether a target's status may be written at all this run.
 *
 * If every tier-1 lookup for a target errored, we know nothing about it. Writing
 * `active` on that basis publishes "this IP is clean" on the strength of a DNS
 * timeout, which is the same fail-open the five-zone checker had.
 */
export function hasTierOneAnswer(
  rows: MonitorStatusRow[],
  target: string,
): boolean {
  return rows.some(
    (r) =>
      r.target === target &&
      tierOf(r.zone) === 1 &&
      (isListed(r) || isClean(r)),
  )
}

// ============================================
// Orchestration
// ============================================

export interface RblIngestDeps {
  store: {
    currentStatus(organizationId: string): Promise<MonitorStatusRow[]>
    openListings(organizationId: string): Promise<OpenListing[]>
    openMany(listings: NewListing[]): Promise<number>
    closeMany(ids: string[], now: Date): Promise<number>
    refreshMany(ids: string[], now: Date): Promise<number>
    applyIpStatus(
      organizationId: string,
      blacklisted: string[],
      answered: string[],
    ): Promise<{ marked: number; cleared: number }>
  }
  alerts: {
    reconcile(
      organizationId: string,
      alerts: ListingAlert[],
    ): Promise<{ filed: number; resolved: number }>
  }
  clock: { now(): Date }
  log: {
    info(obj: unknown, msg?: string): void
    warn(obj: unknown, msg?: string): void
  }
}

export interface IngestSummary {
  scanned: number
  opened: number
  closed: number
  refreshed: number
  alertsFiled: number
  alertsResolved: number
  ipsMarked: number
  ipsCleared: number
  errors: number
  unknownZones: string[]
  /** Open tier-1 listings after this run, for the caller to act on. */
  criticalTargets: string[]
}

/**
 * Pull the monitor's results into listings, alerts and IP status.
 *
 * Safe to run on a schedule: every write is derived from current state rather
 * than appended, so a repeat run with unchanged input is a no-op.
 */
export async function ingestRblResults(
  deps: RblIngestDeps,
  organizationId: string,
): Promise<IngestSummary> {
  const now = deps.clock.now()
  const current = await deps.store.currentStatus(organizationId)
  const open = await deps.store.openListings(organizationId)

  const r = reconcileListings(current, open, now)

  const opened = await deps.store.openMany(r.toOpen)
  const closed = await deps.store.closeMany(r.toClose, now)
  const refreshed = await deps.store.refreshMany(r.toRefresh, now)

  // Only IP targets, and only ones with at least one tier-1 answer.
  const ipTargets = [
    ...new Set(
      current.filter((c) => c.targetType === 'ip').map((c) => c.target),
    ),
  ]
  const answered = ipTargets.filter((t) => hasTierOneAnswer(current, t))
  const blacklisted = r.blacklistedTargets.filter((t) => answered.includes(t))

  const status = await deps.store.applyIpStatus(
    organizationId,
    blacklisted,
    answered,
  )

  const alertOutcome = await deps.alerts.reconcile(organizationId, r.alerts)

  if (r.unknownZones.length) {
    deps.log.warn(
      { organizationId, unknownZones: r.unknownZones },
      'rbl-ingest: zones not in the catalog, defaulted to tier 3',
    )
  }

  const summary: IngestSummary = {
    scanned: current.length,
    opened,
    closed,
    refreshed,
    alertsFiled: alertOutcome.filed,
    alertsResolved: alertOutcome.resolved,
    ipsMarked: status.marked,
    ipsCleared: status.cleared,
    errors: r.errors.length,
    unknownZones: r.unknownZones,
    criticalTargets: [...new Set(blacklisted)],
  }

  deps.log.info({ organizationId, ...summary }, 'rbl-ingest: complete')
  return summary
}

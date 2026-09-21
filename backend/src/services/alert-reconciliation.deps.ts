/**
 * Production wiring for `alert-reconciliation.service.ts`.
 *
 * Builds the "what is currently true" facts from the tables that actually know,
 * and applies the closures the service decides on.
 */

import { sql } from 'kysely'
import { db } from '@/lib/db'
import logger from '@/lib/logger'
import type {
  Closure,
  ConditionFacts,
  OpenAlert,
} from './alert-reconciliation.service'

export async function loadOpenAlerts(
  organizationId: string,
): Promise<OpenAlert[]> {
  const rows = await db
    .selectFrom('reputation_alert')
    .select(['id', 'type', 'resourceType', 'resourceId', 'createdAt'])
    .where('organizationId', '=', organizationId)
    .where('resolvedAt', 'is', null)
    .orderBy('createdAt')
    .execute()

  return rows as OpenAlert[]
}

/**
 * What is currently true, per alert type.
 *
 * Only types with a live check contribute an `observed` set. A type whose
 * checker no longer exists deliberately contributes nothing, so its alerts
 * fall through to the stale horizon instead of being closed on the strength of
 * an empty result — an empty `stillFailing` with an empty `observed` means "we
 * did not look", not "everything is fine".
 */
export async function buildConditionFacts(
  organizationId: string,
): Promise<ConditionFacts> {
  const stillFailing = new Map<string, Set<string>>()
  const observed = new Map<string, Set<string>>()

  // --- Blocklist listings -------------------------------------------------
  //
  // `blacklist_listing` holds open/closed intervals reconciled from the 47-zone
  // scanner, so it can answer both halves: which targets are listed now, and
  // which targets the scanner covered at all.
  const listings = await db
    .selectFrom('blacklist_listing')
    .select(['target', 'delistedAt', 'severityTier'])
    .where('organizationId', '=', organizationId)
    .execute()

  if (listings.length > 0) {
    const openTargets = new Set(
      listings.filter((l) => l.delistedAt === null).map((l) => l.target),
    )
    const openTierOne = new Set(
      listings
        .filter((l) => l.delistedAt === null && l.severityTier === 1)
        .map((l) => l.target),
    )
    const coveredTargets = new Set(listings.map((l) => l.target))

    // Alerts key on an IP *id*; listings key on the address. Resolve both so
    // an alert raised under either shape reconciles.
    const ips = await db
      .selectFrom('ip_address')
      .select(['id', 'address'])
      .where('organizationId', '=', organizationId)
      .execute()

    const failing = new Set<string>(openTargets)
    const covered = new Set<string>(coveredTargets)
    for (const ip of ips) {
      if (openTargets.has(ip.address)) failing.add(ip.id)
      if (coveredTargets.has(ip.address)) covered.add(ip.id)
    }

    stillFailing.set('blacklist_added', failing)
    observed.set('blacklist_added', covered)

    // `blacklist_listed_critical` keys on a composite `<target>::tier1`, which
    // is how the RBL ingest raises it — one alert per (target, tier) rather
    // than per zone. The facts have to use the same shape or the alert is
    // never matched and reads as unverifiable forever, which is how three live
    // Spamhaus DBL listings would have sat unreconciled.
    const tierOne = new Set<string>()
    for (const target of openTierOne) tierOne.add(`${target}::tier1`)
    const tierOneCovered = new Set<string>()
    for (const target of coveredTargets) tierOneCovered.add(`${target}::tier1`)
    stillFailing.set('blacklist_listed_critical', tierOne)
    observed.set('blacklist_listed_critical', tierOneCovered)
  }

  // --- Domain registration ------------------------------------------------
  //
  // The expiry alerts have a live daily check, so they can be reconciled
  // properly rather than aged out.
  const registrations = await db
    .selectFrom('domain_registration')
    .select(['id', 'domain', 'riskLevel', 'autoRenew'])
    .where('organizationId', '=', organizationId)
    .execute()

  if (registrations.length > 0) {
    const covered = new Set<string>()
    const expiring = new Set<string>()
    const expired = new Set<string>()
    const renewalFailed = new Set<string>()

    for (const registration of registrations) {
      covered.add(registration.id)
      covered.add(registration.domain)
      const keys = [registration.id, registration.domain]
      if (registration.riskLevel === 'expired') {
        for (const key of keys) expired.add(key)
      }
      if (
        registration.riskLevel === 'critical' ||
        registration.riskLevel === 'warning'
      ) {
        for (const key of keys) expiring.add(key)
      }
      if (registration.riskLevel === 'expired' && registration.autoRenew) {
        for (const key of keys) renewalFailed.add(key)
      }
    }

    stillFailing.set('domain_expiring', expiring)
    observed.set('domain_expiring', covered)
    stillFailing.set('domain_expired', expired)
    observed.set('domain_expired', covered)
    stillFailing.set('domain_renewal_failed', renewalFailed)
    observed.set('domain_renewal_failed', covered)
  }

  // `auth_failure` is deliberately absent. The checker that raised those 202
  // rows has been replaced, and the resource ids it recorded are domain UUIDs
  // no current check reports on. Contributing an empty `observed` set here
  // would close them all on the strength of a check that never ran; leaving it
  // out routes them through the stale horizon, which is honest about why.

  return { stillFailing, observed }
}

/**
 * The resource types `loadKnownResources` actually enumerates.
 *
 * `blacklist_listing` is absent on purpose: those alerts key on a composite
 * `<domain>::tier1`, which no table indexes, and treating an unrecognised id
 * shape as a deleted resource would close live critical alerts.
 */
export const ENUMERATED_RESOURCE_TYPES = new Set([
  'ip',
  'domain',
  'server',
  'domain_registration',
])

/** Ids of resources that still exist, so alerts about deleted ones can close. */
export async function loadKnownResources(
  organizationId: string,
): Promise<Set<string>> {
  const [ips, domains, servers, registrations] = await Promise.all([
    db
      .selectFrom('ip_address')
      .select(['id', 'address'])
      .where('organizationId', '=', organizationId)
      .execute(),
    db
      .selectFrom('domain')
      .select(['id', 'name'])
      .where('organizationId', '=', organizationId)
      .execute(),
    db
      .selectFrom('server')
      .select(['id'])
      .where('organizationId', '=', organizationId)
      .execute(),
    db
      .selectFrom('domain_registration')
      .select(['id', 'domain'])
      .where('organizationId', '=', organizationId)
      .execute(),
  ])

  const known = new Set<string>()
  for (const ip of ips) {
    known.add(ip.id)
    known.add(ip.address)
  }
  for (const domain of domains) {
    known.add(domain.id)
    known.add(domain.name)
  }
  for (const server of servers) known.add(server.id)
  for (const registration of registrations) {
    known.add(registration.id)
    known.add(registration.domain)
  }
  return known
}

export async function applyClosures(closures: Closure[]): Promise<number> {
  if (closures.length === 0) return 0

  let closed = 0
  const chunkSize = 500

  for (let i = 0; i < closures.length; i += chunkSize) {
    const chunk = closures.slice(i, i + chunkSize)
    // `resolvedBy` records *how* it closed, so an operator can tell whether
    // the automation is observing conditions clear or merely ageing rows out.
    for (const reason of new Set(chunk.map((c) => c.reason))) {
      const ids = chunk.filter((c) => c.reason === reason).map((c) => c.alertId)
      await db
        .updateTable('reputation_alert')
        .set({
          resolvedAt: new Date(),
          resolvedBy: `auto:${reason}`,
          updatedAt: new Date(),
        })
        .where('id', 'in', ids)
        .execute()
      closed += ids.length
    }
  }

  logger.info({ closed }, 'Closed resolved alerts')
  return closed
}

export const __alertReconciliationSqlTag = sql

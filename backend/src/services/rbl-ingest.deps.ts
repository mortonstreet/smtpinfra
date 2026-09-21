/**
 * Production wiring for `rbl-ingest.service.ts`.
 *
 * The integration point with `rbl-monitor` is the shared database, not its HTTP
 * API. The Python service writes `blacklist_status` into this same Postgres, so
 * reading it is a Kysely query — which matters because the score and the alerts
 * must keep working when the FastAPI container is briefly down. Asking it over
 * HTTP would have coupled every reputation read to a second service's uptime.
 */

import { sql } from 'kysely'
import { db } from '@/lib/db'
import logger from '@/lib/logger'
import { createAlert } from '@/repositories/reputation.repository'
import type {
  ListingAlert,
  MonitorStatusRow,
  NewListing,
  OpenListing,
} from './rbl-ingest.service'

export interface RblIngestStore {
  /** Current monitor results, joined to the organization that owns the target. */
  currentStatus(organizationId: string): Promise<MonitorStatusRow[]>
  openListings(organizationId: string): Promise<OpenListing[]>
  openMany(listings: NewListing[]): Promise<number>
  closeMany(ids: string[], now: Date): Promise<number>
  refreshMany(ids: string[], now: Date): Promise<number>
  /** Sets `ip_address.status`, but only for targets we actually have an answer for. */
  applyIpStatus(
    organizationId: string,
    blacklisted: string[],
    answered: string[],
  ): Promise<{ marked: number; cleared: number }>
}

export const defaultStore: RblIngestStore = {
  async currentStatus(organizationId) {
    // `monitored_targets.organization_id` is nullable, and the Python service
    // scopes with `(organization_id IS NULL OR organization_id = $1)` — null-org
    // targets leak into every organization's view. Joining on an exact match
    // instead means a target has to be claimed before it can affect anything.
    const rows = await sql<{
      organizationId: string
      target: string
      targetType: 'ip' | 'domain'
      zone: string
      status: string
      listed: boolean
      response: string | null
      lastChecked: Date | null
    }>`
      SELECT mt.organization_id       AS "organizationId",
             bs.target,
             COALESCE(bs.target_type, mt.type) AS "targetType",
             bs.rbl                   AS "zone",
             bs.status,
             bs.listed,
             bs.response,
             bs.last_checked          AS "lastChecked"
        FROM blacklist_status bs
        JOIN monitored_targets mt ON mt.value = bs.target
       WHERE mt.organization_id = ${organizationId}
         AND mt.active IS NOT FALSE
    `.execute(db)
    return rows.rows
  },

  async openListings(organizationId) {
    const rows = await db
      .selectFrom('blacklist_listing')
      .select([
        'id',
        'organizationId',
        'target',
        'zone',
        'severityTier',
        'listedAt',
      ])
      .where('organizationId', '=', organizationId)
      .where('delistedAt', 'is', null)
      .execute()

    return rows.map((r) => ({
      ...r,
      severityTier: r.severityTier as OpenListing['severityTier'],
    }))
  },

  async openMany(listings) {
    if (!listings.length) return 0
    await db
      .insertInto('blacklist_listing')
      .values(
        listings.map((l) => ({
          id: crypto.randomUUID(),
          organizationId: l.organizationId,
          targetType: l.targetType,
          target: l.target,
          zone: l.zone,
          severityTier: l.severityTier,
          listedAt: l.listedAt,
          lastSeenAt: l.listedAt,
          lastResponse: l.lastResponse,
          delistUrl: l.delistUrl,
          createdAt: new Date(),
          updatedAt: new Date(),
        })) as never,
      )
      // The unique index is partial on `delistedAt IS NULL`, so a conflict here
      // means the listing is already open — nothing to do.
      .onConflict((oc) => oc.doNothing())
      .execute()
    return listings.length
  },

  async closeMany(ids, now) {
    if (!ids.length) return 0
    const r = await db
      .updateTable('blacklist_listing')
      .set({ delistedAt: now, lastSeenAt: now, updatedAt: now })
      .where('id', 'in', ids)
      .where('delistedAt', 'is', null)
      .executeTakeFirst()
    return Number(r?.numUpdatedRows ?? 0)
  },

  async refreshMany(ids, now) {
    if (!ids.length) return 0
    const r = await db
      .updateTable('blacklist_listing')
      .set({ lastSeenAt: now, updatedAt: now })
      .where('id', 'in', ids)
      .executeTakeFirst()
    return Number(r?.numUpdatedRows ?? 0)
  },

  async applyIpStatus(organizationId, blacklisted, answered) {
    let marked = 0
    let cleared = 0

    if (blacklisted.length) {
      const r = await db
        .updateTable('ip_address')
        .set({ status: 'blacklisted', updatedAt: new Date() })
        .where('organizationId', '=', organizationId)
        .where('address', 'in', blacklisted)
        .executeTakeFirst()
      marked = Number(r?.numUpdatedRows ?? 0)
    }

    // Clearing is restricted to targets that actually answered. An IP whose
    // every tier-1 lookup errored is not known to be clean, and writing
    // 'active' would publish exactly that claim on the strength of a timeout.
    const clearable = answered.filter((a) => !blacklisted.includes(a))
    if (clearable.length) {
      const r = await db
        .updateTable('ip_address')
        .set({ status: 'active', updatedAt: new Date() })
        .where('organizationId', '=', organizationId)
        .where('address', 'in', clearable)
        .where('status', '=', 'blacklisted')
        .executeTakeFirst()
      cleared = Number(r?.numUpdatedRows ?? 0)
    }

    return { marked, cleared }
  },
}

/**
 * File new listing alerts and close ones whose condition stopped holding.
 *
 * Same reconciling shape as the registration alert sink: without the close half
 * a delisted IP keeps an open critical alert forever, and a channel that only
 * ever grows is one people stop reading.
 */
export async function reconcileListingAlerts(
  organizationId: string,
  alerts: ListingAlert[],
): Promise<{ filed: number; resolved: number }> {
  const open = await db
    .selectFrom('reputation_alert')
    .select(['id', 'type', 'resourceId'])
    .where('organizationId', '=', organizationId)
    .where('resourceType', '=', 'blacklist_listing')
    .where('acknowledgedAt', 'is', null)
    .execute()

  const key = (type: string, resourceId: string) => `${type}::${resourceId}`
  const alreadyOpen = new Map(
    open.map((r) => [key(r.type, r.resourceId), r.id]),
  )
  const stillTrue = new Set(alerts.map((a) => key(a.type, a.resourceId)))

  let filed = 0
  for (const alert of alerts) {
    if (alreadyOpen.has(key(alert.type, alert.resourceId))) continue
    // `alert` already carries organizationId; passing it twice would let the
    // spread silently win, which is fine here but reads as a bug.
    await createAlert(alert)
    filed += 1
  }

  const stale = open
    .filter((r) => !stillTrue.has(key(r.type, r.resourceId)))
    .map((r) => r.id)

  let resolved = 0
  if (stale.length) {
    const r = await db
      .updateTable('reputation_alert')
      .set({ acknowledgedAt: new Date() })
      .where('id', 'in', stale)
      .executeTakeFirst()
    resolved = Number(r?.numUpdatedRows ?? stale.length)
  }

  return { filed, resolved }
}

/**
 * Stop monitoring targets we no longer own.
 *
 * `monitored_targets` is append-mostly: the discovery pass adds IPs and domains
 * and nothing ever retires them. Six decommissioned servers were still being
 * checked months after being destroyed, and one of them — `91.99.196.103`, a
 * host called "wow" — is genuinely listed on Barracuda. Wiring the monitor to
 * alerting without this would have opened a critical alert about an IP that
 * belongs to somebody else now.
 *
 * "Own" deliberately includes registrar-held domains that are not provisioned
 * for sending. A brand domain sitting unused is still ours, still renews, and
 * still matters if it turns up on a blocklist — dropping it because it has no
 * `domain` row would stop monitoring most of the brand estate.
 */
export async function deactivateStaleTargets(): Promise<
  Array<{ value: string; type: string; label: string | null }>
> {
  const stale = await sql<{
    value: string
    type: string
    label: string | null
  }>`
    SELECT mt.value, mt.type, mt.label
      FROM monitored_targets mt
     WHERE mt.active IS NOT FALSE
       AND NOT (mt.type = 'ip' AND EXISTS (
             SELECT 1 FROM ip_address a WHERE a.address = mt.value))
       AND NOT (mt.type = 'ip' AND EXISTS (
             SELECT 1 FROM server s WHERE s."ipAddress" = mt.value))
       AND NOT (mt.type = 'domain' AND EXISTS (
             SELECT 1 FROM domain d WHERE d.name = mt.value))
       AND NOT (mt.type = 'domain' AND EXISTS (
             SELECT 1 FROM domain_registration dr WHERE dr.domain = mt.value))
  `.execute(db)

  if (!stale.rows.length) return []

  await sql`
    UPDATE monitored_targets SET active = false
     WHERE value = ANY(${sql.val(stale.rows.map((r) => r.value))}::text[])
  `.execute(db)

  return stale.rows
}

export const log = logger

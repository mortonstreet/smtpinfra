/**
 * Production wiring for `domain-registration.service.ts`.
 *
 * Same split as `public-api.deps.ts`: everything that touches a database, a
 * registrar or a clock lives here, and the service itself imports none of it.
 */

import { sql } from 'kysely'
import { db } from '@/lib/db'
import logger from '@/lib/logger'
import * as porkbun from '@/integrations/porkbun.integration'
import { createAlert } from '@/repositories/reputation.repository'
import { config } from '@/config'
import type {
  AlertSink,
  DomainRegistrationDeps,
  ExpiryAlert,
  RegistrarClient,
  RegistrarDomain,
  RegistrationRecord,
  RegistrationStore,
  RiskLevel,
  StoredRegistration,
} from './domain-registration.service'
import { normalizeDomain } from './domain-registration.service'

// ============================================
// Registrar adapter
// ============================================

/**
 * Porkbun reports booleans as 1/0, "1"/"0" or true/false depending on the
 * field and the endpoint, and an absent flag is not the same as a false one.
 * Anything not recognisably truthy is false, which is the safe reading: a
 * domain whose auto-renew we cannot confirm should be treated as not renewing.
 */
function parseFlag(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value === 1
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase()
    return v === '1' || v === 'true' || v === 'yes'
  }
  return false
}

/**
 * Porkbun returns `"2026-09-10 07:57:51"` — no timezone marker, and it is UTC.
 * `new Date()` on that string is parsed as *local* time by Node, which on a
 * US-Eastern box shifts every expiry four or five hours and can move a domain
 * across a day boundary. Parsed explicitly as UTC instead.
 */
export function parsePorkbunDate(
  value: string | null | undefined,
): Date | null {
  if (!value?.trim()) return null
  const match = value
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/)
  if (match) {
    const [, y, mo, d, h, mi, s] = match
    return new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s))
  }
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export function createPorkbunRegistrar(
  credentials: porkbun.PorkbunCredentials,
): RegistrarClient {
  return {
    name: 'porkbun',

    async listDomains(): Promise<RegistrarDomain[]> {
      const rows = await porkbun.listDomains(credentials, { limit: 1000 })
      return rows
        .filter((row) => row.domain?.trim())
        .map((row) => ({
          domain: normalizeDomain(row.domain),
          status: row.status ?? null,
          expiresAt: parsePorkbunDate(row.expireDate),
          registeredAt: parsePorkbunDate(row.createDate),
          autoRenew: parseFlag(row.autoRenew),
          securityLock: parseFlag(row.securityLock),
          whoisPrivacy: parseFlag(row.whoisPrivacy),
          labels: Array.isArray(row.labels) ? row.labels : [],
        }))
    },

    async getNameservers(domain: string): Promise<string[]> {
      return porkbun.getNameservers(credentials, domain)
    },
  }
}

/**
 * Resolve the org's stored Porkbun credentials.
 *
 * Two shapes exist in the wild: an encrypted JSON blob holding both halves, and
 * an encrypted secret alongside a plaintext `apiKey` in `config`. Both are read
 * rather than picking one, because which shape a row has depends on which code
 * path registered it and getting it wrong reads as "invalid credentials".
 */
export async function resolvePorkbunCredentials(
  organizationId: string,
): Promise<porkbun.PorkbunCredentials | null> {
  const infra = await import('@/services/infrastructure.service')
  const { decryptSecret } = await import('@/lib/secrets')

  const provider = await infra.resolveActiveProvider(organizationId, 'porkbun')
  if (!provider) return null

  const decrypted = decryptSecret(provider.encryptedApiKey)

  try {
    const parsed = JSON.parse(decrypted) as Record<string, unknown>
    if (parsed && typeof parsed === 'object') {
      const apiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey : ''
      const secretApiKey =
        typeof parsed.secretApiKey === 'string' ? parsed.secretApiKey : ''
      if (apiKey && secretApiKey) return { apiKey, secretApiKey }
    }
  } catch {
    // Not the JSON shape; fall through to the config + secret shape.
  }

  const providerConfig = (provider.config ?? {}) as { apiKey?: string }
  if (providerConfig.apiKey && decrypted) {
    return { apiKey: providerConfig.apiKey, secretApiKey: decrypted }
  }

  return null
}

// ============================================
// Store
// ============================================

export const defaultStore: RegistrationStore = {
  async platformDomainIds(organizationId) {
    const rows = await db
      .selectFrom('domain')
      .select(['id', 'name'])
      .where('organizationId', '=', organizationId)
      .execute()
    return new Map(rows.map((r) => [normalizeDomain(r.name), r.id]))
  },

  async upsertMany(organizationId, records: RegistrationRecord[]) {
    if (!records.length) return { inserted: 0, updated: 0 }

    const existing = await db
      .selectFrom('domain_registration')
      .select('domain')
      .where('organizationId', '=', organizationId)
      .execute()
    const known = new Set(existing.map((r) => r.domain))

    let inserted = 0
    let updated = 0

    // Chunked so a large account does not build one enormous statement.
    const CHUNK = 100
    for (let i = 0; i < records.length; i += CHUNK) {
      const chunk = records.slice(i, i + CHUNK)

      await db
        .insertInto('domain_registration')
        .values(
          chunk.map((r) => ({
            id: crypto.randomUUID(),
            organizationId,
            domain: r.domain,
            registrar: r.registrar,
            domainId: r.domainId,
            status: r.status,
            expiresAt: r.expiresAt,
            registeredAt: r.registeredAt,
            autoRenew: r.autoRenew,
            securityLock: r.securityLock,
            whoisPrivacy: r.whoisPrivacy,
            labels: JSON.stringify(r.labels),
            riskLevel: r.riskLevel,
            daysToExpiry: r.daysToExpiry,
            inScope: r.inScope,
            scopeReason: r.scopeReason,
            lastSyncedAt: r.lastSyncedAt,
            createdAt: new Date(),
            updatedAt: new Date(),
          })) as never,
        )
        .onConflict((oc) =>
          oc.columns(['organizationId', 'domain']).doUpdateSet({
            // Nameservers and nameserversSyncedAt are deliberately absent: they
            // come from a different, more expensive sweep and must survive this
            // one. Listing them here would blank them on every daily run.
            registrar: sql`excluded."registrar"`,
            domainId: sql`excluded."domainId"`,
            status: sql`excluded."status"`,
            expiresAt: sql`excluded."expiresAt"`,
            registeredAt: sql`excluded."registeredAt"`,
            autoRenew: sql`excluded."autoRenew"`,
            securityLock: sql`excluded."securityLock"`,
            whoisPrivacy: sql`excluded."whoisPrivacy"`,
            labels: sql`excluded."labels"`,
            riskLevel: sql`excluded."riskLevel"`,
            daysToExpiry: sql`excluded."daysToExpiry"`,
            inScope: sql`excluded."inScope"`,
            scopeReason: sql`excluded."scopeReason"`,
            lastSyncedAt: sql`excluded."lastSyncedAt"`,
            updatedAt: new Date(),
          } as never),
        )
        .execute()

      for (const r of chunk) {
        if (known.has(r.domain)) updated += 1
        else inserted += 1
      }
    }

    return { inserted, updated }
  },

  async list(organizationId, filters = {}) {
    let query = db
      .selectFrom('domain_registration as dr')
      .leftJoin('domain as d', 'd.id', 'dr.domainId')
      .select([
        'dr.id',
        'dr.domain',
        'dr.registrar',
        'dr.domainId',
        'dr.status',
        'dr.expiresAt',
        'dr.registeredAt',
        'dr.autoRenew',
        'dr.securityLock',
        'dr.whoisPrivacy',
        'dr.labels',
        'dr.riskLevel',
        'dr.daysToExpiry',
        'dr.inScope',
        'dr.scopeReason',
        'dr.nameservers',
        'dr.nameserversSyncedAt',
        'dr.lastSyncedAt',
        sql<number>`(SELECT COUNT(*) FROM inbox i WHERE i."domainId" = dr."domainId")`.as(
          'inboxCount',
        ),
      ])
      .where('dr.organizationId', '=', organizationId)

    if (filters.registrar) {
      query = query.where('dr.registrar', '=', filters.registrar)
    }
    if (filters.riskLevels?.length) {
      query = query.where('dr.riskLevel', 'in', filters.riskLevels)
    }
    if (filters.inScope !== undefined) {
      query = query.where('dr.inScope', '=', filters.inScope)
    }

    // Soonest expiry first; nulls last so unknowns do not crowd the top.
    const rows = await query
      .orderBy(sql`dr."expiresAt" ASC NULLS LAST`)
      .execute()

    return rows.map((r) => ({
      id: r.id,
      domain: r.domain,
      registrar: r.registrar,
      domainId: r.domainId,
      status: r.status,
      expiresAt: r.expiresAt,
      registeredAt: r.registeredAt,
      autoRenew: r.autoRenew,
      securityLock: r.securityLock,
      whoisPrivacy: r.whoisPrivacy,
      labels: asArray(r.labels),
      riskLevel: r.riskLevel as RiskLevel,
      daysToExpiry: r.daysToExpiry,
      inScope: r.inScope,
      scopeReason: r.scopeReason,
      nameservers: asArray(r.nameservers) as string[],
      nameserversSyncedAt: r.nameserversSyncedAt,
      lastSyncedAt: r.lastSyncedAt,
      inboxCount: Number(r.inboxCount ?? 0),
    })) as StoredRegistration[]
  },

  async setNameservers(organizationId, domain, nameservers, syncedAt) {
    await db
      .updateTable('domain_registration')
      .set({
        nameservers: JSON.stringify(nameservers),
        nameserversSyncedAt: syncedAt,
        updatedAt: new Date(),
      } as never)
      .where('organizationId', '=', organizationId)
      .where('domain', '=', normalizeDomain(domain))
      .execute()
  },

  async deleteMissing(organizationId, registrar, keepDomains) {
    // An empty list means the registrar returned nothing, which is far more
    // likely to be an API hiccup than an emptied account. Deleting everything
    // on that basis would erase the record right when it is needed.
    if (!keepDomains.length) return 0

    const result = await db
      .deleteFrom('domain_registration')
      .where('organizationId', '=', organizationId)
      .where('registrar', '=', registrar)
      .where('domain', 'not in', keepDomains)
      .executeTakeFirst()

    return Number(result?.numDeletedRows ?? 0)
  },
}

function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

// ============================================
// Alerts
// ============================================

/**
 * Write alerts to `reputation_alert`, skipping any that are already open.
 *
 * Without the dedupe a daily sweep would file a fresh "expires in 12 days" row
 * every morning for two weeks, which is how an alert channel becomes something
 * people filter out. An alert reopens only after it has been acknowledged and
 * the condition recurs.
 */
/**
 * Reconcile `reputation_alert` against what is currently true.
 *
 * Two halves, and the second is the one that keeps the channel usable:
 *
 *  - File alerts that are not already open. Without this a daily sweep would
 *    add a fresh "expires in 12 days" row every morning for two weeks.
 *  - Acknowledge open alerts whose condition no longer holds. Renew a domain
 *    and its alert closes on the next sweep; reclassify one as parked and the
 *    same. Alerts that can only accumulate are alerts people stop reading.
 *
 * Acknowledged rather than deleted, so the history of what fired and when
 * survives.
 */
export function createAlertSink(organizationId: string): AlertSink {
  return {
    async raise(alerts: ExpiryAlert[]): Promise<{
      filed: number
      resolved: number
    }> {
      const open = await db
        .selectFrom('reputation_alert')
        .select(['id', 'type', 'resourceId'])
        .where('organizationId', '=', organizationId)
        .where('resourceType', '=', 'domain_registration')
        .where('acknowledgedAt', 'is', null)
        .execute()

      const key = (type: string, resourceId: string) => `${type}::${resourceId}`
      const alreadyOpen = new Map(
        open.map((row) => [key(row.type, row.resourceId), row.id]),
      )
      const stillTrue = new Set(alerts.map((a) => key(a.type, a.resourceId)))

      let filed = 0
      for (const alert of alerts) {
        if (alreadyOpen.has(key(alert.type, alert.resourceId))) continue
        await createAlert({ organizationId, ...alert })
        filed += 1
      }

      const stale = open
        .filter((row) => !stillTrue.has(key(row.type, row.resourceId)))
        .map((row) => row.id)

      let resolved = 0
      if (stale.length) {
        const result = await db
          .updateTable('reputation_alert')
          .set({ acknowledgedAt: new Date() })
          .where('id', 'in', stale)
          .executeTakeFirst()
        resolved = Number(result?.numUpdatedRows ?? stale.length)
      }

      return { filed, resolved }
    },
  }
}

// ============================================
// Assembly
// ============================================

export async function createDomainRegistrationDeps(
  organizationId: string,
): Promise<DomainRegistrationDeps> {
  const credentials = await resolvePorkbunCredentials(organizationId)
  if (!credentials) {
    throw new Error(
      'No active Porkbun credentials for this organization. Register them with: ' +
        'pnpm --filter backend cli:register-provider -- --provider=porkbun',
    )
  }

  return {
    registrar: createPorkbunRegistrar(credentials),
    store: defaultStore,
    alerts: createAlertSink(organizationId),
    platformZone: config.platformDns?.zone ?? null,
    clock: { now: () => new Date() },
    log: logger,
  }
}

/** Read-only deps, for queries that must not need registrar credentials. */
export function createReadOnlyDeps(
  organizationId: string,
): DomainRegistrationDeps {
  return {
    registrar: {
      name: 'porkbun',
      listDomains: async () => {
        throw new Error('Registrar access not configured')
      },
      getNameservers: async () => {
        throw new Error('Registrar access not configured')
      },
    },
    store: defaultStore,
    alerts: createAlertSink(organizationId),
    platformZone: config.platformDns?.zone ?? null,
    clock: { now: () => new Date() },
    log: logger,
  }
}

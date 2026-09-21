/**
 * The production wiring for `public-api.service.ts`.
 *
 * Kept in its own file on purpose: the service must not import `@/lib/db`, or
 * importing it in a test drags a connection pool in and the injection was for
 * nothing. Everything that touches a real database, a real network or a real
 * clock lives here, and this is the only file the tests do not load.
 */

import { db } from '@/lib/db'
import logger from '@/lib/logger'
import { sql } from 'kysely'
import { createHetznerClient } from '@/integrations/hetzner.integration'
import { createSmartleadClient } from '@/integrations/smartlead.integration'
import { config } from '@/config'
import { createDomainRegistrationDeps } from './domain-registration.deps'
import { decryptSecretIfEncrypted } from '@/lib/secrets'
import type {
  PublicApiDeps,
  PublicApiStore,
  RecordServerInput,
  SendableInbox,
  UnsendableInbox,
} from './public-api.service'

/**
 * Domains whose most recent auth check failed SPF, DKIM and DMARC together.
 *
 * All three failing at once is not what a broken record looks like — a bad DKIM
 * selector fails DKIM alone. All three failing means the zone is not answering,
 * which in practice means the registration lapsed and the registrar put the
 * domain on `clientHold`. That is exactly the state thirteen sending domains
 * were in for eleven days while their mailboxes still read `active`, so it is
 * the condition worth keying off.
 */
const DEAD_DOMAIN_PREDICATE = sql<boolean>`
  (h."authStatus"->'spf'->>'valid')::bool IS NOT TRUE
  AND (h."authStatus"->'dkim'->>'valid')::bool IS NOT TRUE
  AND (h."authStatus"->'dmarc'->>'valid')::bool IS NOT TRUE
`

const latestHealth = sql`
  (SELECT DISTINCT ON ("domainId") "domainId", "authStatus"
     FROM domain_health ORDER BY "domainId", "checkedAt" DESC) h
`

export const defaultStore: PublicApiStore = {
  async getSmartleadApiKey(organizationId) {
    const row = await db
      .selectFrom('integration')
      .select('apiKey')
      .where('organizationId', '=', organizationId)
      .where('provider', '=', 'smartlead')
      .where('isActive', '=', true)
      .executeTakeFirst()
    return row?.apiKey ?? null
  },

  async getHetznerApiKey(organizationId) {
    const row = await db
      .selectFrom('infrastructure_provider')
      .select('encryptedApiKey')
      .where('organizationId', '=', organizationId)
      .where('provider', '=', 'hetzner')
      .where('isActive', '=', true)
      .executeTakeFirst()

    // Provider keys are stored encrypted; the env key is the fallback for an
    // organization that has not registered a provider of its own.
    if (row?.encryptedApiKey) {
      return decryptSecretIfEncrypted(row.encryptedApiKey)
    }
    return config.infrastructureProviders.hetzner.apiKey ?? null
  },

  async listSendableInboxes(organizationId): Promise<SendableInbox[]> {
    const rows = await sql<{ id: string; email: string; domain: string }>`
      SELECT i.id, i.email, d.name AS domain
        FROM inbox i
        JOIN domain d ON d.id = i."domainId"
        LEFT JOIN ${latestHealth} ON h."domainId" = d.id
       WHERE i."organizationId" = ${organizationId}
         AND i.status = 'active'
         AND (h."domainId" IS NULL OR NOT (${DEAD_DOMAIN_PREDICATE}))
       ORDER BY i.email
    `.execute(db)
    return rows.rows
  },

  async listUnsendableInboxes(organizationId): Promise<UnsendableInbox[]> {
    const rows = await sql<{ email: string; domain: string }>`
      SELECT i.email, d.name AS domain
        FROM inbox i
        JOIN domain d ON d.id = i."domainId"
        JOIN ${latestHealth} ON h."domainId" = d.id
       WHERE i."organizationId" = ${organizationId}
         AND i.status = 'active'
         AND ${DEAD_DOMAIN_PREDICATE}
       ORDER BY i.email
    `.execute(db)
    return rows.rows.map((r) => ({
      ...r,
      reason: 'domain fails SPF, DKIM and DMARC — check the registration',
    }))
  },

  async recordProvisionedServer(input: RecordServerInput) {
    const row = await db
      .insertInto('server')
      .values({
        id: crypto.randomUUID(),
        organizationId: input.organizationId,
        name: input.name,
        hostname: input.hostname,
        ipAddress: input.ipAddress,
        provider: input.provider,
        role: input.role,
        status: 'disconnected',
        smtpConfig: JSON.stringify({}),
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never)
      .returning('id')
      .executeTakeFirstOrThrow()
    return { id: row.id }
  },
}

export const defaultDeps: PublicApiDeps = {
  store: defaultStore,
  hetznerFor: (apiKey) => createHetznerClient(apiKey),
  smartleadFor: (apiKey) => createSmartleadClient(apiKey),
  registrationsFor: (organizationId) =>
    createDomainRegistrationDeps(organizationId),
  clock: { now: () => new Date() },
  log: logger,
}

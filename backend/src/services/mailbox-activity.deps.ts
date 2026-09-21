/**
 * Production wiring for `mailbox-activity.service.ts`.
 */

import { sql } from 'kysely'
import { db } from '@/lib/db'
import logger from '@/lib/logger'
import type {
  MailboxActivityDeps,
  MailboxActivityRow,
  MailboxActivityStore,
} from './mailbox-activity.service'

export const defaultStore: MailboxActivityStore = {
  async listWithActivity(organizationId): Promise<MailboxActivityRow[]> {
    // Activity comes from the outbound mirror, not from `email` or
    // `email_send_log` — both are empty on this deployment because Smartlead
    // composes and sends the campaign mail. `inbound_email` with
    // `direction='outbound'` is the copy Postfix BCCs into the mailbox's Sent
    // folder and the IMAP worker then syncs, which makes it the only record of
    // a send that this platform actually holds.
    const rows = await sql<{
      id: string
      email: string
      domain: string
      serverIp: string | null
      status: string
      lastOutboundAt: Date | null
      createdAt: Date
      domainRiskLevel: string | null
    }>`
      SELECT i.id,
             i.email,
             d.name            AS "domain",
             s."ipAddress"     AS "serverIp",
             i.status,
             i."createdAt",
             dr."riskLevel"    AS "domainRiskLevel",
             MAX(e."receivedAt") FILTER (WHERE e.direction = 'outbound')
               AS "lastOutboundAt"
        FROM inbox i
        JOIN domain d ON d.id = i."domainId"
        LEFT JOIN server s ON s.id = i."serverId"
        LEFT JOIN domain_registration dr ON dr."domainId" = d.id
        LEFT JOIN inbound_email e ON e."inboxId" = i.id
       WHERE i."organizationId" = ${organizationId}
       GROUP BY i.id, i.email, d.name, s."ipAddress", i.status, i."createdAt",
                dr."riskLevel"
       ORDER BY i.email
    `.execute(db)

    return rows.rows
  },

  async setStatus(ids, status) {
    if (!ids.length) return 0
    const result = await db
      .updateTable('inbox')
      .set({ status, updatedAt: new Date() })
      .where('id', 'in', ids)
      .executeTakeFirst()
    return Number(result?.numUpdatedRows ?? 0)
  },
}

export function createMailboxActivityDeps(): MailboxActivityDeps {
  return {
    store: defaultStore,
    clock: { now: () => new Date() },
    log: logger,
  }
}

import 'dotenv/config'
import { db } from '@/lib/db'
import {
  getSmartleadSyncGroups,
  syncSmartleadMailboxPresence,
} from '@/services/smartlead-sync.service'

/**
 * Reconcile SMTPInfra inbox rows against live Smartlead email accounts.
 *
 * This updates each local inbox's stats.smartlead.sync state and raises a
 * smartlead_not_found issue when the address no longer exists in Smartlead.
 *
 * Usage:
 *   pnpm --filter backend cli:reconcile-smartlead-mailboxes -- --org <organizationId>
 *   pnpm --filter backend cli:reconcile-smartlead-mailboxes -- --org <organizationId> --client <clientId>
 */
async function main() {
  const args = process.argv.slice(2)
  const orgIndex = args.indexOf('--org')
  const clientIndex = args.indexOf('--client')
  const organizationId = orgIndex >= 0 ? args[orgIndex + 1] : undefined
  const clientId = clientIndex >= 0 ? args[clientIndex + 1] : undefined

  if (!organizationId) {
    throw new Error('Provide --org <organizationId>')
  }

  const groups = clientId
    ? [{ organizationId, clientId }]
    : await getSmartleadSyncGroups(organizationId)

  if (groups.length === 0) {
    console.log(
      JSON.stringify(
        {
          organizationId,
          status: 'empty',
          message: 'No active Smartlead integration scopes found',
        },
        null,
        2,
      ),
    )
    return
  }

  const results = []
  for (const group of groups) {
    const result = await syncSmartleadMailboxPresence({
      organizationId: group.organizationId,
      clientId: group.clientId,
      source: 'manual',
    })
    results.push({
      organizationId: group.organizationId,
      clientId: group.clientId,
      status: result.status,
      synced: result.synced,
      failed: result.failed,
      missing: result.missing,
      reconciliation: result.reconciliation,
    })
  }

  console.log(JSON.stringify({ organizationId, results }, null, 2))
}

void main()
  .then(async () => {
    await db.destroy()
    process.exit(0)
  })
  .catch(async (error) => {
    await db.destroy().catch(() => undefined)
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })

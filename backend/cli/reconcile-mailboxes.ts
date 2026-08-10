import 'dotenv/config'
import { db } from '@/lib/db'
import { reconcileOrganization } from '@/services/mailbox-reconciliation.service'

/**
 * Report drift between the inbox table and the mailboxes each mail server
 * actually hosts. Exits non-zero when any server is out of sync so it can gate
 * a deploy or page an operator.
 *
 * Usage:
 *   pnpm --filter backend cli:reconcile-mailboxes -- --org <organizationId>
 *   pnpm --filter backend cli:reconcile-mailboxes            # all organizations
 */
async function main() {
  const args = process.argv.slice(2)
  const orgIndex = args.indexOf('--org')
  const explicitOrg = orgIndex >= 0 ? args[orgIndex + 1] : undefined

  const organizationIds = explicitOrg
    ? [explicitOrg]
    : (await db.selectFrom('organization').select(['id']).execute()).map(
        (row) => row.id,
      )

  let drifted = 0

  for (const organizationId of organizationIds) {
    const reports = await reconcileOrganization(organizationId)

    for (const report of reports) {
      if (report.error) {
        console.log(`${report.serverName}: ERROR — ${report.error}`)
        drifted++
        continue
      }

      const summary = `server=${report.mailboxesOnServer} db=${report.inboxRows} sqlUserdb=${report.sqlUserdbRows} phantom=${report.phantom.length} orphaned=${report.orphaned.length} missingFromSql=${report.missingFromSqlUserdb.length}`

      if (report.inSync) {
        console.log(`${report.serverName}: IN SYNC (${summary})`)
        continue
      }

      drifted++
      console.log(`${report.serverName}: DRIFT (${summary})`)
      for (const email of report.phantom.slice(0, 20)) {
        console.log(`  missing on server: ${email}`)
      }
      for (const email of report.orphaned.slice(0, 20)) {
        console.log(`  orphaned on server: ${email}`)
      }
    }
  }

  if (drifted > 0) {
    process.exitCode = 1
  }
}

void main()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })

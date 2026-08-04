import '@/lib/load-env'
import { db } from '@/lib/db'
import { sql } from 'kysely'

type CliOptions = {
  dryRun: boolean
  organizationId?: string
}

type IpStatusRow = {
  id: string
  address: string
  organizationId: string
  storedStatus: string
  storedScore: number | null
  latestScore: number | null
  blacklistStatus: unknown
  checkedAt: Date | null
}

function usage() {
  console.error(
    [
      'Usage:',
      '  pnpm --filter backend cli:sync-ip-statuses [--dry-run] [--organization-id <orgId>]',
      '',
      'Examples:',
      '  pnpm --filter backend cli:sync-ip-statuses -- --dry-run',
      '  pnpm --filter backend cli:sync-ip-statuses -- --organization-id <orgId>',
    ].join('\n'),
  )
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    dryRun: false,
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]

    switch (arg) {
      case '--':
        break
      case '--dry-run':
        options.dryRun = true
        break
      case '--organization-id':
        options.organizationId = argv[++i]
        break
      case '--help':
      case '-h':
        usage()
        process.exit(0)
      default:
        throw new Error(`Unknown argument: ${arg}`)
    }
  }

  return options
}

function parseBlacklistStatus(value: unknown): { listed?: boolean }[] {
  if (Array.isArray(value)) {
    return value as { listed?: boolean }[]
  }

  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return Array.isArray(parsed) ? (parsed as { listed?: boolean }[]) : []
    } catch {
      return []
    }
  }

  return []
}

function getDerivedStatus(row: IpStatusRow): string {
  const blacklistStatus = parseBlacklistStatus(row.blacklistStatus)

  if (blacklistStatus.length === 0) {
    return row.storedStatus
  }

  return blacklistStatus.some((status) => status.listed)
    ? 'blacklisted'
    : 'active'
}

async function main() {
  const options = parseArgs(process.argv.slice(2))

  let query = db
    .selectFrom('ip_address')
    .leftJoin('ip_reputation', (join) =>
      join.onRef('ip_reputation.ipAddressId', '=', 'ip_address.id').on(
        'ip_reputation.id',
        '=',
        sql`(
          SELECT ir.id FROM ip_reputation ir
          WHERE ir."ipAddressId" = ip_address.id
          ORDER BY ir."checkedAt" DESC
          LIMIT 1
        )`,
      ),
    )
    .select([
      'ip_address.id',
      'ip_address.address',
      'ip_address.organizationId',
      'ip_address.status as storedStatus',
      'ip_address.reputationScore as storedScore',
      'ip_reputation.score as latestScore',
      'ip_reputation.blacklistStatus',
      'ip_reputation.checkedAt',
    ])

  if (options.organizationId) {
    query = query.where(
      'ip_address.organizationId',
      '=',
      options.organizationId,
    )
  }

  const rows = (await query.execute()) as IpStatusRow[]

  const updates = rows
    .map((row) => {
      const derivedStatus = getDerivedStatus(row)
      const nextScore = row.latestScore ?? row.storedScore
      const statusChanged = row.storedStatus !== derivedStatus
      const scoreChanged = nextScore !== row.storedScore

      return {
        id: row.id,
        address: row.address,
        organizationId: row.organizationId,
        checkedAt: row.checkedAt,
        storedStatus: row.storedStatus,
        derivedStatus,
        storedScore: row.storedScore,
        nextScore,
        shouldUpdate: statusChanged || scoreChanged,
      }
    })
    .filter((row) => row.shouldUpdate)

  console.log(
    `Scanned ${rows.length} IPs${options.organizationId ? ` in org ${options.organizationId}` : ''}.`,
  )
  console.log(`Found ${updates.length} IP rows to reconcile.`)

  if (updates.length === 0) {
    return
  }

  for (const update of updates) {
    console.log(
      JSON.stringify(
        {
          address: update.address,
          organizationId: update.organizationId,
          checkedAt: update.checkedAt,
          fromStatus: update.storedStatus,
          toStatus: update.derivedStatus,
          fromScore: update.storedScore,
          toScore: update.nextScore,
        },
        null,
        2,
      ),
    )
  }

  if (options.dryRun) {
    console.log('Dry run only. No rows were updated.')
    return
  }

  for (const update of updates) {
    await db
      .updateTable('ip_address')
      .set({
        status: update.derivedStatus,
        reputationScore: update.nextScore ?? undefined,
        updatedAt: new Date(),
      })
      .where('id', '=', update.id)
      .executeTakeFirst()
  }

  console.log(`Updated ${updates.length} IP rows.`)
}

void main()
  .then(async () => {
    await db.destroy()
    process.exit(0)
  })
  .catch(async (error) => {
    console.error(error)
    await db.destroy().catch(() => undefined)
    process.exit(1)
  })

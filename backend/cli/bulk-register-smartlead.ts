import 'dotenv/config'
import * as serverService from '@/services/server.service'

type CliOptions = {
  organizationId: string
  serverId?: string
  serverName?: string
  emailPrefix: string
  missingSmartleadOnly: boolean
  totalWarmupPerDay: number
  dailyRampUp: number
  replyRatePercent: number
  batchSize: number
  dryRun: boolean
}

function usage() {
  console.error(
    [
      'Usage:',
      '  pnpm --filter backend cli:bulk-register-smartlead -- --organization-id <orgId> [--server-id <id>|--server-name <name>] [--email-prefix fox] [--missing-smartlead-only] [--total-warmup-per-day 15] [--daily-ramp-up 5] [--reply-rate-percent 20] [--batch-size 15] [--dry-run]',
    ].join('\n'),
  )
}

function parsePositiveInt(value: string, name: string) {
  const parsed = Number.parseInt(value, 10)
  if (!Number.isFinite(parsed) || parsed < 1) {
    throw new Error(`Invalid ${name}: ${value}`)
  }
  return parsed
}

function parseMinimumInt(value: string, name: string, minimum: number) {
  const parsed = parsePositiveInt(value, name)
  if (parsed < minimum) {
    throw new Error(`${name} must be at least ${minimum}`)
  }
  return parsed
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    organizationId: '',
    emailPrefix: 'fox',
    missingSmartleadOnly: false,
    totalWarmupPerDay: 15,
    dailyRampUp: 5,
    replyRatePercent: 20,
    batchSize: 15,
    dryRun: false,
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    switch (arg) {
      case '--organization-id':
        options.organizationId = argv[++i] ?? ''
        break
      case '--server-id':
        options.serverId = argv[++i]
        break
      case '--server-name':
        options.serverName = argv[++i]
        break
      case '--email-prefix':
        options.emailPrefix = (argv[++i] ?? 'fox').trim().toLowerCase()
        break
      case '--missing-smartlead-only':
        options.missingSmartleadOnly = true
        break
      case '--total-warmup-per-day':
        options.totalWarmupPerDay = parsePositiveInt(
          argv[++i] ?? '',
          'totalWarmupPerDay',
        )
        break
      case '--daily-ramp-up':
        options.dailyRampUp = parseMinimumInt(
          argv[++i] ?? '',
          'dailyRampUp',
          5,
        )
        break
      case '--reply-rate-percent':
        options.replyRatePercent = parsePositiveInt(
          argv[++i] ?? '',
          'replyRatePercent',
        )
        break
      case '--batch-size':
        options.batchSize = parsePositiveInt(argv[++i] ?? '', 'batchSize')
        break
      case '--dry-run':
        options.dryRun = true
        break
      case '--help':
      case '-h':
        usage()
        process.exit(0)
      default:
        throw new Error(`Unknown argument: ${arg}`)
    }
  }

  if (!options.organizationId) {
    usage()
    throw new Error('--organization-id is required')
  }

  return options
}

function chunk<T>(items: T[], size: number) {
  const chunks: T[][] = []
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size))
  }
  return chunks
}

async function main() {
  const options = parseArgs(process.argv.slice(2))

  const mailboxes = await serverService.getMailboxesWithStats(
    options.organizationId,
  )

  const filtered = mailboxes.filter((mailbox) => {
    const email = mailbox.email.toLowerCase()
    const localPart = email.split('@')[0] ?? ''
    const serverName = mailbox.serverName?.toLowerCase() ?? ''
    const matchesPrefix = localPart.startsWith(options.emailPrefix)
    const matchesServerId = options.serverId
      ? mailbox.serverId === options.serverId
      : true
    const matchesServerName = options.serverName
      ? serverName === options.serverName.toLowerCase() ||
        mailbox.serverId === options.serverName
      : true
    const matchesMissingSmartlead = options.missingSmartleadOnly
      ? !mailbox.smartleadAccountId
      : true

    return (
      matchesPrefix &&
      matchesServerId &&
      matchesServerName &&
      matchesMissingSmartlead
    )
  })

  if (filtered.length === 0) {
    throw new Error('No matching inboxes found for the requested filter')
  }

  console.log(
    JSON.stringify(
      {
        selected: filtered.length,
        organizationId: options.organizationId,
        serverId: options.serverId ?? null,
        serverName: options.serverName ?? null,
        emailPrefix: options.emailPrefix,
        missingSmartleadOnly: options.missingSmartleadOnly,
        totalWarmupPerDay: options.totalWarmupPerDay,
        dailyRampUp: options.dailyRampUp,
        replyRatePercent: options.replyRatePercent,
        batchSize: options.batchSize,
        inboxes: filtered.map((mailbox) => ({
          id: mailbox.id,
          email: mailbox.email,
          serverName: mailbox.serverName,
          domainName: mailbox.domainName,
        })),
      },
      null,
      2,
    ),
  )

  if (options.dryRun) {
    return
  }

  const batches = chunk(
    filtered.map((mailbox) => mailbox.id),
    options.batchSize,
  )

  const aggregate = {
    affected: 0,
    failed: 0,
    results: [] as Awaited<
      ReturnType<typeof serverService.bulkRegisterSmartlead>
    >['results'],
  }

  for (const [index, inboxIds] of batches.entries()) {
    console.log(
      `Running Smartlead batch ${index + 1}/${batches.length} (${inboxIds.length} inboxes)...`,
    )

    const result = await serverService.bulkRegisterSmartlead({
      organizationId: options.organizationId,
      inboxIds,
      totalWarmupPerDay: options.totalWarmupPerDay,
      dailyRampUp: options.dailyRampUp,
      replyRatePercent: options.replyRatePercent,
    })

    aggregate.affected += result.affected
    aggregate.failed += result.failed
    aggregate.results.push(...result.results)
  }

  console.log(JSON.stringify(aggregate, null, 2))
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(
      error instanceof Error ? error.message : 'Smartlead CLI failed',
    )
    process.exit(1)
  })

import '@/lib/load-env'
import fs from 'node:fs/promises'
import path from 'node:path'
import { parse } from 'csv-parse/sync'
import * as clientRepository from '@/repositories/client.repository'
import * as domainRepository from '@/repositories/domain.repository'
import * as inboxRepository from '@/repositories/inbox.repository'
import * as serverRepository from '@/repositories/server.repository'
import { db } from '@/lib/db'
import {
  createInboxWithProvisioning,
  type InboxProvisioningResult,
} from '@/services/server.service'

type CliOptions = {
  csvPath: string
  organizationId: string
  server?: string
  serverId?: string
  client?: string
  clientId?: string
  domain?: string
  domainId?: string
  dryRun: boolean
  skipExisting: boolean
}

type CsvRow = Record<string, string>

type ResolvedRow = {
  email: string
  displayName: string
  serverId: string
  domainId: string
  clientId?: string
  smtpUsername: string
  smtpPassword: string
  sendingLimits: {
    dailyLimit: number
    hourlyLimit: number
    minDelay: number
    maxDelay: number
  }
}

type ImportOutcome = {
  rowNumber: number
  email?: string
  status: 'created' | 'skipped' | 'failed' | 'dry-run'
  detail: string
  provisioning?: InboxProvisioningResult
}

function usage() {
  console.error(
    [
      'Usage:',
      '  pnpm --filter backend cli:import-inboxes -- --organization-id <orgId> --csv <path> [--server-id <id>|--server <name>] [--client-id <id>|--client <name>] [--domain-id <id>|--domain <name>] [--skip-existing] [--dry-run]',
      '',
      'Supported CSV columns:',
      '  email | localPart, displayName | name, domain | domainId, server | serverId, client | clientSlug | clientId, smtpUsername | username, smtpPassword | password, dailyLimit, hourlyLimit, minDelay, maxDelay',
    ].join('\n'),
  )
}

function parseArgs(argv: string[]): CliOptions {
  const options: Partial<CliOptions> = {
    dryRun: false,
    skipExisting: false,
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    switch (arg) {
      case '--csv':
        options.csvPath = argv[++i]
        break
      case '--organization-id':
        options.organizationId = argv[++i]
        break
      case '--server':
        options.server = argv[++i]
        break
      case '--server-id':
        options.serverId = argv[++i]
        break
      case '--client':
        options.client = argv[++i]
        break
      case '--client-id':
        options.clientId = argv[++i]
        break
      case '--domain':
        options.domain = argv[++i]
        break
      case '--domain-id':
        options.domainId = argv[++i]
        break
      case '--dry-run':
        options.dryRun = true
        break
      case '--skip-existing':
        options.skipExisting = true
        break
      case '--help':
      case '-h':
        usage()
        process.exit(0)
      default:
        throw new Error(`Unknown argument: ${arg}`)
    }
  }

  if (!options.csvPath || !options.organizationId) {
    usage()
    throw new Error('Both --csv and --organization-id are required')
  }

  return options as CliOptions
}

function normalizeKey(key: string): string {
  return key.replace(/[^a-z0-9]/gi, '').toLowerCase()
}

function normalizeRow(row: Record<string, unknown>): CsvRow {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      normalizeKey(key),
      String(value ?? '').trim(),
    ]),
  )
}

function pickField(row: CsvRow, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = row[normalizeKey(key)]
    if (value) return value
  }
  return undefined
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback
  const parsed = Number.parseInt(value, 10)
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`Invalid numeric value: ${value}`)
  }
  return parsed
}

function parseSmtpConfig(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null
  if (typeof raw === 'string') {
    return JSON.parse(raw) as Record<string, unknown>
  }
  if (typeof raw === 'object') {
    return raw as Record<string, unknown>
  }
  return null
}

function buildEmail(
  localPart: string | undefined,
  domainName: string | undefined,
) {
  if (!localPart || !domainName) return undefined
  return `${localPart}@${domainName}`.toLowerCase()
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const csvPath = path.resolve(process.cwd(), options.csvPath)

  const [servers, domains, clients] = await Promise.all([
    serverRepository.findAll(options.organizationId),
    domainRepository.findAll(options.organizationId),
    clientRepository.findAll(options.organizationId),
  ])

  const serverById = new Map(servers.map((server) => [server.id, server]))
  const domainById = new Map(domains.map((domain) => [domain.id, domain]))
  const clientById = new Map(clients.map((client) => [client.id, client]))

  const resolveServer = (ref?: string) => {
    if (!ref) return undefined
    const normalized = ref.trim().toLowerCase()
    const matches = servers.filter(
      (server) =>
        server.id === ref ||
        server.name.toLowerCase() === normalized ||
        server.hostname.toLowerCase() === normalized ||
        server.ipAddress.toLowerCase() === normalized,
    )

    if (matches.length > 1) {
      throw new Error(`Server reference is ambiguous: ${ref}`)
    }

    return matches[0]
  }

  const resolveDomain = (ref?: string) => {
    if (!ref) return undefined
    const normalized = ref.trim().toLowerCase()
    const exact = domainById.get(ref)
    if (exact) return exact
    return domains.find((domain) => domain.name.toLowerCase() === normalized)
  }

  const resolveClient = (ref?: string) => {
    if (!ref) return undefined
    const normalized = ref.trim().toLowerCase()
    const matches = clients.filter(
      (client) =>
        client.id === ref ||
        client.slug === normalized ||
        client.name.toLowerCase() === normalized,
    )

    if (matches.length > 1) {
      throw new Error(`Client reference is ambiguous: ${ref}`)
    }

    return matches[0]
  }

  const defaultServer =
    serverById.get(options.serverId ?? '') ?? resolveServer(options.server)
  const defaultClient =
    clientById.get(options.clientId ?? '') ?? resolveClient(options.client)
  const defaultDomain =
    domainById.get(options.domainId ?? '') ?? resolveDomain(options.domain)

  if (options.serverId && !defaultServer) {
    throw new Error(`Server not found for --server-id ${options.serverId}`)
  }

  if (options.domainId && !defaultDomain) {
    throw new Error(`Domain not found for --domain-id ${options.domainId}`)
  }

  if (options.clientId && !defaultClient) {
    throw new Error(`Client not found for --client-id ${options.clientId}`)
  }

  if (
    defaultServer &&
    defaultDomain &&
    defaultDomain.serverId !== defaultServer.id
  ) {
    throw new Error(
      `Default domain ${defaultDomain.name} does not belong to server ${defaultServer.name}`,
    )
  }

  const fileContent = await fs.readFile(csvPath, 'utf8')
  const parsedRows = parse(fileContent, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  }) as Record<string, unknown>[]

  if (parsedRows.length === 0) {
    throw new Error('CSV has no data rows')
  }

  const outcomes: ImportOutcome[] = []

  const resolveRow = async (row: CsvRow): Promise<ResolvedRow> => {
    const rowEmail = pickField(row, ['email', 'emailAddress'])
    const rowLocalPart = pickField(row, ['localPart', 'mailbox', 'alias'])
    const rowDomainRef =
      pickField(row, ['domainId', 'domain', 'domainName']) ??
      rowEmail?.split('@')[1] ??
      defaultDomain?.name

    const domain = resolveDomain(rowDomainRef)
    if (!domain) {
      throw new Error(
        `Domain not found for reference ${rowDomainRef ?? '(missing)'}`,
      )
    }

    const rowServerRef =
      pickField(row, ['serverId', 'server', 'serverHostname', 'hostname']) ??
      defaultServer?.id
    const server =
      (rowServerRef ? resolveServer(rowServerRef) : undefined) ??
      serverById.get(domain.serverId)

    if (!server) {
      throw new Error(
        `Server not found for reference ${rowServerRef ?? '(missing)'}`,
      )
    }

    if (domain.serverId !== server.id) {
      throw new Error(
        `Domain ${domain.name} belongs to a different server than ${server.name}`,
      )
    }

    const email =
      rowEmail?.toLowerCase() ?? buildEmail(rowLocalPart, domain.name)
    if (!email) {
      throw new Error('Row must include email or localPart')
    }

    const [localPart, emailDomain] = email.split('@')
    if (!localPart || !emailDomain) {
      throw new Error(`Invalid email: ${email}`)
    }

    if (emailDomain.toLowerCase() !== domain.name.toLowerCase()) {
      throw new Error(
        `Email domain ${emailDomain} does not match resolved domain ${domain.name}`,
      )
    }

    const displayName =
      pickField(row, ['displayName', 'name', 'fullName']) ?? localPart
    const rowClientRef =
      pickField(row, ['clientId', 'client', 'clientSlug']) ??
      defaultClient?.id ??
      (domain as { clientId?: string | null }).clientId ??
      (server as { clientId?: string | null }).clientId ??
      undefined
    const client = rowClientRef ? resolveClient(rowClientRef) : undefined

    if (rowClientRef && !client) {
      throw new Error(`Client not found for reference ${rowClientRef}`)
    }

    const smtpConfig = parseSmtpConfig(server.smtpConfig)
    const smtpUsername =
      pickField(row, ['smtpUsername', 'username']) ??
      String(smtpConfig?.username ?? smtpConfig?.user ?? '').trim()
    const smtpPassword =
      pickField(row, ['smtpPassword', 'password']) ??
      String(smtpConfig?.password ?? smtpConfig?.pass ?? '').trim()

    if (!smtpUsername || !smtpPassword) {
      throw new Error(
        `Missing SMTP credentials for ${email}. Supply them in the CSV or on the server record.`,
      )
    }

    return {
      email,
      displayName,
      serverId: server.id,
      domainId: domain.id,
      clientId: client?.id,
      smtpUsername,
      smtpPassword,
      sendingLimits: {
        dailyLimit: parsePositiveInt(pickField(row, ['dailyLimit']), 100),
        hourlyLimit: parsePositiveInt(pickField(row, ['hourlyLimit']), 20),
        minDelay: parsePositiveInt(pickField(row, ['minDelay']), 60),
        maxDelay: parsePositiveInt(pickField(row, ['maxDelay']), 180),
      },
    }
  }

  console.log(
    `Importing ${parsedRows.length} inbox row(s) for organization ${options.organizationId}${options.dryRun ? ' [dry-run]' : ''}`,
  )

  for (const [index, rawRow] of parsedRows.entries()) {
    const rowNumber = index + 2

    try {
      const row = normalizeRow(rawRow)
      const resolved = await resolveRow(row)
      const existing = await inboxRepository.findByEmail(
        options.organizationId,
        resolved.email,
      )

      if (existing) {
        if (options.skipExisting) {
          outcomes.push({
            rowNumber,
            email: resolved.email,
            status: 'skipped',
            detail: `Inbox already exists (${existing.id})`,
          })
          console.log(
            `[row ${rowNumber}] skipped ${resolved.email}: already exists`,
          )
          continue
        }

        throw new Error(`Inbox already exists (${existing.id})`)
      }

      if (options.dryRun) {
        outcomes.push({
          rowNumber,
          email: resolved.email,
          status: 'dry-run',
          detail: `Would create on server ${resolved.serverId} / domain ${resolved.domainId}`,
        })
        console.log(`[row ${rowNumber}] dry-run ${resolved.email}`)
        continue
      }

      const result = await createInboxWithProvisioning({
        organizationId: options.organizationId,
        serverId: resolved.serverId,
        domainId: resolved.domainId,
        clientId: resolved.clientId,
        email: resolved.email,
        displayName: resolved.displayName,
        smtpCredentials: {
          username: resolved.smtpUsername,
          password: resolved.smtpPassword,
        },
        sendingLimits: resolved.sendingLimits,
      })

      outcomes.push({
        rowNumber,
        email: resolved.email,
        status: 'created',
        detail: `Inbox ${result.inbox.id} created`,
        provisioning: result.provisioning,
      })

      const suffix =
        result.provisioning.success && result.provisioning.source
          ? ` (${result.provisioning.source})`
          : result.provisioning.error
            ? ` [warning: ${result.provisioning.error}]`
            : ''
      console.log(`[row ${rowNumber}] created ${resolved.email}${suffix}`)
    } catch (error) {
      const detail =
        error instanceof Error ? error.message : 'Unknown import error'
      outcomes.push({ rowNumber, status: 'failed', detail })
      console.error(`[row ${rowNumber}] failed: ${detail}`)
    }
  }

  const created = outcomes.filter((item) => item.status === 'created').length
  const skipped = outcomes.filter((item) => item.status === 'skipped').length
  const failed = outcomes.filter((item) => item.status === 'failed').length
  const dryRun = outcomes.filter((item) => item.status === 'dry-run').length
  const provisioningWarnings = outcomes.filter(
    (item) => item.provisioning && !item.provisioning.success,
  ).length

  console.log(
    [
      '',
      'Summary:',
      `  created: ${created}`,
      `  skipped: ${skipped}`,
      `  dry-run: ${dryRun}`,
      `  failed: ${failed}`,
      `  provisioning warnings: ${provisioningWarnings}`,
    ].join('\n'),
  )

  if (failed > 0 || provisioningWarnings > 0) {
    process.exitCode = 1
  }
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await db.destroy()
  })

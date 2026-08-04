import '@/lib/load-env'
import { config } from '@/config'
import * as clientRepository from '@/repositories/client.repository'
import * as infrastructureService from '@/services/infrastructure.service'
import { shutdownCli } from './shutdown'
import { ProvisionContaboMailServerRequestSchema } from '@shared/types/src/requests/infrastructure'
import type {
  ContaboContractPeriod,
  ContaboMailServerProduct,
  ContaboRegion,
} from '@shared/types'

/**
 * Operator CLI for the Contabo mail server flow.
 *
 * Contabo instances are PREPAID AND NON-REFUNDABLE, which is why this script
 * exists at all: `preflight` runs every check a real launch runs, against the
 * live API, without spending anything. Run it until it is clean before ever
 * running `launch`.
 *
 *   preflight  read-only; reserves nothing, queues nothing, buys nothing
 *   launch     BUYS AN INSTANCE. Requires --yes-purchase.
 *   reinstall  free retry of a failed job, by reinstalling its paid instance
 *   job        print a provisioning job's status and result
 *
 * `launch` and `reinstall` only ENQUEUE work — the purchase is performed by the
 * ProvisioningWorker running inside the backend process, so `pnpm dev` (or a
 * deployed backend) must be up or the job will sit queued. This script must
 * never call the worker body itself: with the queue also running the job would
 * execute twice and buy two instances.
 */

type Command = 'preflight' | 'launch' | 'reinstall' | 'job'

function getArg(name: string) {
  const index = process.argv.findIndex((arg) => arg === `--${name}`)
  if (index < 0) return undefined
  return process.argv[index + 1]
}

function hasFlag(name: string) {
  return process.argv.includes(`--${name}`)
}

function requireArg(name: string) {
  const value = getArg(name)
  if (!value) {
    throw new Error(`--${name} is required`)
  }
  return value
}

const print = (value: unknown) => console.log(JSON.stringify(value, null, 2))

/** Shared launch settings, so preflight validates exactly what launch will use. */
function readSettingsArgs() {
  const sshKeyIds = (getArg('ssh-key-ids') ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)

  const periodArg = getArg('period')
  const period = periodArg ? Number(periodArg) : undefined

  return {
    productId: getArg('product-id') as ContaboMailServerProduct | undefined,
    region: getArg('region') as ContaboRegion | undefined,
    imageId: getArg('image-id'),
    period: period as ContaboContractPeriod | undefined,
    sshKeyIds,
    provisionNameservers: hasFlag('provision-nameservers'),
  }
}

/**
 * Warns when the script is aimed at the local mock. Harmless for `preflight`,
 * but it means `launch` proves nothing about the real account.
 */
function describeTarget() {
  const apiBaseUrl = config.infrastructureProviders.contabo.apiBaseUrl
  const isLive = apiBaseUrl.includes('api.contabo.com')
  return { apiBaseUrl, isLive, target: isLive ? 'LIVE' : 'mock/other' }
}

async function runPreflight() {
  const organizationId = requireArg('organization-id')
  const target = describeTarget()

  const report = await infrastructureService.checkContaboMailServerPreflight({
    organizationId,
    providerId: getArg('provider-id'),
    hostname: getArg('hostname'),
    ...readSettingsArgs(),
  })

  const notes: string[] = []
  if (!report.hostnameChecked) {
    notes.push(
      'Hostname uniqueness was not checked — pass --hostname to include it. It is omitted by default because allocating a hostname reserves it.',
    )
  }
  notes.push(
    'userData size and the real status lifecycle cannot be verified before a purchase.',
  )
  if (!target.isLive) {
    notes.push(
      `CONTABO_API_BASE_URL is ${target.apiBaseUrl}, not the live API — this validates the mock, not your Contabo account.`,
    )
  }

  print({ command: 'preflight', target, report, notes })
}

async function runLaunch() {
  const organizationId = requireArg('organization-id')
  const clientId = requireArg('client-id')
  const settings = readSettingsArgs()
  const target = describeTarget()

  // Deliberately explicit and separate from the schema's acknowledgePurchase:
  // this guards against a shell-history re-run buying a second instance.
  if (!hasFlag('yes-purchase')) {
    throw new Error(
      `Refusing to launch without --yes-purchase. This PURCHASES a Contabo instance prepaid for ${
        settings.period ?? config.infrastructureProviders.contabo.defaultPeriod
      } month(s); it is not refundable and cancelling only stops billing at the end of the term. Run "preflight" first.`,
    )
  }

  const client = await clientRepository.findById(organizationId, clientId)
  if (!client) {
    throw new Error('Client not found for live launch')
  }

  // Parsed through the same schema the HTTP route uses, so the CLI cannot get
  // past validation the API would have rejected — and picks up the same
  // defaults for period, sshKeyIds and provisionNameservers.
  const request = ProvisionContaboMailServerRequestSchema.parse({
    organizationId,
    clientId,
    providerId: getArg('provider-id'),
    name: getArg('name'),
    hostname: getArg('hostname'),
    nameserverLabel: getArg('label'),
    ...settings,
    acknowledgePurchase: true,
  })

  const result = await infrastructureService.provisionContaboMailServer(request)

  print({
    command: 'launch',
    target,
    client: { id: client.id, name: client.name, slug: client.slug },
    result,
    next: `The instance is bought by the ProvisioningWorker, not by this script — the backend must be running. Watch it with: pnpm --filter backend exec tsx cli/live-contabo-provision.ts job --organization-id ${organizationId} --job-id ${result.job.id}`,
  })
}

async function runReinstall() {
  const organizationId = requireArg('organization-id')
  const jobId = requireArg('job-id')

  if (!hasFlag('yes-data-loss')) {
    throw new Error(
      'Refusing to reinstall without --yes-data-loss. Reinstalling erases everything on the instance. It does not cost anything — the instance is already paid for.',
    )
  }

  const result = await infrastructureService.reinstallContaboMailServer({
    organizationId,
    jobId,
    acknowledgeDataLoss: true,
  })

  print({ command: 'reinstall', target: describeTarget(), result })
}

async function runJob() {
  const organizationId = requireArg('organization-id')
  const jobId = requireArg('job-id')

  const job = await infrastructureService.getProvisioningJob(
    organizationId,
    jobId,
  )
  if (!job) {
    throw new Error(`Provisioning job ${jobId} not found`)
  }

  print({ command: 'job', job })
}

async function main() {
  const command = (process.argv[2] ?? 'preflight') as Command

  switch (command) {
    case 'preflight':
      return runPreflight()
    case 'launch':
      return runLaunch()
    case 'reinstall':
      return runReinstall()
    case 'job':
      return runJob()
    default:
      throw new Error(
        `Unsupported command: ${command}. Expected preflight | launch | reinstall | job`,
      )
  }
}

main()
  .then(() => shutdownCli(0))
  .catch((error) => {
    console.error(error)
    return shutdownCli(1)
  })

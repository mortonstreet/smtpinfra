/**
 * The programmatic surface: spin up a mail server, launch a Smartlead campaign.
 *
 * Every function here takes its collaborators as an argument instead of
 * importing them. That is the whole of the dependency injection — no container,
 * no decorators, nothing to register. It is the difference between code that
 * can only be run against production and code that can be run in a test.
 *
 * The rest of `services/` imports `db` from `@/lib/db` at module scope, which
 * is why `test/rotation-steps.test.ts` reimplements the packing logic rather
 * than importing it: there is no way to reach the decision without dragging a
 * database, an SSH connection and two HTTP APIs along with it. Everything in
 * this file is reachable from a test with a plain object.
 */

import type { HetznerClient } from '@/integrations/hetzner.integration'
import type {
  SmartleadClient,
  SmartleadLead,
  SmartleadSequenceStep,
} from '@/integrations/smartlead.integration'
import type {
  DomainRegistrationDeps,
  RiskLevel,
  StoredRegistration,
} from './domain-registration.service'
import {
  getRegistrationSummary as registrationSummary,
  listRegistrations as listRegistrationRows,
  syncRegistrations as runRegistrationSync,
} from './domain-registration.service'

// ============================================
// Ports
// ============================================

/**
 * The narrow slice of persistence this surface needs.
 *
 * Deliberately not the Kysely instance. A port the size of the need is what
 * lets a test supply an object literal instead of a database, and it documents
 * the blast radius: these five queries are the only way the public API touches
 * storage.
 */
export interface PublicApiStore {
  getSmartleadApiKey(organizationId: string): Promise<string | null>
  getHetznerApiKey(organizationId: string): Promise<string | null>
  /**
   * Inboxes safe to send from, with the ones whose domain currently fails
   * every auth check excluded. See `listSendableInboxes` in the default store
   * for why that exclusion is the point rather than a nicety.
   */
  listSendableInboxes(organizationId: string): Promise<SendableInbox[]>
  /** Inboxes excluded by the above, so the caller can be told what was dropped. */
  listUnsendableInboxes(organizationId: string): Promise<UnsendableInbox[]>
  recordProvisionedServer(input: RecordServerInput): Promise<{ id: string }>
}

export interface SendableInbox {
  id: string
  email: string
  domain: string
}

export interface UnsendableInbox {
  email: string
  domain: string
  reason: string
}

export interface RecordServerInput {
  organizationId: string
  name: string
  hostname: string
  ipAddress: string
  provider: string
  role: string
  providerServerId: number
}

export interface Clock {
  now(): Date
}

export interface Log {
  info(obj: unknown, msg?: string): void
  warn(obj: unknown, msg?: string): void
  error(obj: unknown, msg?: string): void
}

/**
 * Everything the public API reaches outside itself.
 *
 * `hetzner` and `smartlead` are built per-organization from that org's stored
 * key, so they are supplied as factories rather than instances — a request for
 * org A must never be served by a client holding org B's credentials.
 */
export interface PublicApiDeps {
  store: PublicApiStore
  hetznerFor(apiKey: string): HetznerClient
  smartleadFor(apiKey: string): SmartleadClient
  /**
   * Registrar deps are built per organization from that org's stored registrar
   * credentials, and building them can fail when none are configured — hence a
   * factory returning a promise rather than an instance.
   */
  registrationsFor(organizationId: string): Promise<DomainRegistrationDeps>
  clock: Clock
  log: Log
}

export class PublicApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message)
    this.name = 'PublicApiError'
  }
}

// ============================================
// Server provisioning
// ============================================

export interface ProvisionServerInput {
  organizationId: string
  name: string
  serverType?: string
  location?: string
  image?: string
  sshKeyIds?: Array<string | number>
  /** 'mail' or 'dns'. Kept explicit so a DNS host is never treated as a sender. */
  role?: string
}

export interface ProvisionServerResult {
  serverId: string
  providerServerId: number
  name: string
  ipAddress: string
  status: string
}

/**
 * Create a server at the provider and record it.
 *
 * `cpx12` is the default because it is the cheapest type this account can
 * actually build — the price list and the `available` array both advertise
 * types that the API then refuses, and ARM/CAX is refused account-wide.
 */
export async function provisionServer(
  deps: PublicApiDeps,
  input: ProvisionServerInput,
): Promise<ProvisionServerResult> {
  const apiKey = await deps.store.getHetznerApiKey(input.organizationId)
  if (!apiKey) {
    throw new PublicApiError(
      'No Hetzner API key configured for this organization',
      400,
      'PROVIDER_NOT_CONFIGURED',
    )
  }

  const hetzner = deps.hetznerFor(apiKey)

  const created = await hetzner.createServer({
    name: input.name,
    server_type: input.serverType ?? 'cpx12',
    location: input.location ?? 'ash',
    image: input.image ?? 'ubuntu-24.04',
    ssh_keys: input.sshKeyIds,
    start_after_create: true,
  } as Parameters<HetznerClient['createServer']>[0])

  const server = created.server
  const ipAddress = server?.public_net?.ipv4?.ip ?? ''

  if (!server?.id) {
    throw new PublicApiError(
      'Provider did not return a server id',
      502,
      'PROVIDER_BAD_RESPONSE',
    )
  }

  const recorded = await deps.store.recordProvisionedServer({
    organizationId: input.organizationId,
    name: input.name,
    hostname: server.name ?? input.name,
    ipAddress,
    provider: 'hetzner',
    role: input.role ?? 'mail',
    providerServerId: server.id,
  })

  deps.log.info(
    { serverId: recorded.id, providerServerId: server.id, ipAddress },
    'public-api: server provisioned',
  )

  return {
    serverId: recorded.id,
    providerServerId: server.id,
    name: input.name,
    ipAddress,
    status: server.status ?? 'initializing',
  }
}

// ============================================
// Campaign launch
// ============================================

export interface LaunchCampaignInput {
  organizationId: string
  name: string
  sequences: SmartleadSequenceStep[]
  leads: SmartleadLead[]
  /** Restrict to these inbox addresses. Omitted means every sendable inbox. */
  inboxEmails?: string[]
  dailySendingLimit?: number
  timezone?: string
  /** Leave false to stage the campaign without sending. */
  start?: boolean
}

export interface LaunchCampaignResult {
  campaignId: number
  assignedInboxes: string[]
  skippedInboxes: UnsendableInbox[]
  leadCount: number
  started: boolean
}

/**
 * Create a campaign, attach its sequences, inboxes and leads, and optionally
 * start it.
 *
 * The inbox selection is the part that matters. On 2026-09-10 thirteen sending
 * domains lapsed at the registrar and went to `clientHold`, which removes them
 * from DNS outright — no MX, no SPF, no DKIM. Fifty-two mailboxes kept looking
 * `active` in our own table the whole time, because nothing about an expired
 * registration changes a row we wrote months earlier. A campaign launched
 * through this function must not be able to send from those, so the sendable
 * set is resolved from current auth-check results rather than from
 * `inbox.status`, and whatever gets dropped is returned to the caller instead
 * of being silently omitted.
 */
export async function launchCampaign(
  deps: PublicApiDeps,
  input: LaunchCampaignInput,
): Promise<LaunchCampaignResult> {
  if (!input.sequences.length) {
    throw new PublicApiError(
      'A campaign needs at least one sequence step',
      400,
      'NO_SEQUENCES',
    )
  }

  const apiKey = await deps.store.getSmartleadApiKey(input.organizationId)
  if (!apiKey) {
    throw new PublicApiError(
      'No Smartlead API key configured for this organization',
      400,
      'SMARTLEAD_NOT_CONFIGURED',
    )
  }

  const smartlead = deps.smartleadFor(apiKey)

  // Fail on a dead key here, where the message can say so, rather than three
  // calls later with a half-built campaign left behind in Smartlead.
  const verified = await smartlead.verifyApiKey()
  if (!verified.valid) {
    throw new PublicApiError(
      `Smartlead rejected the stored API key: ${verified.message}`,
      502,
      'SMARTLEAD_KEY_INVALID',
    )
  }

  const sendable = await deps.store.listSendableInboxes(input.organizationId)
  const skipped = await deps.store.listUnsendableInboxes(input.organizationId)

  const requested = input.inboxEmails?.map((e) => e.trim().toLowerCase())
  const selected = requested
    ? sendable.filter((i) => requested.includes(i.email.toLowerCase()))
    : sendable

  if (!selected.length) {
    throw new PublicApiError(
      requested
        ? 'None of the requested inboxes are currently sendable'
        : 'No sendable inboxes for this organization',
      400,
      'NO_SENDABLE_INBOXES',
    )
  }

  // Smartlead identifies accounts by its own numeric id, so the addresses have
  // to be resolved against its account list before anything can be assigned.
  const accounts = await smartlead.listAllEmailAccounts()
  const idByAddress = new Map(
    accounts
      .filter((a) => a.from_email)
      .map((a) => [a.from_email.trim().toLowerCase(), a.id] as const),
  )

  const assigned: string[] = []
  const accountIds: number[] = []
  const notInSmartlead: UnsendableInbox[] = []

  for (const inbox of selected) {
    const id = idByAddress.get(inbox.email.toLowerCase())
    if (id === undefined) {
      notInSmartlead.push({
        email: inbox.email,
        domain: inbox.domain,
        reason: 'not registered in Smartlead',
      })
      continue
    }
    accountIds.push(id)
    assigned.push(inbox.email)
  }

  if (!accountIds.length) {
    throw new PublicApiError(
      'None of the sendable inboxes are registered in Smartlead',
      400,
      'NO_SMARTLEAD_ACCOUNTS',
    )
  }

  const campaignId = await smartlead.createCampaign({
    name: input.name,
    dailySendingLimit: input.dailySendingLimit,
    timezone: input.timezone,
  })

  await smartlead.saveCampaignSequences(campaignId, input.sequences)
  await smartlead.assignEmailAccountsToCampaign(campaignId, accountIds)

  if (input.leads.length) {
    await smartlead.addLeadsToCampaign(campaignId, input.leads)
  }

  if (input.start) {
    await smartlead.startCampaign(campaignId)
  }

  deps.log.info(
    {
      campaignId,
      assigned: assigned.length,
      skipped: skipped.length + notInSmartlead.length,
      leads: input.leads.length,
      started: Boolean(input.start),
    },
    'public-api: campaign launched',
  )

  return {
    campaignId,
    assignedInboxes: assigned,
    skippedInboxes: [...skipped, ...notInSmartlead],
    leadCount: input.leads.length,
    started: Boolean(input.start),
  }
}

export async function setCampaignStatus(
  deps: PublicApiDeps,
  organizationId: string,
  campaignId: number,
  status: 'start' | 'pause' | 'stop',
): Promise<{ campaignId: number; status: string }> {
  const apiKey = await deps.store.getSmartleadApiKey(organizationId)
  if (!apiKey) {
    throw new PublicApiError(
      'No Smartlead API key configured for this organization',
      400,
      'SMARTLEAD_NOT_CONFIGURED',
    )
  }

  const smartlead = deps.smartleadFor(apiKey)

  if (status === 'start') await smartlead.startCampaign(campaignId)
  else if (status === 'pause') await smartlead.pauseCampaign(campaignId)
  else await smartlead.stopCampaign(campaignId)

  return { campaignId, status }
}

export async function getCampaignStats(
  deps: PublicApiDeps,
  organizationId: string,
  campaignId: number,
) {
  const apiKey = await deps.store.getSmartleadApiKey(organizationId)
  if (!apiKey) {
    throw new PublicApiError(
      'No Smartlead API key configured for this organization',
      400,
      'SMARTLEAD_NOT_CONFIGURED',
    )
  }
  return deps.smartleadFor(apiKey).getCampaignStats(campaignId)
}

// ============================================
// Domain registrations
// ============================================

export async function listDomainRegistrations(
  deps: PublicApiDeps,
  organizationId: string,
  filters: {
    riskLevels?: RiskLevel[]
    registrar?: string
    /** Omitted returns everything, including parked names. */
    inScope?: boolean
  } = {},
): Promise<StoredRegistration[]> {
  const registrationDeps = await deps.registrationsFor(organizationId)
  return listRegistrationRows(registrationDeps, organizationId, filters)
}

export async function getDomainRegistrationSummary(
  deps: PublicApiDeps,
  organizationId: string,
) {
  const registrationDeps = await deps.registrationsFor(organizationId)
  return registrationSummary(registrationDeps, organizationId)
}

/**
 * Pull fresh registrar state on demand.
 *
 * Alerting is on by default even here: a caller syncing by hand is exactly when
 * a lapsed domain should be filed, not quietly returned in a response body that
 * may never be read.
 */
export async function syncDomainRegistrations(
  deps: PublicApiDeps,
  organizationId: string,
  options: { raiseAlerts?: boolean } = {},
) {
  let registrationDeps: DomainRegistrationDeps
  try {
    registrationDeps = await deps.registrationsFor(organizationId)
  } catch (error) {
    throw new PublicApiError(
      error instanceof Error ? error.message : 'Registrar is not configured',
      400,
      'REGISTRAR_NOT_CONFIGURED',
    )
  }
  return runRegistrationSync(registrationDeps, organizationId, options)
}

import { db } from '@/lib/db'
import { sql } from 'kysely'
import { randomBytes } from 'node:crypto'
import logger from '@/lib/logger'
import * as smartlead from '@/integrations/smartlead.integration'
import { provisionDomain } from '@/services/dns-provision.service'
import { provisionMailbox } from '@/services/provision.service'
import { runMailServerPreflight } from '@/services/mail-server-preflight.service'
import { encryptInboxCredentials } from '@/lib/inbox-credentials'
import { getBounceAttribution } from '@/services/bounce-attribution.service'
import * as hetzner from '@/integrations/hetzner.integration'
import * as infrastructureService from '@/services/infrastructure.service'
import * as settingsService from '@/services/settings.service'
import { decryptSecret } from '@/lib/secrets'

/**
 * The half of a rotation that moves live mail.
 *
 * Split out from `rotation.service` so the state machine stays readable: that
 * file decides *what runs when and whether it can be undone*, this one decides
 * *what each step actually does*.
 *
 * One rule shapes nearly everything here: **authentication moves before
 * traffic, and traffic moves before anything is destroyed.** A domain can
 * safely carry the new server's DKIM key and an SPF that authorizes both IPs
 * while its MX still points at the old server — none of that changes delivery.
 * Only the MX flip does, and only the retire deletes. So the steps are ordered
 * to put every reversible action first and leave the plan abandonable for as
 * long as possible.
 */

export interface RotationContext {
  planId: string
  organizationId: string
  sourceServerId: string | null
  targetServerIds: string[]
  constraints: {
    maxMailboxesPerIp: number
    maxDomainsPerIp: number
    warmupBounceCeilingPct: number
    drainDays: number
  }
  assignment: RotationAssignment
}

export interface RotationAssignment {
  /** domainId -> target serverId. Domains are never split across servers. */
  domains?: Record<string, string>
  /**
   * Per-mailbox provisioning state, keyed by inbox id.
   *
   * `credentials` is the new mailbox's password, encrypted with the same
   * helper the live `inbox.smtpCredentials` uses. It lives on the plan rather
   * than on the inbox row because the inbox row still describes the *old*
   * mailbox until `repoint` runs — writing it there early would leave the row
   * describing a mailbox on one host with the password of a mailbox on
   * another.
   */
  mailboxes?: Record<
    string,
    {
      serverId: string
      email: string
      provisionedAt: string
      credentials: unknown
    }
  >
  /** ISO timestamp after which `retire` is permitted. */
  drainUntil?: string
  /** Warmup ramp state, keyed by inbox id. */
  warm?: Record<string, { dailyLimit: number; rampedAt: string }>
}

type StepOutput = Record<string, unknown>

/**
 * Marker a step returns when it did useful work but is not finished.
 *
 * `warm` is the case this exists for. It ramps the send ceiling once per day
 * over several days, but the state machine marks a completed step complete and
 * never runs it again — so without this the ramp would stop at the first rung
 * and the estate would sit at 5 messages a day per mailbox indefinitely,
 * looking like a successful rotation.
 *
 * A step returning this stays `pending` and the run stops, so the next
 * invocation picks it up again.
 */
export const REPEAT_STEP = '__repeatStep' as const

export const shouldRepeatStep = (output: unknown): boolean =>
  Boolean((output as Record<string, unknown> | null)?.[REPEAT_STEP])

const saveAssignment = async (
  planId: string,
  assignment: RotationAssignment,
) => {
  await db
    .updateTable('rotation_plan')
    .set({ assignment, updatedAt: new Date() })
    .where('id', '=', planId)
    .execute()
}

/**
 * Persist one mailbox without rewriting the whole assignment.
 *
 * saveAssignment serialises the entire object, which for this step means a
 * JSON blob holding every mailbox created so far with its encrypted
 * credentials. Writing that after each of 360 mailboxes moves O(n²) bytes and
 * grows heavier exactly as the run goes on — against a pooler across the
 * internet, which is where "Connection terminated due to connection timeout"
 * came from.
 *
 * jsonb_set touches one key, so the write stays the same small size at mailbox
 * 1 and mailbox 360. The per-mailbox durability that matters is unchanged: a
 * created mailbox is still recorded before the next one starts.
 */
const saveMailboxRecord = async (
  planId: string,
  inboxId: string,
  record: NonNullable<RotationAssignment['mailboxes']>[string],
) => {
  await withDbRetry(() =>
    sql`
      update "rotation_plan"
      set "assignment" = jsonb_set(
            jsonb_set(
              coalesce("assignment", '{}'::jsonb),
              '{mailboxes}',
              coalesce("assignment"->'mailboxes', '{}'::jsonb),
              true
            ),
            ${sql.raw(`'{mailboxes,${inboxId.replace(/"/g, '')}}'`)},
            ${JSON.stringify(record)}::jsonb,
            true
          ),
          "updatedAt" = now()
      where "id" = ${planId}
    `.execute(db),
  )
}

/**
 * Retry a database call through a transient connection fault.
 *
 * The pooler drops and refuses connections under a long run, and a step that
 * takes hours will meet that several times. Losing hundreds of completed
 * mailboxes because one write landed in the wrong second is not a useful
 * failure — and the retry is safe because every write here is idempotent.
 */
const withDbRetry = async <T>(run: () => Promise<T>): Promise<T> => {
  let lastError: unknown

  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      return await run()
    } catch (error) {
      lastError = error
      const message = String(error)
      const transient =
        message.includes('Connection terminated') ||
        message.includes('ECONNRESET') ||
        message.includes('connection timeout') ||
        message.includes('Connection is closed')

      if (!transient || attempt === 4) throw error

      logger.warn({ attempt, err: error }, 'Transient database fault; retrying')
      await new Promise((resolve) => setTimeout(resolve, attempt * 2000))
    }
  }

  throw lastError
}

/**
 * The source server id, or a clear failure.
 *
 * `sourceServerId` is nullable on the plan, and a null reaching a Kysely
 * `where(... '=', null)` compiles to `= NULL`, which matches no rows and
 * raises nothing. A split would then find zero domains and "succeed" having
 * placed nothing, and a retire would find zero stragglers and consider itself
 * clear to delete. Both failures are silent, so the null is caught here.
 */
const requireSource = (ctx: RotationContext): string => {
  if (!ctx.sourceServerId) {
    throw new Error('Rotation plan has no source server')
  }
  return ctx.sourceServerId
}

const targetServers = async (ctx: RotationContext) => {
  const servers = await db
    .selectFrom('server')
    .select(['id', 'hostname', 'ipAddress'])
    .where('id', 'in', ctx.targetServerIds)
    .orderBy('createdAt')
    .execute()

  if (servers.length === 0) {
    throw new Error('Rotation has no target servers')
  }
  return servers
}

/**
 * Decide which domain lands on which new server.
 *
 * Whole domains move together. Splitting one domain's mailboxes across two IPs
 * would have it sending from both, which doubles the reputation surface that
 * domain depends on and makes a per-IP problem look like a per-domain one in
 * every report — exactly the ambiguity the bounce attribution work existed to
 * remove.
 *
 * Deterministic: domains are packed in a fixed order, so re-running after a
 * failure produces the same layout rather than reshuffling mailboxes that were
 * already created.
 */
export const stepSplit = async (ctx: RotationContext): Promise<StepOutput> => {
  const sourceServerId = requireSource(ctx)
  const servers = await targetServers(ctx)

  // Domains whose registration has lapsed are excluded.
  //
  // A domain on registrar hold has no MX, SPF, DKIM or DMARC — nothing can
  // route mail to it and nothing it sends can authenticate. Migrating one moves
  // a mailbox that cannot work onto a fresh IP and spends that IP's first
  // impressions failing authentication, which is the opposite of what a
  // rotation is for. They rejoin the estate the moment they renew, because this
  // is recomputed from current state rather than stored.
  //
  // This plan was first split on 2026-09-17, three days before thirteen domains
  // lapsed. Re-running it unchanged would have migrated all thirteen.
  const allDomains = await db
    .selectFrom('domain as d')
    .leftJoin('domain_registration as dr', 'dr.domainId', 'd.id')
    .select(['d.id', 'd.name', 'dr.riskLevel'])
    .where('d.organizationId', '=', ctx.organizationId)
    .where('d.serverId', '=', sourceServerId)
    .orderBy('d.name')
    .execute()

  const excluded = allDomains.filter((d) => d.riskLevel === 'expired')
  const domains = allDomains.filter((d) => d.riskLevel !== 'expired')

  if (domains.length === 0) {
    throw new Error(
      'No deliverable domains found on the source server to split',
    )
  }

  // Only mailboxes that are actually sending.
  //
  // `inbox.status` is written at provisioning and was never revisited, so 360
  // rows read `active` while 205 were sending. Sizing the split on the stored
  // count would reserve capacity on the new IPs for 155 mailboxes that have not
  // sent in weeks, and the cap that protects those IPs is expressed in
  // mailboxes.
  const inboxCounts = await db
    .selectFrom('inbox')
    .select(['domainId', db.fn.countAll<string>().as('n')])
    .where('organizationId', '=', ctx.organizationId)
    .where('serverId', '=', sourceServerId)
    .where('status', '=', 'active')
    .groupBy('domainId')
    .execute()

  const countByDomain = new Map(
    inboxCounts.map((r) => [r.domainId, Number(r.n)]),
  )

  const { maxDomainsPerIp, maxMailboxesPerIp } = ctx.constraints
  const capacity = servers.map((s) => ({
    serverId: s.id,
    hostname: s.hostname,
    domains: 0,
    mailboxes: 0,
  }))

  const assignment: Record<string, string> = {}
  const perServer: Record<string, { domains: string[]; mailboxes: number }> =
    Object.fromEntries(
      servers.map((s) => [s.id, { domains: [], mailboxes: 0 }]),
    )

  // Largest domains first. Packing the big ones while every server is still
  // empty is what keeps a single 40-mailbox domain from being stranded after
  // the small ones have used up the headroom.
  const ordered = [...domains].sort((a, b) => {
    const diff = (countByDomain.get(b.id) ?? 0) - (countByDomain.get(a.id) ?? 0)
    return diff !== 0 ? diff : a.name.localeCompare(b.name)
  })

  for (const domain of ordered) {
    const size = countByDomain.get(domain.id) ?? 0

    const slot = capacity
      .filter(
        (c) =>
          c.domains < maxDomainsPerIp &&
          c.mailboxes + size <= maxMailboxesPerIp,
      )
      // Least loaded first, so the estate spreads instead of filling one IP.
      .sort((a, b) => a.mailboxes - b.mailboxes)[0]

    if (!slot) {
      throw new Error(
        `Cannot place ${domain.name} (${size} mailboxes): every target server is at its limit of ${maxDomainsPerIp} domains / ${maxMailboxesPerIp} mailboxes. Provision more servers or lower the estate size — concentrating them is what burned the last IP.`,
      )
    }

    slot.domains += 1
    slot.mailboxes += size
    assignment[domain.id] = slot.serverId
    perServer[slot.serverId].domains.push(domain.name)
    perServer[slot.serverId].mailboxes += size
  }

  ctx.assignment.domains = assignment
  await saveAssignment(ctx.planId, ctx.assignment)

  logger.info(
    { planId: ctx.planId, layout: perServer },
    'Rotation: split domains across target servers',
  )

  return {
    domainsPlaced: Object.keys(assignment).length,
    layout: perServer,
    // Recorded so the plan says what it left behind and why, rather than the
    // omission being visible only as a smaller number than last time.
    excludedDomains: excluded.map((d) => ({
      domain: d.name,
      reason: 'registration expired — the zone does not resolve',
    })),
  }
}

/**
 * Create the mailboxes on the new servers.
 *
 * Nothing about the live estate changes here. The old mailboxes keep running
 * and keep their credentials; these are new mailboxes at the same addresses on
 * different hosts, and no `inbox` row is repointed until `repoint`. That is
 * what makes this step — the slowest one, several hundred SSH round trips —
 * safe to abandon or re-run.
 *
 * New passwords are generated rather than copied: the old server's credentials
 * are stored for a host that is about to be destroyed, and reusing a secret
 * across a rotation that exists because the old host was compromised-adjacent
 * is a poor default.
 */
export const stepMailboxes = async (
  ctx: RotationContext,
): Promise<StepOutput> => {
  const sourceServerId = requireSource(ctx)
  const domainAssignment = ctx.assignment.domains
  if (!domainAssignment || Object.keys(domainAssignment).length === 0) {
    throw new Error('Cannot create mailboxes before the split step has run')
  }

  // Checked once, up front, because provisionMailbox returns null rather than
  // throwing when this is missing. Without the guard every one of the several
  // hundred mailboxes would be recorded as created while nothing was created
  // at all, and the failure would surface at cutover — after the MX had moved
  // to servers with no mailboxes on them.
  if (!process.env.SSH_PROVISION_PRIVATE_KEY) {
    throw new Error(
      'SSH_PROVISION_PRIVATE_KEY is not set. Mailbox provisioning would silently do nothing and report success.',
    )
  }

  // Only the mailboxes the split actually placed.
  //
  // `status = 'active'` mirrors the filter the split sized itself with; without
  // it this walks every row on the source host, including the 155 reconciled to
  // `paused` for not having sent in weeks, and recreates them on fresh IPs.
  const inboxes = await db
    .selectFrom('inbox')
    .select(['id', 'email', 'domainId'])
    .where('organizationId', '=', ctx.organizationId)
    .where('serverId', '=', sourceServerId)
    .where('status', '=', 'active')
    .orderBy('email')
    .execute()

  const done = { ...(ctx.assignment.mailboxes ?? {}) }
  let created = 0
  let skipped = 0
  let unassigned = 0
  const failures: { email: string; error: string }[] = []

  for (const inbox of inboxes) {
    if (done[inbox.id]) {
      skipped += 1
      continue
    }

    const serverId = domainAssignment[inbox.domainId]
    if (!serverId) {
      // Not a failure. The split deliberately leaves out domains whose
      // registration has lapsed, so a mailbox on one has nowhere to go and
      // nothing to do — its domain does not resolve. Counting it as a failure
      // failed the whole step on 46 mailboxes that were correctly excluded.
      unassigned += 1
      continue
    }

    // 24 bytes of base64url. Long enough that the mailbox password is not the
    // weak link, and safe to paste into a Dovecot command unquoted.
    const password = randomBytes(24).toString('base64url')

    try {
      await provisionMailbox(serverId, inbox.email, { password })
    } catch (error) {
      failures.push({ email: inbox.email, error: String(error).slice(0, 200) })
      continue
    }

    done[inbox.id] = {
      serverId,
      email: inbox.email,
      provisionedAt: new Date().toISOString(),
      credentials: encryptInboxCredentials({
        username: inbox.email,
        password,
      }),
    }
    created += 1
    ctx.assignment.mailboxes = done

    // Persisted after every single mailbox, not batched. A mailbox that exists
    // on the new server but whose password was never recorded cannot be
    // authenticated to, and on retry it is indistinguishable from one that was
    // never created.
    await saveMailboxRecord(ctx.planId, inbox.id, done[inbox.id])

    if (created % 25 === 0) {
      logger.info(
        { planId: ctx.planId, created, of: inboxes.length },
        'Rotation: mailbox creation progress',
      )
    }
  }

  ctx.assignment.mailboxes = done
  await saveAssignment(ctx.planId, ctx.assignment)

  if (failures.length > 0) {
    throw new Error(
      `Failed to create ${failures.length} of ${inboxes.length} mailboxes. First: ${failures[0].email} — ${failures[0].error}. Completed mailboxes are recorded, so a retry resumes rather than restarting.`,
    )
  }

  return {
    created,
    skipped,
    // Mailboxes on domains the split deliberately left out — expired
    // registrations. Reported so the number is visible rather than implied by
    // `created + skipped` not reaching `total`.
    unassigned,
    total: inboxes.length,
  }
}

/**
 * Publish everything except the records that carry mail.
 *
 * DKIM keys are generated on the new servers and published, SPF is widened to
 * authorize both the old and new IPs, and DMARC is set — while MX and A still
 * point at the old server. Delivery is unchanged at the end of this step.
 *
 * Widening SPF first is the part that matters. If SPF were swapped at cutover
 * instead, every message already in the old server's queue would fail SPF the
 * moment the record changed. Authorizing both means neither side is ever
 * unauthenticated, and the old IP is dropped later, at retire.
 */
export const stepDns = async (ctx: RotationContext): Promise<StepOutput> => {
  return publishDomainRecords(ctx, { publishTraffic: false })
}

/**
 * Move the mail. This is the irreversible one.
 *
 * Re-runs preflight immediately beforehand rather than trusting the earlier
 * result: hours of mailbox creation and DNS work sit between that check and
 * this moment, and pointing 90 domains at a server that has since stopped
 * listening is the single most expensive mistake available here.
 */
export const stepCutover = async (
  ctx: RotationContext,
): Promise<StepOutput> => {
  const servers = await targetServers(ctx)

  const preflight = await Promise.all(
    servers.map((s) => runMailServerPreflight(s.hostname, s.ipAddress)),
  )
  const failed = preflight.filter((r) => !r.passed)
  if (failed.length > 0) {
    throw new Error(
      `Refusing to cut over: preflight now fails on ${failed
        .map((f) => f.host)
        .join(', ')}. ${failed
        .flatMap((f) =>
          f.checks
            .filter((c) => !c.passed && c.blocking)
            .map((c) => `${c.id} (${c.observed})`),
        )
        .join('; ')}`,
    )
  }

  const result = await publishDomainRecords(ctx, { publishTraffic: true })

  await db
    .updateTable('server')
    .set({ status: 'draining', updatedAt: new Date() })
    .where('id', '=', requireSource(ctx))
    .execute()

  return { ...result, preflight: 'passed' }
}

/**
 * Publish zone records for every assigned domain.
 *
 * Shared by `dns` and `cutover` so both steps emit an identical zone apart
 * from the traffic records — the staged zone is not a different zone, it is
 * the same one minus MX and A.
 */
const publishDomainRecords = async (
  ctx: RotationContext,
  options: { publishTraffic: boolean },
): Promise<StepOutput> => {
  const domainAssignment = ctx.assignment.domains
  if (!domainAssignment || Object.keys(domainAssignment).length === 0) {
    throw new Error('Cannot publish DNS before the split step has run')
  }

  const source = await db
    .selectFrom('server')
    .select(['ipAddress'])
    .where('id', '=', requireSource(ctx))
    .executeTakeFirst()

  const servers = await targetServers(ctx)
  const byId = new Map(servers.map((s) => [s.id, s]))

  const domains = await db
    .selectFrom('domain')
    .select(['id', 'name', 'clientId'])
    .where('id', 'in', Object.keys(domainAssignment))
    .orderBy('name')
    .execute()

  const failures: { domain: string; error: string }[] = []
  let published = 0

  for (const domain of domains) {
    const server = byId.get(domainAssignment[domain.id])
    if (!server) {
      failures.push({ domain: domain.name, error: 'target server missing' })
      continue
    }

    // Both IPs go into SPF for the whole transition. The old server is still
    // sending until cutover and still flushing its queue after it, so
    // authorizing only the new IP would bounce its own backlog.
    const spfIps = [server.ipAddress, source?.ipAddress].filter(
      (ip): ip is string => Boolean(ip),
    )

    const result = await provisionDomain(
      ctx.organizationId,
      server.id,
      domain.name,
      spfIps,
      domain.clientId,
      null,
      { publishTraffic: options.publishTraffic },
    )

    if (!result.success) {
      const blocking = result.steps
        .filter((s) => !s.success)
        .map((s) => `${s.step}: ${s.error ?? 'failed'}`)
        .join('; ')
      failures.push({ domain: domain.name, error: blocking })
      continue
    }

    published += 1
  }

  if (failures.length > 0) {
    throw new Error(
      `DNS publish failed for ${failures.length} of ${domains.length} domains. First: ${failures[0].domain} — ${failures[0].error}`,
    )
  }

  return {
    published,
    total: domains.length,
    trafficRecords: options.publishTraffic ? 'published' : 'held back',
  }
}

/**
 * Point Smartlead and our own records at the new servers.
 *
 * Two systems have to agree: Smartlead holds the SMTP/IMAP host it actually
 * connects to, and the `inbox` row is what this platform believes. They are
 * updated together per mailbox, Smartlead first — if Smartlead succeeds and the
 * local write fails, the mailbox still sends and the row is merely stale; the
 * reverse would have us reporting a mailbox as migrated while Smartlead kept
 * connecting to a host that is about to be deleted.
 *
 * Warmup is paused across the move. A warmup pool that keeps sending through a
 * host change generates exactly the pattern — a sudden origin change with no
 * ramp — that the rotation exists to avoid.
 */
export const stepRepoint = async (
  ctx: RotationContext,
): Promise<StepOutput> => {
  const provisioned = ctx.assignment.mailboxes
  if (!provisioned || Object.keys(provisioned).length === 0) {
    throw new Error('Cannot repoint before mailboxes have been created')
  }

  const apiKey = await resolveSmartleadKey(ctx.organizationId)
  const servers = await targetServers(ctx)
  const byId = new Map(servers.map((s) => [s.id, s]))

  const source = await db
    .selectFrom('server')
    .select(['hostname', 'ipAddress'])
    .where('id', '=', requireSource(ctx))
    .executeTakeFirst()

  const accounts = apiKey ? await smartlead.listAllEmailAccounts(apiKey) : []
  const accountByEmail = new Map(
    accounts.map((a) => [a.from_email?.toLowerCase(), a]),
  )

  let repointed = 0
  let localOnly = 0
  const failures: { email: string; error: string }[] = []

  for (const [inboxId, record] of Object.entries(provisioned)) {
    const server = byId.get(record.serverId)
    if (!server) {
      failures.push({ email: record.email, error: 'target server missing' })
      continue
    }

    const account = accountByEmail.get(record.email.toLowerCase())

    try {
      if (apiKey && account?.id) {
        // Pause first: repointing an actively warming account mid-send is what
        // produces a burst from a cold IP.
        await smartlead.pauseWarmup(apiKey, account.id).catch(() => undefined)
        await smartlead.repointEmailAccount(apiKey, {
          accountId: account.id,
          email: record.email,
          smtpHost: server.hostname,
          imapHost: server.hostname,
        })
        repointed += 1
      } else {
        // No Smartlead account for this address. The local row is still moved
        // so the estate is consistent, but it is counted separately rather
        // than reported as a successful repoint.
        localOnly += 1
      }

      await db
        .updateTable('inbox')
        .set({
          serverId: record.serverId,
          smtpCredentials: record.credentials as never,
          imapCredentials: record.credentials as never,
          updatedAt: new Date(),
        })
        .where('id', '=', inboxId)
        .execute()
    } catch (error) {
      failures.push({ email: record.email, error: String(error).slice(0, 200) })
    }
  }

  // Domains follow their mailboxes, so the estate stops describing the old
  // server as the home of anything.
  const domainAssignment = ctx.assignment.domains ?? {}
  for (const [domainId, serverId] of Object.entries(domainAssignment)) {
    await db
      .updateTable('domain')
      .set({ serverId, updatedAt: new Date() })
      .where('id', '=', domainId)
      .execute()
  }

  if (failures.length > 0) {
    throw new Error(
      `Repoint failed for ${failures.length} mailboxes. First: ${failures[0].email} — ${failures[0].error}`,
    )
  }

  // The other direction, which is easy to miss and expensive to get wrong.
  //
  // Everything above walks mailboxes we know about. Smartlead also holds
  // accounts this platform has no inbox row for — 127 of them at the last
  // audit — and nothing in this loop touches those. They would keep connecting
  // to a host that `retire` is about to delete, and the failure would surface
  // days later as accounts that silently stopped sending.
  const orphans = await findOrphanedSmartleadAccounts(
    apiKey,
    accounts,
    provisioned,
    source?.hostname,
    source?.ipAddress,
  )

  if (orphans.length > 0) {
    logger.warn(
      {
        planId: ctx.planId,
        count: orphans.length,
        sample: orphans.slice(0, 5),
      },
      'Smartlead accounts still point at the old server but have no inbox here — they will break when it is retired',
    )
  }

  return {
    repointed,
    localOnly,
    domainsMoved: Object.keys(domainAssignment).length,
    orphanedSmartleadAccounts: orphans.length,
    orphanSample: orphans.slice(0, 20),
  }
}

/**
 * Smartlead accounts aimed at the old server that this platform does not know
 * about.
 *
 * Matched on the host the account actually connects to rather than on our own
 * records, because the whole point is to find the ones our records miss.
 */
const findOrphanedSmartleadAccounts = async (
  apiKey: string | null,
  accounts: smartlead.SmartleadEmailAccount[],
  provisioned: NonNullable<RotationAssignment['mailboxes']>,
  oldHostname?: string,
  oldIp?: string,
): Promise<string[]> => {
  if (!apiKey) return []

  const known = new Set(
    Object.values(provisioned).map((m) => m.email.toLowerCase()),
  )
  const oldHosts = [oldHostname, oldIp]
    .filter((h): h is string => Boolean(h))
    .map((h) => h.toLowerCase())

  return accounts
    .filter((account) => {
      const email = account.from_email?.toLowerCase()
      if (!email || known.has(email)) return false

      const host = String(account.smtp_host ?? '').toLowerCase()
      return oldHosts.some((old) => host === old)
    })
    .map((account) => account.from_email)
    .filter((email): email is string => Boolean(email))
}

/**
 * Start the clock on the old server rather than sleeping on it.
 *
 * The old server has to keep accepting inbound for days after cutover: replies
 * to everything already sent still arrive addressed to it until the MX change
 * has propagated through every resolver that cached the old answer, and a
 * reply lost is a lead lost. But a step that blocked for seven days would make
 * the whole plan hostage to one process staying alive.
 *
 * So this records a deadline and verifies the old server is still accepting
 * mail; `retire` refuses to run until that deadline passes. The waiting lives
 * in the data, not in a held connection.
 */
export const stepDrain = async (ctx: RotationContext): Promise<StepOutput> => {
  const source = await db
    .selectFrom('server')
    .select(['id', 'hostname', 'ipAddress'])
    .where('id', '=', requireSource(ctx))
    .executeTakeFirst()

  if (!source) {
    throw new Error('Rotation has no source server to drain')
  }

  const preflight = await runMailServerPreflight(
    source.hostname,
    source.ipAddress,
  ).catch(() => null)

  const accepting = preflight?.checks.find((c) => c.id === 'smtp_25')?.passed

  if (!accepting) {
    // Not fatal: the old server may already be gone, and refusing to start the
    // drain clock would then block retire forever. It is surfaced loudly
    // because it means replies in flight are being lost right now.
    logger.error(
      { planId: ctx.planId, host: source.hostname },
      'Rotation: old server is not accepting inbound at the start of drain — replies to already-sent mail are being lost',
    )
  }

  const until = new Date(
    Date.now() + ctx.constraints.drainDays * 24 * 60 * 60 * 1000,
  )
  ctx.assignment.drainUntil = until.toISOString()
  await saveAssignment(ctx.planId, ctx.assignment)

  logger.info(
    { planId: ctx.planId, drainUntil: until.toISOString(), accepting },
    'Rotation: drain window opened',
  )

  return {
    drainUntil: until.toISOString(),
    drainDays: ctx.constraints.drainDays,
    oldServerAcceptingInbound: Boolean(accepting),
  }
}

/**
 * Bring the new IPs up slowly, and refuse to ramp into a wall.
 *
 * This is the step whose absence caused the original failure: 360 mailboxes
 * were created on one server in a day and went to full volume immediately, and
 * Gmail had blocked the IP within a week. The guardrail is not the ramp
 * schedule itself — it is the bounce check before each ramp. A cohort that is
 * already bouncing does not get a higher ceiling just because a day elapsed.
 */
const WARMUP_CEILING = 30

export const stepWarm = async (ctx: RotationContext): Promise<StepOutput> => {
  const provisioned = ctx.assignment.mailboxes ?? {}
  const inboxIds = Object.keys(provisioned)
  if (inboxIds.length === 0) {
    throw new Error('Cannot warm before mailboxes have been created')
  }

  const attribution = await getBounceAttribution(ctx.organizationId, {
    windowHours: 24,
  })

  // Scoped to the new IPs, not the whole estate.
  //
  // The org-wide rate still contains the burned IP's failures — it was at ~39%
  // when this rotation was proposed, and the old server keeps bouncing as its
  // queue drains. Gating on that would refuse every ramp forever and strand
  // the estate at the opening limit, which is the same silent stall as not
  // ramping at all. What matters is whether the *new* IPs are healthy.
  const servers = await targetServers(ctx)
  const newIps = new Set(servers.map((s) => s.ipAddress))
  const newIpRows = attribution.ips.filter((row) => newIps.has(row.label))

  const ceiling = ctx.constraints.warmupBounceCeilingPct
  const worst = newIpRows.reduce(
    (max, row) => (row.ratePct > max.ratePct ? row : max),
    { label: '', ratePct: 0, sends: 0 } as (typeof newIpRows)[number],
  )

  // No rows means the new IPs have not sent enough to rank yet, which is the
  // expected state at the first rung and not a reason to refuse.
  if (newIpRows.length > 0 && worst.ratePct > ceiling) {
    throw new Error(
      `Refusing to ramp: ${worst.label} is bouncing at ${worst.ratePct.toFixed(1)}% over ${worst.sends} sends, above the ${ceiling}% ceiling. Raising volume while a new IP is already failing is exactly what burned the previous one.`,
    )
  }

  // Day 1 of a new IP. Deliberately low: the ceiling climbs on later runs of
  // this step, one ramp per day, and only while bounces stay under the limit.
  const previous = ctx.assignment.warm ?? {}
  const rampedToday = Object.values(previous).filter(
    (w) => Date.now() - Date.parse(w.rampedAt) < 20 * 60 * 60 * 1000,
  ).length

  if (rampedToday > 0) {
    return {
      [REPEAT_STEP]: true,
      skipped: true,
      reason: 'already ramped within the last 20 hours; come back tomorrow',
      mailboxes: inboxIds.length,
    }
  }

  const current = Object.values(previous)[0]?.dailyLimit ?? 0
  // Doubling from a floor of 5. The cap matters more than the curve: 245
  // mailboxes at 30/day is far more capacity than this estate's actual volume
  // needs (9.3/day each), so there is no reason to push past it.
  const nextLimit = Math.min(current === 0 ? 5 : current * 2, WARMUP_CEILING)

  const apiKey = await resolveSmartleadKey(ctx.organizationId)
  const accounts = apiKey ? await smartlead.listAllEmailAccounts(apiKey) : []
  const accountByEmail = new Map(
    accounts.map((a) => [a.from_email?.toLowerCase(), a]),
  )

  const warm: Record<string, { dailyLimit: number; rampedAt: string }> = {}
  const rampedAt = new Date().toISOString()
  let enabled = 0

  for (const [inboxId, record] of Object.entries(provisioned)) {
    await db
      .updateTable('inbox')
      .set({
        sendingLimits: { dailyLimit: nextLimit, rampedAt } as never,
        updatedAt: new Date(),
      })
      .where('id', '=', inboxId)
      .execute()

    const account = accountByEmail.get(record.email.toLowerCase())
    if (apiKey && account?.id) {
      await smartlead.enableWarmup(apiKey, account.id).catch(() => undefined)
      enabled += 1
    }

    warm[inboxId] = { dailyLimit: nextLimit, rampedAt }
  }

  ctx.assignment.warm = warm
  await saveAssignment(ctx.planId, ctx.assignment)

  logger.info(
    { planId: ctx.planId, nextLimit, mailboxes: inboxIds.length, enabled },
    'Rotation: ramped sending limit',
  )

  // Finished only once the ceiling is reached. Until then the step stays
  // pending so tomorrow's run climbs another rung.
  const atCeiling = nextLimit >= WARMUP_CEILING

  return {
    ...(atCeiling ? {} : { [REPEAT_STEP]: true }),
    dailyLimit: nextLimit,
    previousLimit: current,
    ceiling: WARMUP_CEILING,
    atCeiling,
    mailboxes: inboxIds.length,
    warmupEnabled: enabled,
    newIpBounceRatePct: newIpRows.length > 0 ? worst.ratePct : null,
    estateBounceRatePct: attribution.totals.ratePct,
  }
}

/**
 * Destroy the old server. Nothing here can be undone.
 *
 * Four things are checked first, and each one has a specific failure behind it:
 * the drain window must have elapsed, no mailbox may still point at the old
 * server, no domain may still name it, and it must no longer be the MX for
 * anything. The last is the one that would be catastrophic on this estate —
 * the old box is also the authoritative nameserver for every domain, so
 * deleting it while anything still resolves through it takes those domains off
 * the internet rather than merely stopping their mail.
 */
export const stepRetire = async (ctx: RotationContext): Promise<StepOutput> => {
  const sourceServerId = requireSource(ctx)

  const drainUntil = ctx.assignment.drainUntil
  if (!drainUntil) {
    throw new Error('Cannot retire before the drain step has opened a window')
  }
  if (Date.now() < Date.parse(drainUntil)) {
    const hours = Math.ceil(
      (Date.parse(drainUntil) - Date.now()) / (60 * 60 * 1000),
    )
    throw new Error(
      `Drain window has ${hours}h left (until ${drainUntil}). Replies to already-sent mail are still arriving at the old server; deleting it now loses them.`,
    )
  }

  const stragglers = await db
    .selectFrom('inbox')
    .select(['email'])
    .where('serverId', '=', sourceServerId)
    .limit(5)
    .execute()

  if (stragglers.length > 0) {
    throw new Error(
      `${stragglers.length}+ mailboxes still point at the old server (e.g. ${stragglers.map((s) => s.email).join(', ')}). Re-run repoint before retiring.`,
    )
  }

  const remainingDomains = await db
    .selectFrom('domain')
    .select(['name'])
    .where('serverId', '=', sourceServerId)
    .limit(5)
    .execute()

  if (remainingDomains.length > 0) {
    throw new Error(
      `${remainingDomains.length}+ domains still name the old server (e.g. ${remainingDomains.map((d) => d.name).join(', ')}). Retiring it would take them off the internet, since it is also their nameserver.`,
    )
  }

  const source = await db
    .selectFrom('server')
    .selectAll()
    .where('id', '=', sourceServerId)
    .executeTakeFirst()

  if (!source) {
    return { alreadyGone: true }
  }

  // Smartlead is checked separately from our own tables because it is the
  // system that actually connects. An account there with no inbox row here is
  // invisible to every check above, and deleting the host it points at breaks
  // it silently — the account simply stops sending.
  const apiKey = await resolveSmartleadKey(ctx.organizationId)
  if (apiKey) {
    const accounts = await smartlead.listAllEmailAccounts(apiKey)
    const oldHosts = [source.hostname, source.ipAddress]
      .filter(Boolean)
      .map((h) => h.toLowerCase())

    const stillAimed = accounts
      .filter((a) => oldHosts.includes(String(a.smtp_host ?? '').toLowerCase()))
      .map((a) => a.from_email)
      .filter((e): e is string => Boolean(e))

    if (stillAimed.length > 0) {
      throw new Error(
        `${stillAimed.length} Smartlead accounts still connect to the old server (e.g. ${stillAimed.slice(0, 3).join(', ')}). Retiring it would stop them sending with no error anywhere in this platform, because they have no inbox record here. Repoint or remove them first.`,
      )
    }
  }

  // Confirm over the wire that nothing still routes here, rather than trusting
  // our own tables — a domain delegated outside this platform would not appear
  // in them at all.
  const stillReferenced = await mxStillPointsAt(ctx, source.ipAddress)
  if (stillReferenced.length > 0) {
    throw new Error(
      `${stillReferenced.length} domains still resolve their MX to the old server (${stillReferenced.slice(0, 3).join(', ')}). DNS has not finished propagating; retiring now would black-hole their mail.`,
    )
  }

  const provider = await infrastructureService.resolveActiveProvider(
    ctx.organizationId,
    'hetzner',
  )

  let deletedAtProvider = false
  let hetznerServerId =
    (source.smtpConfig as { hetznerServerId?: number })?.hetznerServerId ?? null

  if (provider) {
    const apiKey = decryptSecret(provider.encryptedApiKey)

    // Fall back to finding it by IP. Server records here predate anything that
    // stored the provider's id — the burned mail server has none — and without
    // this the step would mark the row retired and leave the machine running
    // and billing, which is the opposite of what retiring means.
    if (!hetznerServerId) {
      // Paginates the provider's server list and matches on primary IPv4.
      const found = await hetzner.findServerByIpv4(apiKey, source.ipAddress)
      hetznerServerId = found?.id ?? null
      if (found) {
        logger.info(
          { ip: source.ipAddress, hetznerServerId, name: found.name },
          'Resolved the old server at the provider by IP',
        )
      }
    }

    if (hetznerServerId) {
      await hetzner.deleteServer(apiKey, hetznerServerId)
      deletedAtProvider = true
    } else {
      // Loud, because the alternative is a machine nobody is watching that
      // still has mailboxes and a reputation attached to its IP.
      logger.error(
        { ip: source.ipAddress, serverId: sourceServerId },
        'Could not find the old server at the provider; it must be deleted by hand or it keeps running and billing',
      )
    }
  }

  await db
    .updateTable('server')
    .set({
      status: 'retired',
      errorMessage: null,
      updatedAt: new Date(),
    })
    .where('id', '=', sourceServerId)
    .execute()

  logger.warn(
    {
      planId: ctx.planId,
      serverId: sourceServerId,
      ip: source.ipAddress,
      hetznerServerId,
    },
    'Rotation: retired the old mail server',
  )

  return {
    retired: true,
    ip: source.ipAddress,
    hetznerServerId,
    deletedAtProvider,
    // Surfaced rather than buried: a retire that could not delete the machine
    // has not finished, even though the plan step succeeded.
    needsManualDeletion: !deletedAtProvider,
  }
}

/**
 * Which of the rotated domains still resolve their MX to the old IP.
 *
 * Queried live rather than read from our own tables: this is the check that
 * decides whether destroying a machine is safe, so it should reflect what the
 * internet currently believes, not what we recorded.
 */
const mxStillPointsAt = async (
  ctx: RotationContext,
  oldIp: string,
): Promise<string[]> => {
  const { promises: dns } = await import('node:dns')
  const domains = await db
    .selectFrom('domain')
    .select(['name'])
    .where('id', 'in', Object.keys(ctx.assignment.domains ?? {}))
    .execute()

  const stillPointing: string[] = []

  for (const domain of domains) {
    try {
      const mx = await dns.resolveMx(domain.name)
      for (const record of mx) {
        const addresses = await dns
          .resolve4(record.exchange)
          .catch((): string[] => [])
        if (addresses.includes(oldIp)) {
          stillPointing.push(domain.name)
          break
        }
      }
    } catch {
      // A domain that does not resolve at all is not evidence that the old
      // server is still serving it, so it is not counted as a blocker.
      continue
    }
  }

  return stillPointing
}

/**
 * The Smartlead key, decrypted.
 *
 * Deliberately delegated rather than read from `integration.apiKey` directly:
 * that column stores the key encrypted, so a direct read returns ciphertext
 * that fails authentication with no obvious cause.
 */
const resolveSmartleadKey = async (
  organizationId: string,
): Promise<string | null> =>
  settingsService.getSmartleadApiKeyForClient(organizationId)

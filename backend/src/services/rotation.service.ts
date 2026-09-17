import { db } from '@/lib/db'
import { sql } from 'kysely'
import { randomUUID } from 'node:crypto'
import logger from '@/lib/logger'
import { getBounceAttribution } from '@/services/bounce-attribution.service'
import { runMailServerPreflight } from '@/services/mail-server-preflight.service'
import * as infrastructureService from '@/services/infrastructure.service'
import * as serverRepository from '@/repositories/server.repository'
import * as steps from '@/services/rotation-steps.service'
import type {
  RotationAssignment,
  RotationContext,
} from '@/services/rotation-steps.service'

/**
 * Orchestrates an IP rotation as a durable, resumable plan.
 *
 * Why a state machine rather than a function: a rotation spans hours because
 * DNS has to propagate, and several of its steps cannot be undone. If the
 * process dies partway, a retry must know precisely which steps already ran —
 * re-running "delete the old server" or "move nameservers" because we lost
 * track would be far worse than stopping.
 *
 * The ordering rule that matters: **the old server is destroyed last.** On this
 * estate the mail server is also the authoritative nameserver for all 90
 * domains (ns1 and ns2 both resolve to the same box), so deleting it before
 * cutover would take every domain off the internet, not just stop mail — and
 * with the glue records pointing at a dead IP there would be no clean way back.
 */

export type RotationStepName =
  | 'provision'
  | 'bootstrap'
  | 'preflight'
  | 'split'
  | 'mailboxes'
  | 'dns'
  | 'cutover'
  | 'repoint'
  | 'drain'
  | 'warm'
  | 'retire'

interface StepSpec {
  step: RotationStepName
  /** Cannot be undone once it has run. */
  irreversible: boolean
  /** Requires explicit human approval immediately before running. */
  gated: boolean
}

/**
 * The full sequence. Everything up to `cutover` leaves the old server serving
 * DNS and mail, so the whole first half is free to abandon.
 */
const STEPS: StepSpec[] = [
  { step: 'provision', irreversible: false, gated: false },
  { step: 'bootstrap', irreversible: false, gated: false },
  { step: 'preflight', irreversible: false, gated: false },
  { step: 'split', irreversible: false, gated: false },
  { step: 'mailboxes', irreversible: false, gated: false },
  { step: 'dns', irreversible: false, gated: false },
  // Everything below moves live traffic or destroys infrastructure.
  { step: 'cutover', irreversible: true, gated: true },
  { step: 'repoint', irreversible: true, gated: false },
  { step: 'drain', irreversible: false, gated: false },
  { step: 'warm', irreversible: false, gated: false },
  { step: 'retire', irreversible: true, gated: true },
]

/** The step after which the old server is carrying no traffic. */
const POINT_OF_NO_RETURN: RotationStepName = 'cutover'

export interface RotationConstraints {
  maxMailboxesPerIp: number
  maxDomainsPerIp: number
  /** A cohort may not increase its send ceiling above this bounce rate. */
  warmupBounceCeilingPct: number
  /** Days the old server keeps accepting inbound after cutover. */
  drainDays: number
}

export const DEFAULT_CONSTRAINTS: RotationConstraints = {
  maxMailboxesPerIp: 50,
  maxDomainsPerIp: 8,
  warmupBounceCeilingPct: 2,
  drainDays: 7,
}

export interface RotationProposal {
  shouldRotate: boolean
  reason: string
  sourceServerId: string | null
  sourceIp: string | null
  mailboxCount: number
  domainCount: number
  /** How many servers the constraints require. */
  targetServerCount: number
  bounceRatePct: number
}

/**
 * Decide whether a rotation is warranted.
 *
 * Deliberately conservative. A rotation is proposed only when the fault is the
 * IP itself — a domain-level or list-level problem is not fixed by new IPs, and
 * spending a clean IP on it wastes weeks of warmup.
 */
export const proposeRotation = async (
  organizationId: string,
  constraints: RotationConstraints = DEFAULT_CONSTRAINTS,
): Promise<RotationProposal> => {
  const attribution = await getBounceAttribution(organizationId, {
    windowHours: 24 * 7,
  })

  const worstIp = attribution.ips[0] ?? null

  const server = worstIp
    ? await db
        .selectFrom('server')
        .select(['id', 'ipAddress'])
        .where('organizationId', '=', organizationId)
        .where('ipAddress', '=', worstIp.label)
        .executeTakeFirst()
    : undefined

  const counts = await sql<{ mailboxes: number; domains: number }>`
    select
      (select count(*)::int from "inbox"  where "serverId" = ${server?.id ?? null}) as "mailboxes",
      (select count(*)::int from "domain" where "serverId" = ${server?.id ?? null}) as "domains"
  `.execute(db)

  const mailboxCount = Number(counts.rows[0]?.mailboxes ?? 0)
  const domainCount = Number(counts.rows[0]?.domains ?? 0)

  const targetServerCount = Math.max(
    Math.ceil(mailboxCount / constraints.maxMailboxesPerIp),
    Math.ceil(domainCount / constraints.maxDomainsPerIp),
    1,
  )

  const isIpFault =
    attribution.verdict.layer === 'ip' &&
    attribution.verdict.confidence === 'high'
  const rateIsBad = attribution.totals.ratePct >= 25

  return {
    shouldRotate: Boolean(server) && isIpFault && rateIsBad,
    reason: !server
      ? 'No server matched the worst-performing IP.'
      : !isIpFault
        ? `Fault is attributed to the ${attribution.verdict.layer} layer, not the IP. Rotating would not fix it: ${attribution.verdict.summary}`
        : !rateIsBad
          ? `Rejection rate is ${attribution.totals.ratePct}%, below the 25% rotation threshold.`
          : attribution.verdict.summary,
    sourceServerId: server?.id ?? null,
    sourceIp: server?.ipAddress ?? null,
    mailboxCount,
    domainCount,
    targetServerCount,
    bounceRatePct: attribution.totals.ratePct,
  }
}

/** Create a plan with its full step list, all pending. */
export const createRotationPlan = async (
  organizationId: string,
  proposal: RotationProposal,
  constraints: RotationConstraints = DEFAULT_CONSTRAINTS,
): Promise<string> => {
  const planId = randomUUID()

  await db
    .insertInto('rotation_plan')
    .values({
      id: planId,
      organizationId,
      status: 'proposed',
      trigger: {
        reason: proposal.reason,
        bounceRatePct: proposal.bounceRatePct,
        mailboxCount: proposal.mailboxCount,
        domainCount: proposal.domainCount,
        proposedAt: new Date().toISOString(),
      },
      sourceServerId: proposal.sourceServerId,
      targetServerIds: [],
      assignment: {},
      constraints: {
        ...constraints,
        targetServerCount: proposal.targetServerCount,
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .execute()

  await db
    .insertInto('rotation_step')
    .values(
      STEPS.map((spec, index) => ({
        id: randomUUID(),
        planId,
        sequence: index,
        step: spec.step,
        status: 'pending',
        irreversible: spec.irreversible,
        input: {},
        output: {},
        createdAt: new Date(),
      })),
    )
    .execute()

  logger.info(
    { planId, organizationId, steps: STEPS.length },
    'Created rotation plan',
  )

  return planId
}

export interface RotationPlanView {
  id: string
  status: string
  trigger: unknown
  constraints: unknown
  sourceServerId: string | null
  targetServerIds: string[]
  steps: {
    sequence: number
    step: string
    status: string
    irreversible: boolean
    error: string | null
    startedAt: Date | null
    endedAt: Date | null
    output: unknown
  }[]
  /** The next step that would run, or null when there is nothing left. */
  nextStep: string | null
  /** True when the next step needs explicit approval before it runs. */
  awaitingApproval: boolean
}

export const getRotationPlan = async (
  planId: string,
): Promise<RotationPlanView | null> => {
  const plan = await db
    .selectFrom('rotation_plan')
    .selectAll()
    .where('id', '=', planId)
    .executeTakeFirst()

  if (!plan) return null

  const steps = await db
    .selectFrom('rotation_step')
    .selectAll()
    .where('planId', '=', planId)
    .orderBy('sequence')
    .execute()

  // 'running' counts as next, not as in-progress.
  //
  // A step is only 'running' while a process is executing it, so finding one
  // here means that process died — the OS killed it, the machine slept, the
  // terminal closed. That step is exactly the one that needs running, but
  // treating it as active made it invisible: the plan reported the *following*
  // step as next, and an operator resuming would skip the work that never
  // finished. runRotationPlan already re-runs these; this makes the view agree.
  const next = steps.find(
    (s) =>
      s.status === 'pending' || s.status === 'failed' || s.status === 'running',
  )
  const spec = next ? STEPS.find((s) => s.step === next.step) : undefined

  return {
    id: plan.id,
    status: plan.status,
    trigger: plan.trigger,
    constraints: plan.constraints,
    sourceServerId: plan.sourceServerId,
    targetServerIds: plan.targetServerIds ?? [],
    steps: steps.map((s) => ({
      sequence: s.sequence,
      step: s.step,
      status: s.status,
      irreversible: s.irreversible,
      error: s.error,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      output: s.output,
    })),
    nextStep: next?.step ?? null,
    awaitingApproval: Boolean(spec?.gated),
  }
}

const markStep = async (
  planId: string,
  step: string,
  patch: Record<string, unknown>,
) => {
  await db
    .updateTable('rotation_step')
    .set(patch)
    .where('planId', '=', planId)
    .where('step', '=', step)
    .execute()
}

/**
 * Run the plan until it finishes, hits a gate, or fails.
 *
 * `maxStep` is the safety valve: passing `'dns'` runs everything that leaves
 * the old server untouched and stops before cutover. That is how a rotation is
 * staged and verified without committing to it.
 */
export const runRotationPlan = async (
  planId: string,
  options: {
    maxStep?: RotationStepName
    /**
     * Which gated steps are approved, by name.
     *
     * Named rather than a single boolean because the two gates mean very
     * different things: `cutover` moves all mail to the new servers, `retire`
     * destroys the old one. A caller approving the first has not thereby
     * approved the second, and one flag that did both would make the most
     * destructive step in the system reachable by the same request that
     * performs the most routine gated one.
     */
    approveSteps?: RotationStepName[]
  } = {},
): Promise<RotationPlanView> => {
  // Fail loudly on an unknown plan. Without this the loop finds no steps,
  // falls through, and the non-null assertion below hands the caller a null
  // typed as a plan.
  const exists = await db
    .selectFrom('rotation_plan')
    .select(['id'])
    .where('id', '=', planId)
    .executeTakeFirst()

  if (!exists) {
    throw new Error(`Rotation plan ${planId} not found`)
  }

  const stopAfter = options.maxStep
    ? STEPS.findIndex((s) => s.step === options.maxStep)
    : STEPS.length - 1

  for (const [index, spec] of STEPS.entries()) {
    if (index > stopAfter) break

    const current = await db
      .selectFrom('rotation_step')
      .selectAll()
      .where('planId', '=', planId)
      .where('step', '=', spec.step)
      .executeTakeFirst()

    // Completed steps are never re-run. This is what makes resume safe.
    if (
      !current ||
      current.status === 'complete' ||
      current.status === 'skipped'
    ) {
      continue
    }

    if (spec.gated && !(options.approveSteps ?? []).includes(spec.step)) {
      logger.info(
        { planId, step: spec.step },
        'Rotation paused: next step needs explicit approval by name',
      )
      break
    }

    await markStep(planId, spec.step, {
      status: 'running',
      startedAt: new Date(),
      error: null,
    })

    try {
      const output = await executeStep(planId, spec.step)

      // A step can do useful work and still not be finished — `warm` ramps one
      // rung a day over several days. Marking it complete would end the ramp at
      // the first rung while the plan reported success, so it stays pending and
      // the run stops here for the next invocation to pick up.
      if (steps.shouldRepeatStep(output)) {
        await markStep(planId, spec.step, {
          status: 'pending',
          endedAt: new Date(),
          output,
        })
        logger.info(
          { planId, step: spec.step, output },
          'Rotation step made progress but is not finished; run again later',
        )
        break
      }

      await markStep(planId, spec.step, {
        status: 'complete',
        endedAt: new Date(),
        output,
      })

      // Clear a stale failure. A step failing sets the plan to 'failed', and
      // nothing cleared it when a later run succeeded — so a plan that had
      // recovered still read 'failed' with every step complete, which is the
      // kind of contradiction that makes an operator distrust the whole view
      // and go poking at infrastructure that is fine.
      await db
        .updateTable('rotation_plan')
        .set({ status: 'running', failureReason: null, updatedAt: new Date() })
        .where('id', '=', planId)
        .where('status', '=', 'failed')
        .execute()

      logger.info({ planId, step: spec.step }, 'Rotation step complete')
    } catch (error) {
      const message = String(error).slice(0, 500)
      await markStep(planId, spec.step, {
        status: 'failed',
        endedAt: new Date(),
        error: message,
      })
      await db
        .updateTable('rotation_plan')
        .set({
          status: 'failed',
          failureReason: message,
          updatedAt: new Date(),
        })
        .where('id', '=', planId)
        .execute()

      // `err`, not `error`: pino has a serializer for the former and renders
      // the latter as `error: {}`, which is how a firewall name collision
      // spent two provisioning runs looking like an empty object.
      logger.error(
        { planId, step: spec.step, err: error, message },
        'Rotation step failed',
      )
      break
    }
  }

  const view = await getRotationPlan(planId)
  if (!view) {
    // Only reachable if the plan was deleted while it was running.
    throw new Error(`Rotation plan ${planId} disappeared mid-run`)
  }

  return view
}

/**
 * Dispatch a single step.
 *
 * The first three steps stand up and prove a server and are implemented here;
 * everything from `split` onward moves live mail and lives in
 * `rotation-steps.service`, so that this file stays about ordering and
 * reversibility rather than about mail mechanics.
 */
const executeStep = async (
  planId: string,
  step: RotationStepName,
): Promise<Record<string, unknown>> => {
  const plan = await db
    .selectFrom('rotation_plan')
    .selectAll()
    .where('id', '=', planId)
    .executeTakeFirstOrThrow()

  const constraints = (plan.constraints ?? {}) as Record<string, number> & {
    targetServerCount?: number
  }

  switch (step) {
    /**
     * Create the replacement servers.
     *
     * Resumable by construction: `targetServerIds` on the plan is the record of
     * what already exists, so a retry after a partial failure provisions only
     * the shortfall rather than duplicating machines that are already running
     * and already being billed.
     */
    case 'provision': {
      // Adopt anything this plan created but never recorded.
      //
      // The server row is written inside provisionHetznerMailServer, and the
      // plan is updated only after it returns. A crash or a kill in that
      // window leaves a real machine, running and billing, that no plan
      // claims — and a retry would provision its replacement rather than
      // finding it. Adopting first makes the step resumable across a hard
      // kill, not just a clean failure.
      const existing = await adoptUnclaimedServers(
        planId,
        plan.organizationId,
        plan.targetServerIds ?? [],
      )
      const wanted = Math.max(constraints.targetServerCount ?? 2, 1)
      const shortfall = wanted - existing.length

      if (shortfall <= 0) {
        return { created: 0, serverIds: existing, note: 'already provisioned' }
      }

      const source = plan.sourceServerId
        ? await serverRepository.findById(
            plan.organizationId,
            plan.sourceServerId,
          )
        : null

      const created: string[] = [...existing]

      for (let i = existing.length; i < wanted; i++) {
        const result = await infrastructureService.provisionHetznerMailServer({
          organizationId: plan.organizationId,
          clientId: source?.clientId ?? '',
          name: `mail-${i + 1}`,
          // This label becomes the host's FQDN, which becomes the MX target
          // for every domain it serves and the PTR on its IP — so it ends up
          // in the logs of every receiver the estate ever talks to.
          //
          // `mx`, not `ns`. An earlier version used an `ns-` prefix and
          // produced mail servers called ns-11.smtpinfra.com, alongside the
          // actual nameservers at ns1/ns2.smtpinfra.com. Nothing breaks, but
          // the one thing an operator must not confuse during a rotation is
          // which box is DNS and which is mail: deleting the wrong one takes
          // 90 domains off the internet instead of stopping mail.
          //
          // A constant label, not a per-server one. allocateHostname builds
          // `<slug><n>.<zone>` and picks n itself, so passing `mx-1` yields
          // mx-11.smtpinfra.com and passing `mx-2` yields mx-21 — the index
          // ends up in the name twice. Passing `mx` lets it number the hosts
          // as mx1, mx2, ... which is what the MX records should say.
          nameserverLabel: 'mx',
          image: 'ubuntu-24.04',
          sshKeyIds: [],
          createFirewall: true,
          // Load-bearing, and the entire point of the rebuild. False makes the
          // server `dnsAuthority: 'shared'`, so its zones publish to the
          // dedicated nameserver pair instead of to a PowerDNS on the mail
          // host itself. True would recreate the coupling being escaped here:
          // the old box is authoritative for all 90 domains, which is why
          // retiring it takes them off the internet rather than just stopping
          // their mail.
          provisionNameservers: false,
          startAfterCreate: true,
        })

        if (!result.server?.id) {
          // Provisioning rolls the Hetzner server back itself on failure, so
          // stopping here leaves nothing orphaned.
          throw new Error(
            `Provisioning returned no server record for replacement ${i + 1}`,
          )
        }

        created.push(result.server.id)

        // Persist after each server, not at the end: a crash between two
        // creations must not lose track of a machine that now exists.
        await db
          .updateTable('rotation_plan')
          .set({ targetServerIds: created, updatedAt: new Date() })
          .where('id', '=', planId)
          .execute()

        logger.info(
          { planId, serverId: result.server.id, index: i + 1, of: wanted },
          'Rotation: provisioned replacement server',
        )
      }

      return { created: shortfall, serverIds: created }
    }

    /**
     * Wait for the stack to finish coming up.
     *
     * The mail stack is installed by cloud-init during provisioning, so there
     * is nothing to install here — what is missing is proof it finished. A
     * server that answers SSH is not the same as one whose Postfix is
     * listening, and preflight against a half-booted host produces confusing
     * failures rather than useful ones.
     */
    case 'bootstrap': {
      const servers = await db
        .selectFrom('server')
        .select(['id', 'hostname', 'ipAddress'])
        .where('id', 'in', plan.targetServerIds ?? [])
        .execute()

      if (servers.length === 0) {
        throw new Error('No target servers to bootstrap')
      }

      const deadline = Date.now() + 15 * 60 * 1000
      const pending = new Map(servers.map((s) => [s.id, s]))
      const ready: Record<string, string> = {}

      while (pending.size > 0 && Date.now() < deadline) {
        for (const [id, server] of [...pending]) {
          const result = await runMailServerPreflight(
            server.hostname,
            server.ipAddress,
          ).catch(() => null)

          // Port 25 answering is the signal that cloud-init got as far as
          // starting Postfix. Full correctness is preflight's job, not this
          // step's.
          const listening = result?.checks.find(
            (c) => c.id === 'smtp_25',
          )?.passed
          if (listening) {
            ready[id] = server.hostname
            pending.delete(id)
          }
        }

        if (pending.size > 0) {
          await new Promise((resolve) => setTimeout(resolve, 20_000))
        }
      }

      if (pending.size > 0) {
        throw new Error(
          `Mail stack did not come up within 15 minutes on: ${[...pending.values()].map((s) => s.hostname).join(', ')}`,
        )
      }

      return { ready }
    }

    /**
     * The gate. Everything below this step moves live traffic, so every
     * property that can be checked from outside is checked here, while the old
     * server is still serving and abandoning the plan is free.
     */
    case 'preflight': {
      const servers = await db
        .selectFrom('server')
        .select(['id', 'hostname', 'ipAddress'])
        .where('id', 'in', plan.targetServerIds ?? [])
        .execute()

      if (servers.length === 0) {
        throw new Error('No target servers to run preflight against')
      }

      // Retried, because bootstrap only proves port 25 answers. A host that
      // accepts a connection may still be finishing cloud-init — submission,
      // certificates and relay rules land later — and mx12 failed here once
      // for exactly that reason, then passed every check moments afterwards.
      // Failing a 12-server plan on a few seconds of timing is not a useful
      // gate; failing it on a real misconfiguration is.
      let results = await Promise.all(
        servers.map((s) => runMailServerPreflight(s.hostname, s.ipAddress)),
      )

      for (let attempt = 1; attempt <= 3; attempt++) {
        if (results.every((r) => r.passed)) break

        logger.info(
          {
            planId,
            attempt,
            failing: results.filter((r) => !r.passed).map((r) => r.host),
          },
          'Preflight failed on some hosts; retrying in case they are still settling',
        )

        await new Promise((resolve) => setTimeout(resolve, 30_000))

        results = await Promise.all(
          servers.map((s) => runMailServerPreflight(s.hostname, s.ipAddress)),
        )
      }

      const failed = results.filter((r) => !r.passed)
      if (failed.length > 0) {
        // Titles alone are ambiguous, and dangerously so. The relay check is
        // titled "Relay denied for unauthenticated senders", so a failure
        // printed as a title reads like a pass — and gives no way to tell an
        // open relay from a dialog that timed out on a still-booting host.
        // This is the gate before all mail moves; it has to say which.
        throw new Error(
          `Preflight failed on ${failed.map((f) => f.host).join(', ')}: ${failed
            .flatMap((f) =>
              f.checks
                .filter((c) => !c.passed && c.blocking)
                .map((c) => `${c.id} (${c.observed})`),
            )
            .join('; ')}`,
        )
      }

      return { results }
    }

    case 'split':
      return steps.stepSplit(await buildContext(plan))
    case 'mailboxes':
      return steps.stepMailboxes(await buildContext(plan))
    case 'dns':
      return steps.stepDns(await buildContext(plan))
    case 'cutover':
      return steps.stepCutover(await buildContext(plan))
    case 'repoint':
      return steps.stepRepoint(await buildContext(plan))
    case 'drain':
      return steps.stepDrain(await buildContext(plan))
    case 'warm':
      return steps.stepWarm(await buildContext(plan))
    case 'retire':
      return steps.stepRetire(await buildContext(plan))
  }
}

/**
 * Claim mail servers this plan almost certainly created but never recorded.
 *
 * Matched narrowly on purpose: only servers delegated to the shared nameserver
 * pair (so, built by a rotation rather than the old topology), only ones no
 * plan already claims, and only ones created after this plan was. Anything
 * looser risks a plan adopting a server belonging to a different rotation and
 * then retiring or repointing it.
 */
const adoptUnclaimedServers = async (
  planId: string,
  organizationId: string,
  recorded: string[],
): Promise<string[]> => {
  const plan = await db
    .selectFrom('rotation_plan')
    .select(['createdAt'])
    .where('id', '=', planId)
    .executeTakeFirst()

  if (!plan) return recorded

  const plans = await db
    .selectFrom('rotation_plan')
    .select(['targetServerIds'])
    .where('organizationId', '=', organizationId)
    .execute()

  const claimed = new Set(plans.flatMap((p) => p.targetServerIds ?? []))

  const candidates = await db
    .selectFrom('server')
    .select(['id', 'name', 'hostname', 'sshConfig', 'createdAt'])
    .where('organizationId', '=', organizationId)
    .where('role', '=', 'mail')
    .where('createdAt', '>=', plan.createdAt)
    .orderBy('createdAt')
    .execute()

  const adopted = [...recorded]

  for (const candidate of candidates) {
    if (claimed.has(candidate.id)) continue

    const ssh = (candidate.sshConfig ?? {}) as { dnsAuthority?: string }
    if (ssh.dnsAuthority !== 'shared') continue

    adopted.push(candidate.id)
    logger.warn(
      { planId, serverId: candidate.id, hostname: candidate.hostname },
      'Adopted a mail server this plan created but never recorded',
    )
  }

  if (adopted.length !== recorded.length) {
    await db
      .updateTable('rotation_plan')
      .set({ targetServerIds: adopted, updatedAt: new Date() })
      .where('id', '=', planId)
      .execute()
  }

  return adopted
}

/**
 * Assemble what the live steps need from the stored plan.
 *
 * Constraints are re-merged over the defaults rather than trusted as stored, so
 * a plan written before a constraint existed cannot hand a step `undefined`
 * where it expects a limit — which for `maxMailboxesPerIp` would mean no cap at
 * all, and a repeat of the concentration that burned the last IP.
 */
const buildContext = async (plan: {
  id: string
  organizationId: string
  sourceServerId: string | null
  targetServerIds: string[] | null
  assignment: unknown
  constraints: unknown
}): Promise<RotationContext> => ({
  planId: plan.id,
  organizationId: plan.organizationId,
  sourceServerId: plan.sourceServerId,
  targetServerIds: plan.targetServerIds ?? [],
  constraints: {
    ...DEFAULT_CONSTRAINTS,
    ...((plan.constraints ?? {}) as Partial<RotationConstraints>),
  },
  assignment: (plan.assignment ?? {}) as RotationAssignment,
})

/** The step beyond which a plan can no longer be abandoned for free. */
export const isPastPointOfNoReturn = (view: RotationPlanView): boolean => {
  const cutover = view.steps.find((s) => s.step === POINT_OF_NO_RETURN)
  return cutover?.status === 'complete'
}

/**
 * Send and delivery telemetry — pure logic.
 *
 * `email_send_log` and `provider_deliverability` have been modelled since the
 * beginning and hold **zero rows** in production. `GET /deliverability` has
 * therefore always returned empty, and `upsertProviderDeliverability` exists,
 * with the right conflict target, with no caller anywhere.
 *
 * Sends do not originate in this platform — Smartlead dispatches through our
 * relay — so there is no send path to instrument. What there is, is 96,848
 * outbound messages already mirrored into `inbound_email` by the IMAP worker,
 * every one of them carrying a Message-ID. This projects those into the send
 * log that the rest of the system already expects to be there.
 *
 * No database, network or clock here; see `send-telemetry.deps.ts`.
 */

// ============================================
// Provider classification
// ============================================

/**
 * The receiver labels, which must match `bounce-classification.service.ts`
 * exactly.
 *
 * This is not cosmetic. A per-provider bounce rate divides bounces by sends;
 * the bounce side derives its label from the DSN body, where the rejecting MTA
 * names itself, and the send side can only derive one from the recipient
 * address. If the two taxonomies disagree, the numerator and the denominator
 * describe different populations and the resulting rate is meaningless while
 * looking entirely plausible.
 */
export type Receiver =
  | 'Google'
  | 'Microsoft'
  | 'Yahoo/AOL'
  | 'other'
  | 'unknown'

/**
 * Consumer domains, which need no lookup.
 *
 * Deliberately not a substring match: `mygoogle-alternative.com` is not
 * Google, and `notyahoo.example` is not Yahoo.
 */
const CONSUMER_DOMAINS: Record<string, Receiver> = {
  'gmail.com': 'Google',
  'googlemail.com': 'Google',
  'outlook.com': 'Microsoft',
  'hotmail.com': 'Microsoft',
  'hotmail.co.uk': 'Microsoft',
  'live.com': 'Microsoft',
  'msn.com': 'Microsoft',
  'outlook.co.uk': 'Microsoft',
  'yahoo.com': 'Yahoo/AOL',
  'yahoo.co.uk': 'Yahoo/AOL',
  'ymail.com': 'Yahoo/AOL',
  'rocketmail.com': 'Yahoo/AOL',
  'aol.com': 'Yahoo/AOL',
}

/** MX hostname fragments that identify who actually runs a domain's mail. */
const MX_SIGNATURES: Array<{ pattern: RegExp; receiver: Receiver }> = [
  {
    pattern: /aspmx\.l\.google\.com|googlemail\.com|google\.com$/i,
    receiver: 'Google',
  },
  {
    pattern:
      /protection\.outlook\.com|mail\.protection\.outlook|outlook\.com$/i,
    receiver: 'Microsoft',
  },
  { pattern: /yahoodns\.net|yahoo\.com$|aol\.com$/i, receiver: 'Yahoo/AOL' },
]

export function domainOf(email: string): string | null {
  const at = email.lastIndexOf('@')
  if (at < 0 || at === email.length - 1) return null
  return email
    .slice(at + 1)
    .trim()
    .toLowerCase()
}

/** Classify from the address alone, with no lookup. */
export function classifyByDomain(email: string): Receiver | null {
  const domain = domainOf(email)
  if (!domain) return null
  return CONSUMER_DOMAINS[domain] ?? null
}

export function classifyByMx(mxHosts: string[]): Receiver | null {
  for (const host of mxHosts) {
    for (const signature of MX_SIGNATURES) {
      if (signature.pattern.test(host)) return signature.receiver
    }
  }
  // MX records that resolved and match nothing known are genuinely some other
  // provider, which is different from not knowing.
  return mxHosts.length > 0 ? 'other' : null
}

/**
 * How many MX lookups to have in flight at once.
 *
 * Low, and deliberately so. Measured against 256 real recipient domains from
 * this estate:
 *
 *     concurrency 8    237/256 resolved   (93%)
 *     concurrency 64   213/256 resolved   (83%)
 *     concurrency 128  144/256 resolved   (56%)
 *
 * The extra failures are not dead domains — the same domains resolve at
 * concurrency 8, and a per-query resolver instance does not help, so this is
 * the upstream resolver shedding load rather than c-ares state. Pushing
 * concurrency up therefore does not make classification faster, it makes it
 * *wrong*: a live Workspace domain comes back `unknown` because we asked too
 * fast, and its sends leave Google's denominator while its bounces stay in
 * Google's numerator.
 *
 * Silent misclassification is the exact failure this whole increment exists to
 * remove, so accuracy wins. At 8 the backfill is slower, and the durable
 * `recipient_domain` cache means it is paid once.
 */
export const DEFAULT_MX_CONCURRENCY = 8

/**
 * Durable classification cache. `load` returns only the domains it holds.
 */
export interface ReceiverCache {
  load(domains: string[]): Promise<ReadonlyMap<string, Receiver>>
  save(entries: Array<{ domain: string; receiver: Receiver }>): Promise<void>
}

export interface MxResolver {
  /** MX hostnames for a domain, or an empty array when the lookup fails. */
  resolve(domain: string): Promise<string[]>
}

/**
 * Resolve every distinct recipient domain to a receiver.
 *
 * Per domain, not per message: 96,848 sends span a few thousand domains, so
 * the lookup count is three orders of magnitude smaller than the row count.
 *
 * A domain whose MX cannot be resolved becomes `unknown`, never `other`. That
 * distinction is the whole point: most recipients are corporate domains on
 * Workspace or Microsoft 365, which are indistinguishable from any other
 * domain by suffix. Bucketing an unresolvable domain as `other` would move its
 * sends out of Google's denominator while its bounces — labelled from the DSN,
 * where Google names itself — stayed in Google's numerator, inflating Google's
 * apparent bounce rate for no reason but a failed lookup.
 */
export async function classifyDomains(
  domains: string[],
  mx: MxResolver,
  concurrency = DEFAULT_MX_CONCURRENCY,
  cache?: ReceiverCache,
): Promise<Map<string, Receiver>> {
  const result = new Map<string, Receiver>()
  const candidates: string[] = []

  for (const domain of new Set(domains.map((d) => d.toLowerCase()))) {
    const known = CONSUMER_DOMAINS[domain]
    if (known) result.set(domain, known)
    else candidates.push(domain)
  }

  // A previously resolved domain is never re-asked.
  //
  // This is not an optimisation at the margins: recipient domains are almost
  // one-per-recipient here, so the lookup count tracks the send count. Without
  // the cache the backfill spends over two hours in DNS and the daily job
  // repeats a large share of it every night.
  const pending: string[] = []
  if (cache) {
    const cached = await cache.load(candidates)
    for (const domain of candidates) {
      const hit = cached.get(domain)
      // `unknown` is not a cache hit. It means the lookup failed, which is a
      // fact about that moment rather than about the domain, so it is retried.
      if (hit && hit !== 'unknown') result.set(domain, hit)
      else pending.push(domain)
    }
  } else {
    pending.push(...candidates)
  }

  // Resolved in parallel, in bounded waves.
  //
  // Sequentially this is the slowest thing in the run by two orders of
  // magnitude: one batch of 3,000 sends names roughly 1,500 distinct domains,
  // and at a few hundred milliseconds each that is half an hour of waiting per
  // batch with the database idle. Measured on the first backfill attempt, it
  // wrote zero rows in five minutes. The work is entirely network-bound, so
  // the bound is on the resolver's patience rather than ours.
  for (let i = 0; i < pending.length; i += concurrency) {
    const wave = pending.slice(i, i + concurrency)
    const resolved = await Promise.all(
      wave.map(async (domain) => {
        try {
          return [
            domain,
            classifyByMx(await mx.resolve(domain)) ?? 'unknown',
          ] as const
        } catch {
          return [domain, 'unknown'] as const
        }
      }),
    )
    for (const [domain, receiver] of resolved) result.set(domain, receiver)
    if (cache)
      await cache.save(resolved.map(([d, r]) => ({ domain: d, receiver: r })))
  }

  return result
}

// ============================================
// Projection
// ============================================

export interface OutboundMirror {
  id: string
  organizationId: string
  inboxId: string
  toAddress: string
  subject: string | null
  messageId: string | null
  campaignId: string | null
  receivedAt: Date
}

export interface SendLogRow {
  organizationId: string
  inboxId: string
  campaignId: string | null
  toEmail: string
  subject: string | null
  status: 'sent'
  provider: Receiver
  messageId: string
  sentAt: Date
  metadata: Record<string, unknown>
}

/**
 * Turn outbound mirrors into send-log rows.
 *
 * A mirror with no Message-ID is dropped rather than given a synthetic one.
 * The Message-ID is the only thing that can ever attribute a feedback-loop
 * complaint or a DSN back to a send, so a row without one is a row that can
 * never be resolved — and it would sit in the denominator forever, quietly
 * depressing every rate computed from it. In production all 96,848 mirrors
 * have one, so this drops nothing today and stays correct if that changes.
 */
export function projectSends(
  mirrors: OutboundMirror[],
  receivers: ReadonlyMap<string, Receiver>,
): { rows: SendLogRow[]; skippedNoMessageId: number } {
  const rows: SendLogRow[] = []
  let skipped = 0

  for (const mirror of mirrors) {
    if (!mirror.messageId) {
      skipped += 1
      continue
    }
    const domain = domainOf(mirror.toAddress)
    rows.push({
      organizationId: mirror.organizationId,
      inboxId: mirror.inboxId,
      campaignId: mirror.campaignId,
      toEmail: mirror.toAddress.toLowerCase(),
      subject: mirror.subject,
      status: 'sent',
      provider: domain ? (receivers.get(domain) ?? 'unknown') : 'unknown',
      messageId: mirror.messageId,
      sentAt: mirror.receivedAt,
      metadata: {
        // Says where the row came from, so a later real send path can be told
        // apart from this projection without guessing.
        source: 'inbound_email_mirror',
        inboundEmailId: mirror.id,
        recipientDomain: domain,
      },
    })
  }

  return { rows, skippedNoMessageId: skipped }
}

// ============================================
// Bounce attribution
// ============================================

export interface BounceRef {
  id: string
  recipientEmail: string
  createdAt: Date
  bounceType: string
}

export interface SendRef {
  id: string
  toEmail: string
  sentAt: Date
}

/**
 * How long after a send a DSN may still be attributed to it.
 *
 * Not a guess: measured on this estate, real rejections arrive about 4.8 hours
 * after the SMTP handoff, because the handoff is to our own relay and the
 * receiving provider's decision comes much later. Three days covers the tail
 * of deferred-then-failed without reaching back into the previous week's
 * sends to the same recipient.
 */
export const BOUNCE_ATTRIBUTION_WINDOW_MS = 72 * 60 * 60 * 1000

export interface Attribution {
  bounceId: string
  sendLogId: string
  /** Gap in milliseconds, kept so the heuristic can be audited later. */
  gapMs: number
}

/**
 * Match bounces to sends by recipient and time.
 *
 * This is a heuristic and is labelled as one. The correct join is on the
 * original Message-ID, which an RFC 3464 DSN carries and which `bounce_log`
 * does not currently store — a separate fix on the bounce parser. Until then
 * the nearest preceding send to the same recipient, inside the window, is the
 * best available answer, and it is right whenever a recipient was not mailed
 * twice inside three days.
 *
 * Each send is claimed at most once, so two bounces for one recipient cannot
 * both point at the same send and double-count it.
 */
export function attributeBounces(
  bounces: BounceRef[],
  sends: SendRef[],
): { attributions: Attribution[]; unmatched: number } {
  const byRecipient = new Map<string, SendRef[]>()
  for (const send of sends) {
    const key = send.toEmail.toLowerCase()
    const list = byRecipient.get(key)
    if (list) list.push(send)
    else byRecipient.set(key, [send])
  }
  for (const list of byRecipient.values()) {
    list.sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())
  }

  const claimed = new Set<string>()
  const attributions: Attribution[] = []
  let unmatched = 0

  // Oldest bounce first, so the earliest bounce claims the earliest plausible
  // send rather than a later one stealing it.
  const ordered = [...bounces].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
  )

  for (const bounce of ordered) {
    const candidates = byRecipient.get(bounce.recipientEmail.toLowerCase())
    if (!candidates) {
      unmatched += 1
      continue
    }

    const match = candidates.find((send) => {
      if (claimed.has(send.id)) return false
      const gap = bounce.createdAt.getTime() - send.sentAt.getTime()
      return gap >= 0 && gap <= BOUNCE_ATTRIBUTION_WINDOW_MS
    })

    if (!match) {
      unmatched += 1
      continue
    }

    claimed.add(match.id)
    attributions.push({
      bounceId: bounce.id,
      sendLogId: match.id,
      gapMs: bounce.createdAt.getTime() - match.sentAt.getTime(),
    })
  }

  return { attributions, unmatched }
}

// ============================================
// Daily rollup
// ============================================

export interface DailyCount {
  date: string
  provider: Receiver
  sent: number
  bounced: number
}

export interface ProviderDay {
  date: string
  provider: Receiver
  sent: number
  delivered: number
  bounced: number
  deliveryRate: number
}

/**
 * Turn per-day counts into the rollup rows.
 *
 * `delivered` is sent minus bounced, and that is an upper bound rather than an
 * observation: a message accepted by the receiving MTA and then filed in spam
 * counts as delivered here, because nothing in an SMTP transaction can tell
 * the difference. The field is named as the schema names it; what it means is
 * "not rejected". Google Postmaster is what turns this into real delivery
 * data, and that is the next increment.
 *
 * `unknown` is carried through rather than folded into `other` so that a bad
 * classification rate is visible instead of being laundered into a bucket that
 * looks like a real answer.
 */
export function rollupDaily(counts: DailyCount[]): ProviderDay[] {
  return counts.map((count) => {
    const delivered = Math.max(0, count.sent - count.bounced)
    return {
      date: count.date,
      provider: count.provider,
      sent: count.sent,
      delivered,
      bounced: count.bounced,
      deliveryRate: count.sent === 0 ? 0 : delivered / count.sent,
    }
  })
}

// ============================================
// Ports and orchestration
// ============================================

export interface SendTelemetryDeps {
  /** Outbound mirrors not yet projected, oldest first. */
  fetchUnprojectedMirrors(
    organizationId: string,
    batchSize: number,
  ): Promise<OutboundMirror[]>
  insertSendLogs(rows: SendLogRow[]): Promise<number>
  /** Bounces with no send-log link yet. */
  fetchUnattributedBounces(
    organizationId: string,
    since: Date,
  ): Promise<BounceRef[]>
  fetchSendsForRecipients(
    organizationId: string,
    recipients: string[],
    since: Date,
  ): Promise<SendRef[]>
  linkBounces(attributions: Attribution[]): Promise<number>
  /**
   * Re-label rows written before their domain was classified. Returns how many
   * were corrected.
   */
  reclassifyUnknownSends?(organizationId: string): Promise<number>
  countDaily(organizationId: string, since: Date): Promise<DailyCount[]>
  writeProviderDays(
    organizationId: string,
    days: ProviderDay[],
  ): Promise<number>
  /** Only `classifyRecipientDomains` uses this; the projection never resolves. */
  mx: MxResolver
  receiverCache?: ReceiverCache
  now(): Date
  log(
    level: 'info' | 'warn' | 'error',
    message: string,
    meta?: Record<string, unknown>,
  ): void
}

export interface TelemetrySummary {
  mirrorsRead: number
  sendsWritten: number
  skippedNoMessageId: number
  bouncesLinked: number
  bouncesUnmatched: number
  providerDaysWritten: number
  domainsClassified: number
  unknownDomains: number
  sendsReclassified: number
}

/**
 * Project mirrors, attribute bounces, and roll the result up by provider.
 *
 * Batched and resumable: the projection reads only mirrors with no send-log
 * row yet, so a run that dies partway leaves the rest for the next one and a
 * re-run costs nothing. Backfilling 96,848 rows in one transaction would be
 * the kind of long-held write that the pooler eventually kills.
 */
export async function runSendTelemetry(
  deps: SendTelemetryDeps,
  organizationId: string,
  options: {
    batchSize?: number
    maxBatches?: number
    lookbackDays?: number
    dryRun?: boolean
  } = {},
): Promise<TelemetrySummary> {
  const batchSize = options.batchSize ?? 2000
  const maxBatches = options.maxBatches ?? 100
  const lookbackDays = options.lookbackDays ?? 90
  const dryRun = options.dryRun ?? false

  const summary: TelemetrySummary = {
    mirrorsRead: 0,
    sendsWritten: 0,
    skippedNoMessageId: 0,
    bouncesLinked: 0,
    bouncesUnmatched: 0,
    providerDaysWritten: 0,
    domainsClassified: 0,
    unknownDomains: 0,
    sendsReclassified: 0,
  }

  // Cached across batches. Without this a 96,848-row backfill would resolve
  // the same few thousand domains once per batch.
  const receivers = new Map<string, Receiver>()

  for (let batch = 0; batch < maxBatches; batch += 1) {
    const mirrors = await deps.fetchUnprojectedMirrors(
      organizationId,
      batchSize,
    )
    if (mirrors.length === 0) break
    summary.mirrorsRead += mirrors.length

    // Cache lookups only — the projection never resolves.
    //
    // Classification is thousands of DNS queries with almost no database work;
    // this pass is bulk inserts with none at all. Interleaving them is what
    // killed the first two backfills: the pool could not hand out a connection
    // for a write while lookups were in flight, and the run died on an acquire
    // timeout. `classifyRecipientDomains` is the only thing that touches DNS,
    // and it runs first.
    //
    // A domain the cache does not hold becomes `unknown`, which is the honest
    // label for "not classified yet" and is reported in the summary rather
    // than being quietly folded into `other`.
    const needed = [
      ...new Set(
        mirrors
          .map((m) => domainOf(m.toAddress))
          .filter(
            (d): d is string => Boolean(d) && !receivers.has(d as string),
          ),
      ),
    ]
    if (needed.length > 0) {
      for (const domain of needed) {
        const consumer = CONSUMER_DOMAINS[domain]
        if (consumer) receivers.set(domain, consumer)
      }
      const stillNeeded = needed.filter((d) => !receivers.has(d))
      if (stillNeeded.length > 0 && deps.receiverCache) {
        const cached = await deps.receiverCache.load(stillNeeded)
        for (const domain of stillNeeded) {
          receivers.set(domain, cached.get(domain) ?? 'unknown')
        }
      } else {
        for (const domain of stillNeeded) receivers.set(domain, 'unknown')
      }
    }

    const { rows, skippedNoMessageId } = projectSends(mirrors, receivers)
    summary.skippedNoMessageId += skippedNoMessageId

    if (!dryRun && rows.length > 0) {
      summary.sendsWritten += await deps.insertSendLogs(rows)
    } else {
      summary.sendsWritten += rows.length
    }

    // A short batch means the source is exhausted. On a dry run nothing is
    // written, so the same rows would come back forever — stop after one.
    if (mirrors.length < batchSize || dryRun) break
  }

  summary.domainsClassified = receivers.size
  summary.unknownDomains = [...receivers.values()].filter(
    (r) => r === 'unknown',
  ).length

  // Before any rollup: rows projected ahead of their domain's classification
  // are still labelled `unknown`, and the projection will never revisit them.
  if (!dryRun && deps.reclassifyUnknownSends) {
    summary.sendsReclassified =
      await deps.reclassifyUnknownSends(organizationId)
  }

  const since = new Date(
    deps.now().getTime() - lookbackDays * 24 * 60 * 60 * 1000,
  )

  const bounces = await deps.fetchUnattributedBounces(organizationId, since)
  if (bounces.length > 0) {
    const recipients = [
      ...new Set(bounces.map((b) => b.recipientEmail.toLowerCase())),
    ]
    const sends = await deps.fetchSendsForRecipients(
      organizationId,
      recipients,
      new Date(since.getTime() - BOUNCE_ATTRIBUTION_WINDOW_MS),
    )
    const { attributions, unmatched } = attributeBounces(bounces, sends)
    summary.bouncesUnmatched = unmatched
    summary.bouncesLinked = dryRun
      ? attributions.length
      : await deps.linkBounces(attributions)
  }

  const counts = await deps.countDaily(organizationId, since)
  const days = rollupDaily(counts)
  summary.providerDaysWritten = dryRun
    ? days.length
    : await deps.writeProviderDays(organizationId, days)

  return summary
}

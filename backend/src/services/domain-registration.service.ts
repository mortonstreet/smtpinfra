/**
 * Registrar state for every domain in the account: when it expires, whether it
 * renews itself, and whether it is configured the way we think it is.
 *
 * This exists because asking the registrar live was not enough. The answer was
 * already reachable — `listPorkbunDomains` has returned `expireDate` and
 * `autoRenew` the whole time — but it was only ever on screen while somebody
 * had the page open, and the domains page never rendered either field. So
 * thirteen domains lapsed on 2026-09-10, fifty-two mailboxes went dark, and the
 * platform had no opinion about it for eleven days.
 *
 * The fix is not a better API call. It is a row, a schedule, and a threshold.
 *
 * Collaborators arrive as arguments, matching `public-api.service.ts`: the
 * classification below is the part that decides whether anyone gets woken up,
 * and it should be testable without a registrar account.
 */

// ============================================
// Ports
// ============================================

/** A domain as a registrar reports it. Normalized away from Porkbun's shapes. */
export interface RegistrarDomain {
  domain: string
  status: string | null
  expiresAt: Date | null
  registeredAt: Date | null
  autoRenew: boolean
  securityLock: boolean
  whoisPrivacy: boolean
  labels: unknown[]
}

export interface RegistrarClient {
  /** The registrar's name, stored on each row so a second one can be added. */
  readonly name: string
  listDomains(): Promise<RegistrarDomain[]>
  getNameservers(domain: string): Promise<string[]>
}

export interface RegistrationRecord {
  domain: string
  registrar: string
  domainId: string | null
  status: string
  expiresAt: Date | null
  registeredAt: Date | null
  autoRenew: boolean
  securityLock: boolean
  whoisPrivacy: boolean
  labels: unknown[]
  riskLevel: RiskLevel
  daysToExpiry: number | null
  inScope: boolean
  scopeReason: string
  lastSyncedAt: Date
}

export interface RegistrationStore {
  /** Upserts on (organizationId, domain). Returns how many rows were new. */
  upsertMany(
    organizationId: string,
    records: RegistrationRecord[],
  ): Promise<{ inserted: number; updated: number }>
  /** Maps a lowercase domain name to the platform domain id, when there is one. */
  platformDomainIds(organizationId: string): Promise<Map<string, string>>
  list(
    organizationId: string,
    filters?: {
      riskLevels?: RiskLevel[]
      registrar?: string
      inScope?: boolean
    },
  ): Promise<StoredRegistration[]>
  setNameservers(
    organizationId: string,
    domain: string,
    nameservers: string[],
    syncedAt: Date,
  ): Promise<void>
  /** Rows the registrar no longer lists — sold, transferred or dropped. */
  deleteMissing(
    organizationId: string,
    registrar: string,
    keepDomains: string[],
  ): Promise<number>
}

export interface StoredRegistration extends RegistrationRecord {
  id: string
  nameservers: string[]
  nameserversSyncedAt: Date | null
  inboxCount?: number
}

export interface AlertSink {
  /**
   * Reconcile the open alert set against what is currently true.
   *
   * Not just "file these". An alert has to be able to go away: renew a domain
   * and its `domain_expiring` should close on the next sweep, or the list only
   * ever grows and stops meaning anything. Reclassifying a domain as parked has
   * the same effect — the condition stopped applying, so the alert should stop
   * standing.
   *
   * Returns both numbers because they diverge: on a steady-state day nothing is
   * filed and nothing resolves, which is the good case and should read as one.
   */
  raise(alerts: ExpiryAlert[]): Promise<{ filed: number; resolved: number }>
}

export interface DomainRegistrationDeps {
  registrar: RegistrarClient
  store: RegistrationStore
  alerts: AlertSink
  /** Which domains are worth renewing. Defaults to `DEFAULT_SCOPE`. */
  scope?: ScopeConfig
  /** The platform's own DNS zone, always in scope. */
  platformZone?: string | null
  clock: { now(): Date }
  log: {
    info(obj: unknown, msg?: string): void
    warn(obj: unknown, msg?: string): void
    error(obj: unknown, msg?: string): void
  }
}

// ============================================
// Classification
// ============================================

export type RiskLevel = 'expired' | 'critical' | 'warning' | 'ok' | 'unknown'

/**
 * Days of warning before expiry at each level.
 *
 * `CRITICAL_DAYS` is 14 rather than 7 because a lapsed .com is not instantly
 * lost but is instantly *off* — clientHold takes the domain out of DNS on the
 * expiry date, so the window that matters is the one before it, not the
 * redemption period after. Fourteen days is enough to notice, chase a failed
 * card, and have the charge retry.
 */
export const CRITICAL_DAYS = 14
export const WARNING_DAYS = 30

const MS_PER_DAY = 86_400_000

export function daysUntil(expiresAt: Date, now: Date): number {
  // Whole days, floored from the start of the current UTC day, so a domain does
  // not flip between 1 and 0 depending on the hour a sweep happens to run.
  const startOfToday = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  )
  return Math.floor((expiresAt.getTime() - startOfToday) / MS_PER_DAY)
}

/**
 * Bucket a registration by how urgent its renewal is.
 *
 * The registrar's own status wins when it says EXPIRED: Porkbun reported
 * EXPIRED for domains whose `expireDate` had only just passed, and trusting the
 * date alone would have called them `critical` for another day.
 */
export function classify(
  input: { status: string | null; expiresAt: Date | null },
  now: Date,
): { riskLevel: RiskLevel; daysToExpiry: number | null } {
  const normalizedStatus = (input.status ?? '').trim().toUpperCase()

  if (!input.expiresAt) {
    return {
      riskLevel: normalizedStatus === 'EXPIRED' ? 'expired' : 'unknown',
      daysToExpiry: null,
    }
  }

  const days = daysUntil(input.expiresAt, now)

  if (normalizedStatus === 'EXPIRED' || days < 0) {
    return { riskLevel: 'expired', daysToExpiry: days }
  }
  if (days <= CRITICAL_DAYS)
    return { riskLevel: 'critical', daysToExpiry: days }
  if (days <= WARNING_DAYS) return { riskLevel: 'warning', daysToExpiry: days }
  return { riskLevel: 'ok', daysToExpiry: days }
}

// ============================================
// Scope
// ============================================

/**
 * Which domains this platform actually cares about renewing.
 *
 * The registrar account holds 166 names; only about half are production
 * sending estate. The rest are parked brands, a sports project, an investor
 * batch — they expire, and nobody needs waking at 3am about it. Alerting on all
 * of them buries the ones that carry mailboxes, which is the failure mode this
 * whole feature was built to avoid, just inverted.
 *
 * Three ways in, checked in this order:
 *
 *  1. It carries mailboxes here. Not a judgement call — if the platform sends
 *     from it, its renewal is operational.
 *  2. It is the platform's own DNS zone. `smtpinfra.com` is not a sending
 *     brand and would fail every brand test, but ns1/ns2 and all twelve mx
 *     hostnames live under it. If it lapses, every domain delegated to those
 *     nameservers goes dark at once — it is the single most important renewal
 *     in the account.
 *  3. It matches a tracked brand.
 */
export interface ScopeConfig {
  /** Brand stems, lowercase. Matched against the domain and a vowel-stripped form. */
  brands: string[]
  /** Always in scope regardless of brand — the platform's own zone lives here. */
  alwaysInclude: string[]
  /** Always out, even if a brand matches. Wins over everything but rule 1. */
  alwaysExclude: string[]
}

export const DEFAULT_SCOPE: ScopeConfig = {
  brands: ['morton', 'revcenter'],
  alwaysInclude: [],
  alwaysExclude: [],
}

/**
 * Fold the cosmetic variation out of a label.
 *
 * The estate spells its brands several ways on purpose — `m0rtonstreet`,
 * `1mortonstreet`, `7morton`, `mortonstr` — because that is what is left when
 * the good names are taken. Digits stand in for letters and vowels get dropped,
 * so a literal substring test on the raw label misses most of the family.
 */
function foldLeet(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/8/g, 'b')
}

function stripVowels(value: string): string {
  return value.replace(/[aeiou]/g, '')
}

export interface ScopeVerdict {
  inScope: boolean
  /** Why, in a few words, so a row in the UI can explain itself. */
  reason: string
}

export function classifyScope(
  domain: string,
  context: { linkedToPlatform: boolean; platformZone?: string | null },
  config: ScopeConfig = DEFAULT_SCOPE,
): ScopeVerdict {
  const normalized = normalizeDomain(domain)

  // Rule 1 outranks an explicit exclusion: a domain the platform is actively
  // sending from is operational whatever anyone put on a list.
  if (context.linkedToPlatform) {
    return { inScope: true, reason: 'carries mailboxes' }
  }

  const zone = context.platformZone
    ? normalizeDomain(context.platformZone)
    : null
  if (zone && normalized === zone) {
    return { inScope: true, reason: 'platform DNS zone' }
  }

  const include = config.alwaysInclude.map(normalizeDomain)
  if (include.includes(normalized)) {
    return { inScope: true, reason: 'explicitly included' }
  }

  const exclude = config.alwaysExclude.map(normalizeDomain)
  if (exclude.includes(normalized)) {
    return { inScope: false, reason: 'explicitly excluded' }
  }

  // Match on the label only. Matching the whole name would let a TLD or a
  // hyphenated suffix carry a brand stem it does not really belong to.
  const label = normalized.split('.')[0] ?? normalized
  const folded = foldLeet(label)
  const squeezed = stripVowels(folded)

  for (const brand of config.brands) {
    const brandFolded = foldLeet(brand)
    if (folded.includes(brandFolded)) {
      return { inScope: true, reason: `${brand} brand` }
    }
    // The compressed spellings: mrtnstrt, mrtnstreet. Guarded at 4 characters
    // because a shorter vowel-stripped stem matches far too much.
    const brandSqueezed = stripVowels(brandFolded)
    if (brandSqueezed.length >= 4 && squeezed.includes(brandSqueezed)) {
      return { inScope: true, reason: `${brand} brand (compressed)` }
    }
  }

  return { inScope: false, reason: 'not a tracked brand' }
}

// ============================================
// Alerts
// ============================================

export interface ExpiryAlert {
  type: string
  severity: 'critical' | 'warning' | 'info'
  resourceType: 'domain_registration'
  resourceId: string
  message: string
  details: Record<string, unknown>
}

/**
 * Turn registrations into things worth waking someone for.
 *
 * Two of these are ordinary. The third is the one this whole feature exists
 * for: a domain with auto-renew **on** that expired anyway. That is not a
 * configuration mistake anybody can fix by toggling a setting — it means the
 * charge failed — and it is what happened to eleven of the thirteen. An alert
 * that just says "expired" invites exactly the wrong response, so it is a
 * separate type with its own wording.
 */
export function buildExpiryAlerts(
  registrations: StoredRegistration[],
  now: Date,
): ExpiryAlert[] {
  const alerts: ExpiryAlert[] = []

  for (const reg of registrations) {
    // A parked brand lapsing is not an incident. Filtering here rather than at
    // the query keeps the rule in one place and keeps the stored row visible in
    // the UI — out of scope means "do not wake anyone", not "do not show".
    if (!reg.inScope) continue

    const { riskLevel, daysToExpiry } = classify(reg, now)
    const mailboxes = reg.inboxCount ?? 0
    const attached = reg.domainId !== null

    const details = {
      domain: reg.domain,
      registrar: reg.registrar,
      expiresAt: reg.expiresAt?.toISOString() ?? null,
      daysToExpiry,
      autoRenew: reg.autoRenew,
      mailboxes,
      attachedToPlatform: attached,
    }

    if (riskLevel === 'expired' && reg.autoRenew) {
      alerts.push({
        type: 'domain_renewal_failed',
        severity: 'critical',
        resourceType: 'domain_registration',
        resourceId: reg.domain,
        message:
          `${reg.domain} expired with auto-renew enabled — the renewal charge ` +
          `failed. Check the payment method on the ${reg.registrar} account; ` +
          `toggling auto-renew will not fix it.` +
          (mailboxes ? ` ${mailboxes} mailboxes are affected.` : ''),
        details,
      })
      continue
    }

    if (riskLevel === 'expired') {
      alerts.push({
        type: 'domain_expired',
        severity: 'critical',
        resourceType: 'domain_registration',
        resourceId: reg.domain,
        message:
          `${reg.domain} has expired and is no longer resolving.` +
          (mailboxes ? ` ${mailboxes} mailboxes are dark.` : ''),
        details,
      })
      continue
    }

    if (riskLevel === 'critical') {
      alerts.push({
        type: 'domain_expiring',
        severity: 'critical',
        resourceType: 'domain_registration',
        resourceId: reg.domain,
        message:
          `${reg.domain} expires in ${daysToExpiry} days` +
          (reg.autoRenew
            ? ' (auto-renew is on, but verify the payment method succeeded).'
            : ' and auto-renew is OFF.') +
          (mailboxes ? ` ${mailboxes} mailboxes depend on it.` : ''),
        details,
      })
      continue
    }

    // A domain more than a month out but with no auto-renew is not urgent, and
    // saying so every day would train people to ignore the channel. It is
    // raised once, as info, only when mailboxes actually depend on it.
    if (riskLevel === 'warning' && !reg.autoRenew) {
      alerts.push({
        type: 'domain_autorenew_off',
        severity: 'warning',
        resourceType: 'domain_registration',
        resourceId: reg.domain,
        message: `${reg.domain} expires in ${daysToExpiry} days with auto-renew off.`,
        details,
      })
    }
  }

  return alerts
}

// ============================================
// Sync
// ============================================

export interface SyncResult {
  registrar: string
  /** Everything the registrar listed, in scope or not. */
  fetched: number
  /** The subset worth renewing — what `byRisk` and the alerts are about. */
  inScope: number
  inserted: number
  updated: number
  removed: number
  linkedToPlatform: number
  byRisk: Record<RiskLevel, number>
  /** Newly filed this run. Zero on a steady-state day, which is the good case. */
  alertsRaised: number
  /** Closed this run because the condition stopped applying — renewed, or parked. */
  alertsResolved: number
  /** Conditions currently worth alerting on, filed this run or already open. */
  alertsOutstanding: number
}

/**
 * Pull the registrar's list, classify it, store it, and alert on what matters.
 *
 * Cheap on purpose: the registrar's listAll is one paginated call for the whole
 * account, so this is safe to run daily without thinking about rate limits.
 * Nameserver enrichment is deliberately not part of it — see
 * `syncNameservers`.
 */
export async function syncRegistrations(
  deps: DomainRegistrationDeps,
  organizationId: string,
  options: { raiseAlerts?: boolean; pruneMissing?: boolean } = {},
): Promise<SyncResult> {
  const now = deps.clock.now()
  const fetched = await deps.registrar.listDomains()
  const platformIds = await deps.store.platformDomainIds(organizationId)

  const byRisk: Record<RiskLevel, number> = {
    expired: 0,
    critical: 0,
    warning: 0,
    ok: 0,
    unknown: 0,
  }

  let linkedToPlatform = 0
  let inScopeCount = 0

  const records: RegistrationRecord[] = fetched.map((item) => {
    const domain = normalizeDomain(item.domain)
    const { riskLevel, daysToExpiry } = classify(item, now)

    const domainId = platformIds.get(domain) ?? null
    if (domainId) linkedToPlatform += 1

    const scope = classifyScope(
      domain,
      { linkedToPlatform: domainId !== null, platformZone: deps.platformZone },
      deps.scope ?? DEFAULT_SCOPE,
    )
    if (scope.inScope) inScopeCount += 1

    // Only in-scope domains count toward the risk totals. A parked brand in the
    // expired bucket makes the number that should drive action unreadable.
    if (scope.inScope) byRisk[riskLevel] += 1

    return {
      domain,
      registrar: deps.registrar.name,
      domainId,
      status: (item.status ?? 'unknown').trim() || 'unknown',
      expiresAt: item.expiresAt,
      registeredAt: item.registeredAt,
      autoRenew: item.autoRenew,
      securityLock: item.securityLock,
      whoisPrivacy: item.whoisPrivacy,
      labels: item.labels ?? [],
      riskLevel,
      daysToExpiry,
      inScope: scope.inScope,
      scopeReason: scope.reason,
      lastSyncedAt: now,
    }
  })

  const { inserted, updated } = await deps.store.upsertMany(
    organizationId,
    records,
  )

  let removed = 0
  if (options.pruneMissing !== false) {
    removed = await deps.store.deleteMissing(
      organizationId,
      deps.registrar.name,
      records.map((r) => r.domain),
    )
  }

  let alertsRaised = 0
  let alertsResolved = 0
  let alertsOutstanding = 0
  if (options.raiseAlerts !== false) {
    const stored = await deps.store.list(organizationId, {
      registrar: deps.registrar.name,
      inScope: true,
    })
    const alerts = buildExpiryAlerts(stored, now)
    alertsOutstanding = alerts.length
    // Called even when the list is empty — that is exactly when everything
    // outstanding needs closing.
    const outcome = await deps.alerts.raise(alerts)
    alertsRaised = outcome.filed
    alertsResolved = outcome.resolved
  }

  deps.log.info(
    {
      organizationId,
      registrar: deps.registrar.name,
      fetched: records.length,
      inScope: inScopeCount,
      inserted,
      updated,
      removed,
      byRisk,
      alertsRaised,
      alertsResolved,
      alertsOutstanding,
    },
    'domain-registration: sync complete',
  )

  return {
    registrar: deps.registrar.name,
    fetched: records.length,
    inScope: inScopeCount,
    inserted,
    updated,
    removed,
    linkedToPlatform,
    byRisk,
    alertsRaised,
    alertsResolved,
    alertsOutstanding,
  }
}

/**
 * Fill in nameservers, one registrar call per domain.
 *
 * Split out from the daily sweep because the cost profile is completely
 * different: listAll is one call for the account, this is one call per domain —
 * 166 of them today. Run it when delegation is the question being asked, not on
 * a timer.
 */
export async function syncNameservers(
  deps: DomainRegistrationDeps,
  organizationId: string,
  options: { domains?: string[]; onlyPlatformDomains?: boolean } = {},
): Promise<{ checked: number; failed: string[] }> {
  const stored = await deps.store.list(organizationId)

  const wanted = options.domains?.map(normalizeDomain)
  const targets = stored.filter((reg) => {
    if (wanted) return wanted.includes(reg.domain)
    if (options.onlyPlatformDomains) return reg.domainId !== null
    return true
  })

  const failed: string[] = []
  let checked = 0

  for (const reg of targets) {
    try {
      const nameservers = await deps.registrar.getNameservers(reg.domain)
      await deps.store.setNameservers(
        organizationId,
        reg.domain,
        nameservers,
        deps.clock.now(),
      )
      checked += 1
    } catch (error) {
      // One domain failing must not abandon the rest of the sweep.
      failed.push(reg.domain)
      deps.log.warn(
        { domain: reg.domain, err: error },
        'domain-registration: nameserver lookup failed',
      )
    }
  }

  return { checked, failed }
}

// ============================================
// Queries
// ============================================

export interface RegistrationSummary {
  /** In-scope domains. Every other figure here is about these. */
  total: number
  /** Everything the registrar holds, including parked names. */
  totalAtRegistrar: number
  attachedToPlatform: number
  byRisk: Record<RiskLevel, number>
  autoRenewOff: number
  /** Expired despite auto-renew — a billing failure, not a settings mistake. */
  renewalFailures: number
  mailboxesAtRisk: number
  nextExpiry: { domain: string; expiresAt: Date; daysToExpiry: number } | null
  lastSyncedAt: Date | null
}

export async function getRegistrationSummary(
  deps: DomainRegistrationDeps,
  organizationId: string,
): Promise<RegistrationSummary> {
  const now = deps.clock.now()
  const all = await deps.store.list(organizationId)
  // Everything below is about the estate worth renewing. The registrar total is
  // kept alongside so the UI can say "113 of 166" rather than silently
  // shrinking the account.
  const rows = all.filter((r) => r.inScope)

  const byRisk: Record<RiskLevel, number> = {
    expired: 0,
    critical: 0,
    warning: 0,
    ok: 0,
    unknown: 0,
  }

  let attachedToPlatform = 0
  let autoRenewOff = 0
  let renewalFailures = 0
  let mailboxesAtRisk = 0
  let nextExpiry: RegistrationSummary['nextExpiry'] = null
  let lastSyncedAt: Date | null = null

  for (const reg of rows) {
    const { riskLevel, daysToExpiry } = classify(reg, now)
    byRisk[riskLevel] += 1

    if (reg.domainId) attachedToPlatform += 1
    if (!reg.autoRenew) autoRenewOff += 1
    if (riskLevel === 'expired' && reg.autoRenew) renewalFailures += 1

    if (riskLevel === 'expired' || riskLevel === 'critical') {
      mailboxesAtRisk += reg.inboxCount ?? 0
    }

    // The soonest *upcoming* expiry, not the soonest date. Already-lapsed
    // domains hold the earliest dates in the account, so taking the minimum
    // reported "next expiry: usemortonstreet.com in -11 days" — a fact about
    // the past that tells nobody what to renew next. Expired domains are
    // counted in `byRisk.expired`, which is where they belong.
    if (
      reg.expiresAt &&
      daysToExpiry !== null &&
      riskLevel !== 'expired' &&
      (!nextExpiry || reg.expiresAt < nextExpiry.expiresAt)
    ) {
      nextExpiry = {
        domain: reg.domain,
        expiresAt: reg.expiresAt,
        daysToExpiry,
      }
    }

    if (!lastSyncedAt || reg.lastSyncedAt > lastSyncedAt) {
      lastSyncedAt = reg.lastSyncedAt
    }
  }

  return {
    total: rows.length,
    totalAtRegistrar: all.length,
    attachedToPlatform,
    byRisk,
    autoRenewOff,
    renewalFailures,
    mailboxesAtRisk,
    nextExpiry,
    lastSyncedAt,
  }
}

export async function listRegistrations(
  deps: DomainRegistrationDeps,
  organizationId: string,
  filters: {
    riskLevels?: RiskLevel[]
    registrar?: string
    inScope?: boolean
  } = {},
): Promise<StoredRegistration[]> {
  return deps.store.list(organizationId, filters)
}

export function normalizeDomain(value: string): string {
  return value.trim().toLowerCase().replace(/\.+$/, '')
}

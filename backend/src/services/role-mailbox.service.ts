/**
 * The report mailboxes every sending domain is supposed to have.
 *
 * Three addresses, two reasons:
 *
 *  - `dmarc@` — every domain has published `rua=mailto:dmarc@<domain>` since it
 *    was provisioned, and no such mailbox has ever existed. Google, Microsoft
 *    and Yahoo have been sending daily aggregate reports to an address that
 *    bounces. That is the richest free deliverability signal there is, and the
 *    platform has thrown away every copy of it.
 *  - `postmaster@` and `abuse@` — required by RFC 2142. A domain that rejects
 *    them is a domain that looks unattended, and several receivers score that.
 *
 * Selection is the part with judgement in it, so it is pure and tested. The
 * provisioning itself is an SSH call per mailbox, which belongs in deps.
 */

export const ROLE_ADDRESSES = {
  dmarc: 'dmarc',
  postmaster: 'postmaster',
  abuse: 'abuse',
} as const

export type RoleName = keyof typeof ROLE_ADDRESSES

/** Stored on `ingest_mailbox.role`. */
export const ROLE_KIND: Record<RoleName, string> = {
  dmarc: 'dmarc_rua',
  postmaster: 'postmaster',
  abuse: 'abuse',
}

export interface RoleMailboxCandidate {
  domainId: string
  domain: string
  serverId: string
  organizationId: string
  /** Registrar risk, when the domain is in the registrar account. */
  domainRiskLevel: string | null
  /** Whether the domain's DNS currently verifies. */
  verifiedAt: Date | null
  /** Addresses that already exist for this domain. */
  existingRoleAddresses: string[]
}

export interface PlannedMailbox {
  domainId: string
  domain: string
  serverId: string
  organizationId: string
  role: RoleName
  address: string
  kind: string
}

export interface SkippedDomain {
  domain: string
  reason: string
}

export interface RoleMailboxPlan {
  create: PlannedMailbox[]
  skipped: SkippedDomain[]
  alreadyPresent: number
}

/**
 * Decide which role mailboxes to create.
 *
 * Expired domains are skipped deliberately. They are on registrar hold with no
 * DNS at all, so nothing can route mail to them and a mailbox there would be an
 * address that cannot receive — the same empty gesture as the `rua=` record
 * that started this. They become eligible again the moment the domain renews,
 * because the plan is recomputed from current state rather than stored.
 */
export function planRoleMailboxes(
  candidates: RoleMailboxCandidate[],
  roles: RoleName[],
): RoleMailboxPlan {
  const create: PlannedMailbox[] = []
  const skipped: SkippedDomain[] = []
  let alreadyPresent = 0

  for (const c of candidates) {
    if (c.domainRiskLevel === 'expired') {
      skipped.push({
        domain: c.domain,
        reason: 'registration expired — the zone does not resolve',
      })
      continue
    }

    if (!c.verifiedAt) {
      skipped.push({
        domain: c.domain,
        reason: 'DNS not verified — mail would not route here yet',
      })
      continue
    }

    const existing = new Set(
      c.existingRoleAddresses.map((a) => a.trim().toLowerCase()),
    )

    for (const role of roles) {
      const address = `${ROLE_ADDRESSES[role]}@${c.domain}`.toLowerCase()
      if (existing.has(address)) {
        alreadyPresent += 1
        continue
      }
      create.push({
        domainId: c.domainId,
        domain: c.domain,
        serverId: c.serverId,
        organizationId: c.organizationId,
        role,
        address,
        kind: ROLE_KIND[role],
      })
    }
  }

  return { create, skipped, alreadyPresent }
}

/**
 * Order the work so the valuable half lands first.
 *
 * Provisioning goes over SSH at roughly eight mailboxes a minute behind a
 * global lock, so 225 of them is around half an hour during which the run may
 * be interrupted. `dmarc@` is the one that unlocks a data source; the RFC 2142
 * pair is hygiene. Sorting by role means an interrupted run still leaves every
 * domain reporting.
 */
export function orderByValue(planned: PlannedMailbox[]): PlannedMailbox[] {
  const rank: Record<RoleName, number> = { dmarc: 0, postmaster: 1, abuse: 2 }
  return [...planned].sort(
    (a, b) => rank[a.role] - rank[b.role] || a.domain.localeCompare(b.domain),
  )
}

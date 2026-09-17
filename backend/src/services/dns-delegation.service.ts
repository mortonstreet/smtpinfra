import { db } from '@/lib/db'
import logger from '@/lib/logger'
import * as porkbun from '@/integrations/porkbun.integration'
import {
  diffZone,
  resolveLiveNameserverIp,
} from '@/services/dns-mirror.service'
import type { MirrorTarget } from '@/services/dns-mirror.service'

/**
 * Point domains at the new nameservers, a few at a time, with a way back.
 *
 * Step 3 of the DNS migration. This is the first step that changes what the
 * internet sees, so it is deliberately the least clever code here: small
 * batches, the previous nameserver list recorded before each change, and a
 * verification pass between batches. Nothing is destroyed — the old
 * nameservers keep serving the whole time, which is what makes rollback a
 * single API call rather than a recovery operation.
 */

export interface DelegationRecord {
  domain: string
  previous: string[]
  next: string[]
  status: 'delegated' | 'skipped' | 'failed' | 'rolled-back'
  error?: string
}

export interface DelegationReport {
  attempted: number
  delegated: number
  skipped: number
  failed: DelegationRecord[]
  records: DelegationRecord[]
}

/**
 * Refuse to delegate a domain whose zone is not already correct on the pair.
 *
 * This is the check that makes batching meaningful. Delegating a domain whose
 * zone was never mirrored points it at nameservers that answer REFUSED for it,
 * which takes the domain off the internet entirely — worse than the mail
 * problem being solved.
 */
const zoneIsReady = async (
  domain: string,
  mirrors: MirrorTarget[],
  advertisedNameservers: string[],
): Promise<{ ready: boolean; reason?: string }> => {
  const liveIp = await resolveLiveNameserverIp(domain)
  if (!liveIp) {
    return { ready: false, reason: 'could not resolve its current nameserver' }
  }

  const diff = await diffZone(domain, liveIp, mirrors, advertisedNameservers)
  if (!diff.matched) {
    return {
      ready: false,
      reason:
        diff.error ??
        `zone differs from live on: ${Object.keys(diff.differences).join(', ')}`,
    }
  }

  return { ready: true }
}

/**
 * Delegate one batch.
 *
 * The previous nameserver list is read and stored *before* the change, per
 * domain. Registrar APIs do not keep history, so a rollback that has to guess
 * the old values is not a rollback — and these 90 domains do not all
 * necessarily share one previous list.
 */
export const delegateBatch = async (
  organizationId: string,
  domains: string[],
  mirrors: MirrorTarget[],
  advertisedNameservers: string[],
  options: { dryRun?: boolean } = {},
): Promise<DelegationReport> => {
  const credentials = await resolvePorkbunCredentials(organizationId)
  if (!credentials) {
    throw new Error(
      'No active Porkbun credentials. Register them first: pnpm cli:register-provider --provider=porkbun',
    )
  }

  const report: DelegationReport = {
    attempted: domains.length,
    delegated: 0,
    skipped: 0,
    failed: [],
    records: [],
  }

  for (const domain of domains) {
    const readiness = await zoneIsReady(domain, mirrors, advertisedNameservers)
    if (!readiness.ready) {
      const record: DelegationRecord = {
        domain,
        previous: [],
        next: advertisedNameservers,
        status: 'skipped',
        error: readiness.reason,
      }
      report.records.push(record)
      report.skipped += 1
      logger.warn(
        { domain, reason: readiness.reason },
        'Delegation skipped: zone is not ready on the new nameservers',
      )
      continue
    }

    let previous: string[] = []
    try {
      previous = await porkbun.getNameservers(credentials, domain)
    } catch (error) {
      const record: DelegationRecord = {
        domain,
        previous: [],
        next: advertisedNameservers,
        status: 'failed',
        error: `could not read current nameservers: ${String(error).slice(0, 150)}`,
      }
      report.records.push(record)
      report.failed.push(record)
      continue
    }

    if (sameSet(previous, advertisedNameservers)) {
      report.records.push({
        domain,
        previous,
        next: advertisedNameservers,
        status: 'skipped',
        error: 'already delegated',
      })
      report.skipped += 1
      continue
    }

    try {
      await porkbun.updateNameservers(
        credentials,
        domain,
        advertisedNameservers,
        { dryRun: options.dryRun ?? false },
      )

      const record: DelegationRecord = {
        domain,
        previous,
        next: advertisedNameservers,
        status: 'delegated',
      }
      report.records.push(record)
      report.delegated += 1

      // Persisted per domain, immediately. The previous nameserver list is the
      // only artefact that makes this reversible, and it exists nowhere else.
      await recordDelegation(organizationId, record)

      logger.info(
        { domain, previous, next: advertisedNameservers },
        'Delegated domain to the new nameservers',
      )
    } catch (error) {
      const record: DelegationRecord = {
        domain,
        previous,
        next: advertisedNameservers,
        status: 'failed',
        error: String(error).slice(0, 200),
      }
      report.records.push(record)
      report.failed.push(record)
    }
  }

  return report
}

/**
 * Put a domain back on the nameservers it had before.
 *
 * Reads the previous list from what `delegateBatch` stored rather than
 * accepting it as an argument, so a rollback cannot be told the wrong answer
 * by a caller working from stale notes.
 */
export const rollbackDelegation = async (
  organizationId: string,
  domain: string,
): Promise<DelegationRecord> => {
  const credentials = await resolvePorkbunCredentials(organizationId)
  if (!credentials) throw new Error('No active Porkbun credentials')

  const stored = await db
    .selectFrom('domain')
    .select(['dnsStatus'])
    .where('organizationId', '=', organizationId)
    .where('name', '=', domain)
    .executeTakeFirst()

  const previous = (
    (stored?.dnsStatus as { delegation?: { previous?: string[] } } | null)
      ?.delegation?.previous ?? []
  ).filter(Boolean)

  if (previous.length < 2) {
    throw new Error(
      `No recorded previous nameservers for ${domain}; refusing to guess. A registrar keeps no history, so the old list must come from what was stored at delegation time.`,
    )
  }

  await porkbun.updateNameservers(credentials, domain, previous)

  logger.warn({ domain, previous }, 'Rolled delegation back')

  return { domain, previous, next: previous, status: 'rolled-back' }
}

const recordDelegation = async (
  organizationId: string,
  record: DelegationRecord,
) => {
  const existing = await db
    .selectFrom('domain')
    .select(['id', 'dnsStatus'])
    .where('organizationId', '=', organizationId)
    .where('name', '=', record.domain)
    .executeTakeFirst()

  if (!existing) return

  const dnsStatus = {
    ...((existing.dnsStatus as Record<string, unknown>) ?? {}),
    delegation: {
      previous: record.previous,
      next: record.next,
      delegatedAt: new Date().toISOString(),
    },
  }

  await db
    .updateTable('domain')
    .set({ dnsStatus, updatedAt: new Date() })
    .where('id', '=', existing.id)
    .execute()
}

const sameSet = (a: string[], b: string[]) => {
  const norm = (v: string[]) =>
    [...new Set(v.map((x) => x.toLowerCase().replace(/\.$/, '')))].sort()
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b))
}

const resolvePorkbunCredentials = async (
  organizationId: string,
): Promise<porkbun.PorkbunCredentials | null> => {
  const infra = await import('@/services/infrastructure.service')
  const { decryptSecret } = await import('@/lib/secrets')

  const provider = await infra.resolveActiveProvider(organizationId, 'porkbun')
  if (!provider) return null

  const config = (provider.config ?? {}) as { apiKey?: string }
  const secretKey = decryptSecret(provider.encryptedApiKey)

  return {
    apiKey: config.apiKey ?? '',
    secretApiKey: secretKey,
  }
}

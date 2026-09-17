import * as domainRepository from '@/repositories/domain.repository'
import type { DomainBurnRow } from '@/repositories/domain.repository'

/**
 * Whether a domain's delivery is failing, and — critically — whether the cause
 * is the domain itself or the IP it shares with every other domain.
 *
 * Audited 2026-09-16: 78 domains on one IP all sat between 5% and 36% spam
 * blocks (mean 29.8%, stddev 5.35). That tight a clustering is an IP-level
 * reputation failure; a genuinely burned domain shows up as an outlier well
 * above its peers on the same IP. Reporting "90 burned domains" in that
 * situation sends you renaming domains while the actual fault is the IP.
 */
export type BurnState = 'healthy' | 'watch' | 'at_risk' | 'burned'

export type BurnCause = 'domain' | 'shared_ip' | 'none'

export interface DomainBurnAssessment {
  domainId: string
  domainName: string
  serverId: string
  serverIp: string
  sends: number
  bounces: number
  spamBlocks: number
  blocklistBounces: number
  hardBounces: number
  /** Spam blocks as a percentage of sends. */
  spamBlockRate: number
  /** Mean spam-block rate across every domain sharing this IP. */
  peerSpamBlockRate: number
  /** How many standard deviations this domain sits above its IP peers. */
  deviationFromPeers: number
  state: BurnState
  cause: BurnCause
  lastSpamBlockAt: Date | null
  summary: string
}

export interface IpBurnAssessment {
  serverId: string
  serverIp: string
  domains: number
  sends: number
  spamBlocks: number
  spamBlockRate: number
  state: BurnState
  /** True when the whole IP is failing, not a handful of its domains. */
  isSharedIpFailure: boolean
}

export interface DomainBurnReport {
  lookbackDays: number
  ips: IpBurnAssessment[]
  domains: DomainBurnAssessment[]
}

/** Below this many sends the rate is too noisy to act on. */
const MIN_SENDS_FOR_VERDICT = 50

const BURNED_RATE = 20
const AT_RISK_RATE = 10
const WATCH_RATE = 5

/** A domain must exceed its IP peers by this much to be blamed on its own. */
const PEER_DEVIATION_THRESHOLD = 2

const rate = (numerator: number, denominator: number): number =>
  denominator > 0 ? Math.round((numerator / denominator) * 1000) / 10 : 0

const classify = (spamBlockRate: number, sends: number): BurnState => {
  if (sends < MIN_SENDS_FOR_VERDICT) return 'healthy'
  if (spamBlockRate >= BURNED_RATE) return 'burned'
  if (spamBlockRate >= AT_RISK_RATE) return 'at_risk'
  if (spamBlockRate >= WATCH_RATE) return 'watch'
  return 'healthy'
}

const stddev = (values: number[]): number => {
  if (values.length < 2) return 0
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length
  const variance =
    values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length
  return Math.sqrt(variance)
}

const describe = (
  state: BurnState,
  cause: BurnCause,
  spamBlockRate: number,
  peerRate: number,
  serverIp: string,
): string => {
  if (state === 'healthy') return 'Delivering normally.'

  if (cause === 'shared_ip') {
    return `${spamBlockRate}% of sends are being blocked as spam, but every domain on ${serverIp} is failing at a similar rate (${peerRate}% average). The IP's reputation is the cause, not this domain — rotating the domain will not help.`
  }

  return `${spamBlockRate}% of sends are being blocked as spam, well above the ${peerRate}% average for other domains on ${serverIp}. This domain is failing on its own.`
}

const assessIp = (rows: DomainBurnRow[]): IpBurnAssessment => {
  const sends = rows.reduce((sum, r) => sum + Number(r.sends), 0)
  const spamBlocks = rows.reduce((sum, r) => sum + Number(r.spamBlocks), 0)
  const spamBlockRate = rate(spamBlocks, sends)

  const qualifying = rows.filter(
    (r) => Number(r.sends) >= MIN_SENDS_FOR_VERDICT,
  )
  const failing = qualifying.filter(
    (r) => rate(Number(r.spamBlocks), Number(r.sends)) >= AT_RISK_RATE,
  )

  return {
    serverId: rows[0].serverId,
    serverIp: rows[0].serverIp,
    domains: rows.length,
    sends,
    spamBlocks,
    spamBlockRate,
    state: classify(spamBlockRate, sends),
    // If most domains on the IP are failing, the IP is the problem.
    isSharedIpFailure:
      qualifying.length >= 3 && failing.length / qualifying.length >= 0.6,
  }
}

/**
 * Pure assessment over already-fetched rows, kept separate from the query so
 * the burn/no-burn judgement can be exercised directly against real data.
 */
export const assessDomainBurn = (
  rows: DomainBurnRow[],
  lookbackDays: number,
): DomainBurnReport => {
  const byIp = new Map<string, DomainBurnRow[]>()
  for (const row of rows) {
    const group = byIp.get(row.serverIp) ?? []
    group.push(row)
    byIp.set(row.serverIp, group)
  }

  const ips = [...byIp.values()].map(assessIp)
  const ipByAddress = new Map(ips.map((ip) => [ip.serverIp, ip]))

  const domains: DomainBurnAssessment[] = rows.map((row) => {
    const peers = byIp.get(row.serverIp) ?? [row]
    const peerRates = peers
      .filter(
        (p) =>
          p.domainId !== row.domainId &&
          Number(p.sends) >= MIN_SENDS_FOR_VERDICT,
      )
      .map((p) => rate(Number(p.spamBlocks), Number(p.sends)))

    const peerSpamBlockRate = peerRates.length
      ? Math.round(
          (peerRates.reduce((sum, r) => sum + r, 0) / peerRates.length) * 10,
        ) / 10
      : 0
    const peerStddev = stddev(peerRates)

    const sends = Number(row.sends)
    const spamBlockRate = rate(Number(row.spamBlocks), sends)
    const state = classify(spamBlockRate, sends)

    // Standard deviations above peers; falls back to a ratio when the peer
    // group is too uniform for a meaningful stddev.
    const deviationFromPeers =
      peerStddev > 0.5
        ? Math.round(((spamBlockRate - peerSpamBlockRate) / peerStddev) * 10) /
          10
        : peerSpamBlockRate > 0
          ? Math.round((spamBlockRate / peerSpamBlockRate - 1) * 10) / 10
          : 0

    const ip = ipByAddress.get(row.serverIp)
    let cause: BurnCause = 'none'
    if (state !== 'healthy') {
      cause =
        deviationFromPeers >= PEER_DEVIATION_THRESHOLD || !ip?.isSharedIpFailure
          ? 'domain'
          : 'shared_ip'
    }

    return {
      domainId: row.domainId,
      domainName: row.domainName,
      serverId: row.serverId,
      serverIp: row.serverIp,
      sends,
      bounces: Number(row.bounces),
      spamBlocks: Number(row.spamBlocks),
      blocklistBounces: Number(row.blocklistBounces),
      hardBounces: Number(row.hardBounces),
      spamBlockRate,
      peerSpamBlockRate,
      deviationFromPeers,
      state,
      cause,
      lastSpamBlockAt: row.lastSpamBlockAt,
      summary: describe(
        state,
        cause,
        spamBlockRate,
        peerSpamBlockRate,
        row.serverIp,
      ),
    }
  })

  domains.sort((a, b) => b.spamBlockRate - a.spamBlockRate)

  return { lookbackDays, ips, domains }
}

export const getDomainBurnReport = async (
  organizationId: string,
  lookbackDays: number = 14,
): Promise<DomainBurnReport> => {
  const rows = await domainRepository.getDomainBurnSignals(
    organizationId,
    lookbackDays,
  )
  return assessDomainBurn(rows, lookbackDays)
}

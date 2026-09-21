import dns from 'dns'
import { promisify } from 'util'
import logger from '@/lib/logger'
import { config } from '@/config'
import {
  BLACKLIST_PROVIDERS,
  BlacklistStatus,
  BlacklistProvider,
} from '@shared/types/src'

const dnsResolve4 = promisify(dns.resolve4)

/**
 * Resolve the zone to query for a provider.
 *
 * Spamhaus' public mirrors (`zen.spamhaus.org`) refuse queries from the large
 * cloud resolvers that platforms like this one sit behind, and a refusal used
 * to be recorded as "not listed" — so the single most important blocklist in
 * the set was the one most likely to silently report clean.
 *
 * The Data Query Service zone is keyed and answers reliably. The key is already
 * provisioned for the Python `rbl-monitor`, so this is configuration reuse, not
 * a new dependency. Without a key we fall back to the public zone rather than
 * skipping the check, but the error branch now records `null` instead of
 * `false`, so a refusal is visible rather than flattering.
 */
const resolveZone = (provider: BlacklistProvider): string => {
  const dqsKey = config.reputation?.spamhausDqsKey
  if (provider.code === 'spamhaus' && dqsKey) {
    return `${dqsKey}.zen.dq.spamhaus.net`
  }
  return provider.dnsbl
}

/**
 * Reverses an IP address for DNSBL lookup
 * e.g., 192.168.1.100 -> 100.1.168.192
 */
const reverseIp = (ip: string): string => {
  return ip.split('.').reverse().join('.')
}

/**
 * Check if an IP is listed on a specific DNSBL
 */
const checkBlacklist = async (
  ip: string,
  provider: BlacklistProvider,
): Promise<BlacklistStatus> => {
  const reversedIp = reverseIp(ip)
  const zone = resolveZone(provider)
  const lookupHost = `${reversedIp}.${zone}`
  const startedAt = Date.now()

  const baseStatus = (): Pick<
    BlacklistStatus,
    'provider' | 'checkedAt' | 'dnsbl' | 'lookupHost' | 'queryDurationMs'
  > => ({
    provider: provider.code,
    checkedAt: new Date(),
    dnsbl: zone,
    lookupHost,
    queryDurationMs: Date.now() - startedAt,
  })

  try {
    const addresses = await dnsResolve4(lookupHost)

    // If we get a response, the IP is listed
    // Different return codes indicate different list types
    const listType = parseListType(provider.code, addresses)
    const result: BlacklistStatus = {
      ...baseStatus(),
      listed: true,
      dnsAnswer: 'listed',
      listType,
      listedSince: undefined, // DNSBL doesn't provide this
      delistUrl: getDelistUrl(provider.code),
      responseAddresses: addresses,
    }

    logger.debug(
      {
        ip,
        provider: provider.code,
        lookupHost,
        responseAddresses: addresses,
        listType,
        queryDurationMs: result.queryDurationMs,
      },
      'Blacklist DNSBL lookup returned a listing',
    )

    return result
  } catch (error) {
    const dnsError = error as NodeJS.ErrnoException

    // NXDOMAIN means the IP is not listed
    // NXDOMAIN is the only answer that means "not listed". NODATA is the same
    // statement in a different shape: the zone answered, it just has no A
    // record for this key.
    if (dnsError.code === 'ENOTFOUND' || dnsError.code === 'ENODATA') {
      const result: BlacklistStatus = {
        ...baseStatus(),
        listed: false,
        dnsAnswer: 'not_listed',
        responseAddresses: [],
      }

      logger.debug(
        {
          ip,
          provider: provider.code,
          lookupHost,
          dnsAnswer: result.dnsAnswer,
          queryDurationMs: result.queryDurationMs,
        },
        'Blacklist DNSBL lookup returned clean',
      )

      return result
    }

    // Other errors (timeout, etc.) are surfaced separately in the stored result.
    logger.warn(
      {
        err: dnsError,
        ip,
        provider: provider.code,
        lookupHost,
        queryDurationMs: Date.now() - startedAt,
      },
      'Blacklist DNSBL lookup failed',
    )

    // `null`, not `false`. SERVFAIL, timeout and REFUSED mean the zone did not
    // answer, and the public Spamhaus mirrors return exactly those to cloud
    // resolvers under load. Recording them as "not listed" is how an IP that is
    // listed everywhere reports clean.
    return {
      ...baseStatus(),
      listed: null,
      dnsAnswer: 'error',
      responseAddresses: [],
      errorCode: dnsError.code ?? 'UNKNOWN',
      errorMessage: dnsError.message,
    }
  }
}

/**
 * Parse the list type from DNSBL response codes
 */
const parseListType = (
  providerCode: string,
  addresses: string[],
): string | undefined => {
  if (!addresses.length) return undefined

  const firstAddress = addresses[0]
  const lastOctet = parseInt(firstAddress.split('.').pop() || '0', 10)

  // Spamhaus specific return codes
  if (providerCode === 'spamhaus') {
    if (lastOctet >= 2 && lastOctet <= 3) return 'SBL'
    if (lastOctet >= 4 && lastOctet <= 7) return 'XBL'
    if (lastOctet >= 10 && lastOctet <= 11) return 'PBL'
    return 'SBL'
  }

  // Barracuda return codes
  if (providerCode === 'barracuda') {
    if (lastOctet === 2) return 'BRBL'
    return 'BRBL'
  }

  // SORBS return codes
  if (providerCode === 'sorbs') {
    if (lastOctet === 2) return 'SPAM'
    if (lastOctet === 8) return 'DUHL'
    if (lastOctet === 9) return 'ZOMBIE'
    return 'SPAM'
  }

  // SpamCop
  if (providerCode === 'spamcop') return 'SCL'

  // UCEPROTECT
  if (providerCode === 'uceprotect') {
    if (lastOctet === 2) return 'L1'
    if (lastOctet === 3) return 'L2'
    if (lastOctet === 4) return 'L3'
    return 'L1'
  }

  // Unknown provider — don't show raw IP
  return undefined
}

/**
 * Get the delist URL for a provider
 */
const getDelistUrl = (providerCode: string): string | undefined => {
  const delistUrls: Record<string, string> = {
    spamhaus: 'https://www.spamhaus.org/lookup/',
    barracuda: 'https://www.barracudacentral.org/rbl/removal-request',
    sorbs: 'http://www.sorbs.net/lookup.shtml',
    spamcop: 'https://www.spamcop.net/bl.shtml',
    uceprotect: 'http://www.uceprotect.net/en/rblcheck.php',
  }

  return delistUrls[providerCode]
}

/**
 * Check an IP against all configured blacklists
 */
export const checkAllBlacklists = async (
  ip: string,
): Promise<BlacklistStatus[]> => {
  const results = await Promise.all(
    BLACKLIST_PROVIDERS.map((provider) => checkBlacklist(ip, provider)),
  )

  return results
}

/**
 * Check an IP against a specific blacklist provider
 */
export const checkSingleBlacklist = async (
  ip: string,
  providerCode: string,
): Promise<BlacklistStatus | null> => {
  const provider = BLACKLIST_PROVIDERS.find((p) => p.code === providerCode)

  if (!provider) {
    return null
  }

  return checkBlacklist(ip, provider)
}

/**
 * Count how many blacklists an IP is on
 */
export const countBlacklistings = (
  blacklistStatus: BlacklistStatus[],
): number => {
  return blacklistStatus.filter((status) => status.listed).length
}

/**
 * Get severity based on which blacklists an IP is on
 */
export const getBlacklistSeverity = (
  blacklistStatus: BlacklistStatus[],
): 'critical' | 'warning' | 'info' | 'none' => {
  const listedProviders = blacklistStatus
    .filter((status) => status.listed)
    .map((status) =>
      BLACKLIST_PROVIDERS.find((p) => p.code === status.provider),
    )
    .filter((p): p is BlacklistProvider => p !== undefined)

  if (listedProviders.some((p) => p.importance === 'critical')) {
    return 'critical'
  }

  if (listedProviders.some((p) => p.importance === 'high')) {
    return 'warning'
  }

  if (listedProviders.length > 0) {
    return 'info'
  }

  return 'none'
}

import { extractDkimPublicKey } from '@/lib/dkim'
import { Resolver, default as dnsPromises } from 'node:dns/promises'
import { db } from '@/lib/db'
import { execSsh, SshTarget } from '@/integrations/ssh.integration'
import * as powerdns from '@/integrations/powerdns.integration'
import { config } from '@/config'
import {
  getAdvertisedNameservers,
  resolveDbPowerDnsTargets,
} from '@/services/infrastructure.service'
import {
  DEFAULT_PLATFORM_NAMESERVERS,
  resolveMailServerNameserverHosts,
} from '@/services/nameserver-topology'
import logger from '@/lib/logger'
import { isDedicatedMailServerNameserverHost } from '@shared/types'
import { isLegacyClientSchemaError } from '@/repositories/clientSchemaCompat'

// ── Types ──────────────────────────────────────────────────────────────────

interface ServerSshConfig {
  host?: string
  ipv6Address?: string | null
  port?: number
  username?: string
  pdnsApiKey?: string
  dnsAuthority?: 'shared' | 'local'
  nameservers?: Array<{ host: string; ip?: string; ipv6?: string }>
}

interface MailServerInfo {
  target: SshTarget
  serverIp: string
  serverIpv6?: string | null
  hostname: string
  clientId?: string | null
  pdnsApiKey?: string
  dnsAuthority?: 'shared' | 'local'
  nameservers?: string[]
}

interface ClientDeliverabilityProfile {
  primaryDomain: string | null
  privacyPolicyUrl: string | null
  whoisStatus: string
}

interface PowerDnsProvisionTarget {
  label: string
  target: SshTarget
  pdnsApiKey?: string
  source: 'shared' | 'server' | 'legacy'
}

export interface UrlForwardingRecord {
  status: 'configured' | 'pending'
  target: string
  hosts: string[]
  source: 'request' | 'client'
  dnsTarget?: {
    type: 'A' | 'CNAME'
    values: string[]
  }
  error?: string
}

export interface ProvisionResult {
  success: boolean
  dkimSelector: string
  dkimPublicKey: string | null
  steps: StepResult[]
  dnsRecords: {
    a: { host: string; value: string } | null
    aaaa: { host: string; values: string[] } | null
    nameservers: { host: string }[]
    spf: string
    dkim: { selector: string; publicKey: string; host: string } | null
    dmarc: string
    mx: { priority: number; host: string }[]
    urlForwarding: UrlForwardingRecord | null
  }
}

interface StepResult {
  step: string
  success: boolean
  error?: string
  detail?: string
  target?: string
}

// ── Helpers ────────────────────────────────────────────────────────────────

async function getSshTarget(
  organizationId: string,
  serverId: string,
): Promise<MailServerInfo | null> {
  const server = await db
    .selectFrom('server')
    .where('organizationId', '=', organizationId)
    .where('id', '=', serverId)
    .select(['hostname', 'ipAddress', 'clientId', 'sshConfig'])
    .executeTakeFirst()

  if (!server) return null

  const sshConfig = server.sshConfig as ServerSshConfig | null
  return {
    target: {
      host: sshConfig?.host ?? server.ipAddress ?? server.hostname,
      port: sshConfig?.port ?? 22,
      username: sshConfig?.username,
    },
    serverIp: server.ipAddress,
    serverIpv6: sshConfig?.ipv6Address,
    hostname: server.hostname,
    clientId: server.clientId,
    pdnsApiKey: sshConfig?.pdnsApiKey,
    dnsAuthority: sshConfig?.dnsAuthority,
    nameservers: resolveMailServerNameserverHosts(
      server.hostname,
      sshConfig?.nameservers,
    ),
  }
}

function normalizeHost(value: string) {
  return value.trim().toLowerCase().replace(/\.+$/, '')
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function hasDedicatedServerNameservers(nameservers?: string[]) {
  const hosts = (nameservers ?? []).map(normalizeHost).filter(Boolean)
  if (hosts.length === 0) return false

  return hosts.every((host) =>
    isDedicatedMailServerNameserverHost(host, config.platformDns.zone),
  )
}

function usesLocalPowerDns(serverInfo: MailServerInfo) {
  if (serverInfo.dnsAuthority === 'local') return true
  if (serverInfo.dnsAuthority === 'shared') return false
  return hasDedicatedServerNameservers(serverInfo.nameservers)
}

function escapeSedPattern(value: string): string {
  return value.replace(/[\\#.^$*+?()[\]{}|/]/g, '\\$&')
}

const buildSpfValue = (ips: string[]) => {
  const mechanisms = ips
    .map((ip) => ip.trim())
    .filter(Boolean)
    .map((ip) => `${ip.includes(':') ? 'ip6' : 'ip4'}:${ip}`)
    .join(' ')

  // Must match what powerdns.spfRecord actually publishes, which is -all.
  // This value is only what gets reported back to the caller, so a mismatch
  // does not break mail — it does something subtler and worse: every audit and
  // dashboard shows a softfail policy while DNS serves a hardfail, so the one
  // place anybody looks to check SPF is the one place it is wrong.
  return `v=spf1 ${mechanisms} -all`
}

async function resolveAdvertisedNameservers(
  organizationId: string,
  clientId?: string | null,
  serverInfo?: MailServerInfo,
): Promise<string[]> {
  if (serverInfo?.nameservers && serverInfo.nameservers.length > 0) {
    return serverInfo.nameservers
  }

  const dbNameservers = await getAdvertisedNameservers(organizationId, clientId)
  if (dbNameservers.length > 0) {
    return dbNameservers
  }

  if (config.powerdns.nameservers.length > 0) {
    return config.powerdns.nameservers
  }

  return [...DEFAULT_PLATFORM_NAMESERVERS]
}

async function resolvePowerDnsTargets(
  organizationId: string,
  serverInfo: MailServerInfo,
): Promise<PowerDnsProvisionTarget[]> {
  if (usesLocalPowerDns(serverInfo)) {
    return [
      {
        label: `${serverInfo.target.host}:${serverInfo.target.port ?? 22}`,
        target: serverInfo.target,
        pdnsApiKey: serverInfo.pdnsApiKey,
        source: 'server',
      },
    ]
  }

  const dbTargets = await resolveDbPowerDnsTargets(organizationId)
  if (dbTargets.length > 0) {
    return dbTargets.map((target) => ({
      label: target.label,
      target: target.target,
      pdnsApiKey: target.pdnsApiKey,
      source: 'shared',
    }))
  }

  if (config.powerdns.targets.length > 0) {
    return config.powerdns.targets.map((target, index) => ({
      label: target.name || target.host || `shared-dns-${index + 1}`,
      target: {
        host: target.host,
        port: target.port,
      },
      pdnsApiKey: target.pdnsApiKey,
      source: 'shared',
    }))
  }

  return [
    {
      label: `${serverInfo.target.host}:${serverInfo.target.port ?? 22}`,
      target: serverInfo.target,
      pdnsApiKey: serverInfo.pdnsApiKey,
      source: 'legacy',
    },
  ]
}

async function resolveClientDeliverabilityProfile(
  organizationId: string,
  clientId?: string | null,
): Promise<ClientDeliverabilityProfile | null> {
  if (!clientId) return null

  try {
    const client = await db
      .selectFrom('client')
      .where('organizationId', '=', organizationId)
      .where('id', '=', clientId)
      .select(['primaryDomain', 'privacyPolicyUrl', 'whoisStatus'])
      .executeTakeFirst()

    return client ?? null
  } catch (error) {
    if (isLegacyClientSchemaError(error)) {
      logger.warn(
        { organizationId, clientId, error },
        'Client deliverability profile schema is not installed; falling back to request-only forwarding settings',
      )
      return null
    }

    throw error
  }
}

function normalizeDomain(value?: string | null): string | null {
  const trimmed = value?.trim()
  if (!trimmed) return null

  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`

  try {
    return new URL(withProtocol).hostname.toLowerCase().replace(/\.+$/, '')
  } catch {
    return trimmed
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '')
      .replace(/\.+$/, '')
  }
}

function sameRecordIdentity(a: powerdns.PdnsRRSet, b: powerdns.PdnsRRSet) {
  return a.name === b.name && a.type.toUpperCase() === b.type.toUpperCase()
}

function applyUrlForwardingRecords(
  rrsets: powerdns.PdnsRRSet[],
  forwardingRrsets: powerdns.PdnsRRSet[],
) {
  if (forwardingRrsets.length === 0) return rrsets

  return [
    ...rrsets.filter(
      (rrset) =>
        !forwardingRrsets.some((forwardingRrset) =>
          sameRecordIdentity(rrset, forwardingRrset),
        ),
    ),
    ...forwardingRrsets,
  ]
}

function buildUrlForwardingPlan(
  domainName: string,
  profile: ClientDeliverabilityProfile | null,
  primaryDomainOverride?: string | null,
): { record: UrlForwardingRecord; rrsets: powerdns.PdnsRRSet[] } | null {
  const overridePrimaryDomain = normalizeDomain(primaryDomainOverride)
  const profilePrimaryDomain = normalizeDomain(profile?.primaryDomain)
  const primaryDomain = overridePrimaryDomain ?? profilePrimaryDomain
  const normalizedDomain = normalizeDomain(domainName)
  const source = overridePrimaryDomain ? 'request' : 'client'

  if (
    !primaryDomain ||
    !normalizedDomain ||
    primaryDomain === normalizedDomain
  ) {
    return null
  }

  const target = `https://${primaryDomain}`
  const hosts = [domainName, `www.${domainName}`]
  const ttl = config.urlForwarding.ttl

  if (config.urlForwarding.targetIps.length > 0) {
    const rrsets = hosts.map((host) =>
      powerdns.aRecords(host, config.urlForwarding.targetIps, ttl),
    )
    return {
      record: {
        status: 'configured',
        target,
        hosts,
        source,
        dnsTarget: {
          type: 'A',
          values: config.urlForwarding.targetIps,
        },
      },
      rrsets,
    }
  }

  if (config.urlForwarding.targetHost) {
    const cnameHosts = [`www.${domainName}`]
    return {
      record: {
        status: 'pending',
        target,
        hosts: cnameHosts,
        source,
        dnsTarget: {
          type: 'CNAME',
          values: [config.urlForwarding.targetHost],
        },
        error:
          'Apex forwarding requires URL_FORWARDING_TARGET_IPS; only subdomain CNAME targets can use URL_FORWARDING_TARGET_HOST.',
      },
      rrsets: [
        powerdns.cnameRecord(
          `www.${domainName}`,
          config.urlForwarding.targetHost,
          ttl,
        ),
      ],
    }
  }

  return {
    record: {
      status: 'pending',
      target,
      hosts,
      source,
      error:
        'Set URL_FORWARDING_TARGET_IPS to point forwarding domains at the redirect service.',
    },
    rrsets: [],
  }
}

async function publishZoneToPowerDnsTargets(
  domainName: string,
  rrsets: powerdns.PdnsRRSet[],
  nameservers: string[],
  targets: PowerDnsProvisionTarget[],
): Promise<StepResult[]> {
  const steps: StepResult[] = []

  for (const dnsTarget of targets) {
    try {
      const apiKey = await powerdns.getApiKey(
        dnsTarget.target,
        dnsTarget.pdnsApiKey ?? config.powerdns.apiKey,
      )
      await powerdns.createZone(
        dnsTarget.target,
        apiKey,
        domainName,
        rrsets,
        nameservers,
      )
      steps.push({
        step: 'powerdns_zone',
        success: true,
        target: dnsTarget.label,
        detail:
          dnsTarget.source === 'shared'
            ? 'Published to shared authoritative DNS'
            : 'Published to the assigned mail server PowerDNS',
      })
    } catch (err) {
      steps.push({
        step: 'powerdns_zone',
        success: false,
        target: dnsTarget.label,
        error: err instanceof Error ? err.message : 'Unknown error',
      })
    }
  }

  return steps
}

async function deleteZoneFromPowerDnsTargets(
  domainName: string,
  targets: PowerDnsProvisionTarget[],
): Promise<StepResult[]> {
  const steps: StepResult[] = []

  for (const dnsTarget of targets) {
    try {
      const apiKey = await powerdns.getApiKey(
        dnsTarget.target,
        dnsTarget.pdnsApiKey ?? config.powerdns.apiKey,
      )
      await powerdns.deleteZone(dnsTarget.target, apiKey, domainName)
      steps.push({
        step: 'powerdns_zone_delete',
        success: true,
        target: dnsTarget.label,
      })
    } catch (err) {
      steps.push({
        step: 'powerdns_zone_delete',
        success: false,
        target: dnsTarget.label,
        error: err instanceof Error ? err.message : 'Unknown error',
      })
    }
  }

  return steps
}

// ── DKIM Key Generation ────────────────────────────────────────────────────

/**
 * Generate a DKIM key pair on the server via opendkim-genkey.
 * Returns the public key string (just the p= value) or null on failure.
 */
async function generateDkimKeys(
  target: SshTarget,
  domain: string,
  selector: string,
): Promise<{ publicKey: string | null; error?: string; reused?: boolean }> {
  // Reuse an existing key rather than minting a new one.
  //
  // opendkim-genkey overwrites by default, and this function is called more
  // than once per domain during a rotation — once to publish authentication
  // ahead of traffic, once again at cutover. Regenerating each time rotates
  // the key underneath a domain for no reason, and any message signed with the
  // previous key that is still in flight when the new one is published fails
  // DKIM at the receiver.
  //
  // The existing key is only reused if it actually parses. A key that does not
  // is worse than no key, and this estate ran for months on 90 that did not.
  const existing = await execSsh(
    target,
    `sudo cat /etc/opendkim/keys/${domain}/${selector}.txt 2>/dev/null`,
  )

  if (existing.code === 0) {
    const publicKey = extractDkimPublicKey(existing.stdout)
    if (publicKey) {
      return { publicKey, reused: true }
    }
    logger.warn(
      { domain, selector },
      'Existing DKIM key does not parse; regenerating it',
    )
  }

  // Create key directory and generate keys
  const genCmd = [
    `sudo mkdir -p /etc/opendkim/keys/${domain}`,
    `sudo opendkim-genkey -s ${selector} -d ${domain} -b 2048 -D /etc/opendkim/keys/${domain}/`,
    `sudo chown -R opendkim:opendkim /etc/opendkim/keys/${domain}/`,
    `sudo chmod 600 /etc/opendkim/keys/${domain}/${selector}.private`,
  ].join(' && ')

  const genResult = await execSsh(target, genCmd)

  if (genResult.code !== 0) {
    // Key might already exist — check for it
    const checkResult = await execSsh(
      target,
      `sudo cat /etc/opendkim/keys/${domain}/${selector}.txt 2>/dev/null`,
    )
    if (checkResult.code !== 0) {
      return {
        publicKey: null,
        error: `opendkim-genkey failed: ${genResult.stderr}`,
      }
    }
    // Key exists, extract it
    return { publicKey: extractDkimPublicKey(checkResult.stdout) }
  }

  // Read the generated public key file
  const readResult = await execSsh(
    target,
    `sudo cat /etc/opendkim/keys/${domain}/${selector}.txt`,
  )

  if (readResult.code !== 0) {
    return {
      publicKey: null,
      error: `Could not read DKIM public key: ${readResult.stderr}`,
    }
  }

  return { publicKey: extractDkimPublicKey(readResult.stdout) }
}

// ── OpenDKIM Configuration ─────────────────────────────────────────────────

/**
 * Add domain to OpenDKIM signing table, key table, and trusted hosts.
 * Idempotent — checks if entries already exist before adding.
 */
async function configureOpenDkim(
  target: SshTarget,
  domain: string,
  selector: string,
): Promise<StepResult> {
  const signingEntry = `*@${domain} ${selector}._domainkey.${domain}`
  const keyEntry = `${selector}._domainkey.${domain} ${domain}:${selector}:/etc/opendkim/keys/${domain}/${selector}.private`
  const trustedEntry = domain

  // Idempotent: add entries only if not already present
  const cmd = [
    // Signing table
    `sudo grep -qxF '${signingEntry}' /etc/opendkim/signing.table 2>/dev/null || echo '${signingEntry}' | sudo tee -a /etc/opendkim/signing.table > /dev/null`,
    // Key table
    `sudo grep -qxF '${keyEntry}' /etc/opendkim/key.table 2>/dev/null || echo '${keyEntry}' | sudo tee -a /etc/opendkim/key.table > /dev/null`,
    // Trusted hosts
    `sudo grep -qxF '${trustedEntry}' /etc/opendkim/trusted.hosts 2>/dev/null || echo '${trustedEntry}' | sudo tee -a /etc/opendkim/trusted.hosts > /dev/null`,
  ].join(' && ')

  const result = await execSsh(target, cmd)

  if (result.code !== 0) {
    return {
      step: 'opendkim_config',
      success: false,
      error: `Failed to configure OpenDKIM: ${result.stderr}`,
    }
  }

  return { step: 'opendkim_config', success: true }
}

/**
 * Remove domain from OpenDKIM signing table, key table, trusted hosts,
 * and delete the key files.
 */
async function removeOpenDkimConfig(
  target: SshTarget,
  domain: string,
  selector: string,
): Promise<StepResult> {
  const signingEntry = `*@${domain} ${selector}._domainkey.${domain}`
  const keyEntry = `${selector}._domainkey.${domain} ${domain}:${selector}:/etc/opendkim/keys/${domain}/${selector}.private`
  const trustedEntry = domain
  const escapedSigningEntry = escapeSedPattern(signingEntry)
  const escapedKeyEntry = escapeSedPattern(keyEntry)
  const escapedTrustedEntry = escapeSedPattern(trustedEntry)
  const cmd = [
    // Remove from signing table
    `sudo sed -i '\\#^${escapedSigningEntry}$#d' /etc/opendkim/signing.table 2>/dev/null || true`,
    // Remove from key table
    `sudo sed -i '\\#^${escapedKeyEntry}$#d' /etc/opendkim/key.table 2>/dev/null || true`,
    // Remove from trusted hosts
    `sudo sed -i '\\#^${escapedTrustedEntry}$#d' /etc/opendkim/trusted.hosts 2>/dev/null || true`,
    // Remove key files
    `sudo rm -rf /etc/opendkim/keys/${domain}/`,
  ].join(' && ')

  const result = await execSsh(target, cmd)

  if (result.code !== 0) {
    return {
      step: 'opendkim_cleanup',
      success: false,
      error: `Failed to remove OpenDKIM config: ${result.stderr}`,
    }
  }

  return { step: 'opendkim_cleanup', success: true }
}

// ── Postfix Virtual Domains ────────────────────────────────────────────────

/**
 * Add domain to Postfix virtual domain maps.
 * Idempotent — checks if domain is already present.
 */
async function configurePostfixDomain(
  target: SshTarget,
  domain: string,
): Promise<StepResult> {
  const domainEntry = `${domain}  OK`
  const cmd = [
    // Add to virtual domains if not present
    `sudo grep -qxF '${domainEntry}' /etc/postfix/virtual/domains 2>/dev/null || echo '${domainEntry}' | sudo tee -a /etc/postfix/virtual/domains > /dev/null`,
    // Rebuild the hash map
    `sudo postmap /etc/postfix/virtual/domains`,
  ].join(' && ')

  const result = await execSsh(target, cmd)

  if (result.code !== 0) {
    return {
      step: 'postfix_domain',
      success: false,
      error: `Failed to configure Postfix virtual domain: ${result.stderr}`,
    }
  }

  return { step: 'postfix_domain', success: true }
}

/**
 * Remove domain from Postfix virtual domain maps.
 */
async function removePostfixDomain(
  target: SshTarget,
  domain: string,
): Promise<StepResult> {
  const escapedDomain = escapeSedPattern(domain)
  const cmd = [
    `sudo sed -i '\\#^${escapedDomain}[[:space:]][[:space:]]*OK$#d' /etc/postfix/virtual/domains 2>/dev/null || true`,
    `sudo postmap /etc/postfix/virtual/domains 2>/dev/null || true`,
  ].join(' && ')

  const result = await execSsh(target, cmd)

  if (result.code !== 0) {
    return {
      step: 'postfix_cleanup',
      success: false,
      error: `Failed to remove Postfix domain: ${result.stderr}`,
    }
  }

  return { step: 'postfix_cleanup', success: true }
}

// ── Service Reloads ────────────────────────────────────────────────────────

async function reloadServices(target: SshTarget): Promise<StepResult> {
  const cmd = [
    'sudo systemctl reload opendkim 2>/dev/null || sudo systemctl restart opendkim',
    'sudo systemctl reload opendmarc 2>/dev/null || sudo systemctl restart opendmarc',
    'sudo systemctl reload postfix 2>/dev/null || sudo systemctl restart postfix',
  ].join(' && ')

  const result = await execSsh(target, cmd)

  if (result.code !== 0) {
    return {
      step: 'service_reload',
      success: false,
      error: `Failed to reload services: ${result.stderr}`,
    }
  }

  return { step: 'service_reload', success: true }
}

// ── Main Provisioning Pipeline ─────────────────────────────────────────────

/**
 * Confirm a published DKIM record actually resolves and carries a usable key.
 *
 * Publishing is not the same as working. The zone can accept a record that no
 * resolver will hand back intact - a TXT value over 255 bytes without proper
 * chunking is exactly that case, and it is how 90 domains ended up serving
 * truncated keys while every step above reported success.
 *
 * Queries the authoritative nameservers directly so the answer is not a cached
 * negative from a recursive resolver.
 */

/**
 * The DKIM selector every domain uses.
 *
 * It was the literal `'default'` in two places. Named here because selector
 * *rotation* — publishing a new key under a new selector and retiring the old
 * one once in-flight mail has drained — is impossible while the value is
 * hardcoded, and one constant is the smallest step towards it.
 *
 * Note this is also why `dkim_key` is keyed on (domain, selector) rather than
 * domain alone: rotation must be able to hold both keys at once.
 */
export const DEFAULT_DKIM_SELECTOR = 'default'

/** An IPv4 literal needs no lookup; a hostname does. */
export const isIpv4Literal = (value: string): boolean =>
  /^\d{1,3}(\.\d{1,3}){3}$/.test(value.trim())

/**
 * Name the fault behind a DKIM mismatch, because the two have different fixes.
 *
 * Truncation at the 255-byte TXT character-string boundary *shortens* the key,
 * so equal lengths rule it out. What equal lengths mean is a different key —
 * a stale record, or a zone still serving the previous one. The old message
 * reported truncation for both and sent people to a bug that was already
 * fixed, while the actual cause was a cached answer.
 */
export function describeDkimMismatch(
  published: string,
  expected: string,
): string {
  return published.length === expected.length
    ? 'The lengths match, so this is a different key rather than a truncated one — most likely a stale record that did not get replaced.'
    : 'The record is most likely truncated at the 255-byte TXT character-string limit.'
}

async function verifyPublishedDkim(
  domainName: string,
  selector: string,
  expectedKey: string,
  nameservers: string[],
  /**
   * Addresses of the servers we just wrote the zone to.
   *
   * These are what the check should actually query, and until now it never
   * could. It resolved `advertisedNameservers` — `ns1.smtpinfra.com` and
   * `ns2.smtpinfra.com` — which have **no A record anywhere**; the domains
   * delegate to `ns1.revcenter31.smtpinfra.com` instead. So `ips` came back
   * empty on every run, `setServers` was skipped, and the resolver fell back
   * to the system one. A function whose whole purpose is to ask the
   * authoritative servers so the answer is not cached was asking a public
   * recursive cache instead, silently, for every domain.
   *
   * That is what failed `revcenterhq.com` and `revcenteros.com` on this
   * rotation: a full-length, well-formed, *previous* key served from cache
   * seconds after the zone was patched.
   */
  authoritativeIps: string[] = [],
): Promise<{ verified: boolean; error?: string }> {
  const name = `${selector}._domainkey.${domainName}`
  const resolver = new Resolver()

  const ips: string[] = [...authoritativeIps]
  if (ips.length === 0 && nameservers.length > 0) {
    for (const ns of nameservers) {
      // An entry that is already an address needs no lookup — and resolving
      // one as a hostname is what returned nothing.
      if (isIpv4Literal(ns)) {
        ips.push(ns)
        continue
      }
      const resolved = await dnsPromises.resolve4(ns).catch(() => [])
      ips.push(...resolved)
    }
  }
  if (ips.length > 0) resolver.setServers(ips)

  // Authoritative servers can take a moment to load a freshly patched zone.
  let lastMismatch: string | null = null
  for (let attempt = 0; attempt < 5; attempt++) {
    const records = await resolver
      .resolveTxt(name)
      .then((r) => r.map((parts) => parts.join('')))
      .catch(() => [] as string[])

    const record = records.find((r) => /v=DKIM1/i.test(r))
    const published = record?.match(/p=([A-Za-z0-9+/=]+)/)?.[1]

    if (published === expectedKey) return { verified: true }

    // A mismatch is retried rather than returned on.
    //
    // This used to fail on the first attempt, which defeated the retry loop
    // for the one case it exists to cover: an authoritative server still
    // serving the *previous* key because it has not reloaded the patched zone
    // yet. That is not a truncated record and it is not permanent — it
    // resolves within a few seconds. `revcenterhq.com` failed the rotation
    // this way while every other domain on the same run passed.
    lastMismatch = published ?? null
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }

  if (lastMismatch) {
    // Length decides which fault this is, and the two have different fixes.
    // Truncation at the 255-byte TXT character-string boundary shortens the
    // key, so equal lengths rule it out entirely — that is a *different* key,
    // which means a stale record or a zone serving someone else's. Reporting
    // truncation for both sent people to a bug that was already fixed.
    const cause = describeDkimMismatch(lastMismatch, expectedKey)

    return {
      verified: false,
      error: `Published DKIM key does not match the generated key after 5 attempts: served ${lastMismatch.length} base64 chars, expected ${expectedKey.length}. ${cause}`,
    }
  }

  return {
    verified: false,
    error: `No DKIM record resolved at ${name} after publishing`,
  }
}

/**
 * Full domain provisioning pipeline:
 * 1. Generate DKIM key pair
 * 2. Publish A/AAAA, MX, SPF, DKIM, DMARC records to the selected authoritative PowerDNS targets
 * 3. Configure OpenDKIM signing/key tables on the assigned mail server
 * 4. Add domain to Postfix virtual domains on the assigned mail server
 * 5. Reload Postfix + OpenDKIM + OpenDMARC on the assigned mail server
 *
 * Each step is independent and logged. Failures in one step don't block others.
 */
export interface ProvisionDomainOptions {
  /**
   * Whether to publish the records that actually move mail — A, AAAA and MX.
   *
   * During a rotation these must lag the rest. Authentication records are
   * additive and safe to publish early: a domain can carry the new server's
   * DKIM key and an SPF covering both IPs while its MX still points at the old
   * server, and nothing about live delivery changes. Publishing MX is the
   * moment traffic moves, so it is a separate, gated decision rather than a
   * side effect of preparing the zone.
   *
   * Defaults to true, so every existing caller keeps publishing a complete
   * zone exactly as before.
   */
  publishTraffic?: boolean
}

export async function provisionDomain(
  organizationId: string,
  serverId: string,
  domainName: string,
  allServerIps?: string[],
  clientId?: string | null,
  primaryDomain?: string | null,
  options: ProvisionDomainOptions = {},
): Promise<ProvisionResult> {
  const publishTraffic = options.publishTraffic !== false
  const selector = DEFAULT_DKIM_SELECTOR
  const steps: StepResult[] = []
  let dkimPublicKey: string | null = null

  const serverInfo = await getSshTarget(organizationId, serverId)
  if (!serverInfo) {
    return {
      success: false,
      dkimSelector: selector,
      dkimPublicKey: null,
      steps: [
        { step: 'ssh_connect', success: false, error: 'Server not found' },
      ],
      dnsRecords: {
        a: null,
        aaaa: null,
        nameservers: [],
        spf: '',
        dkim: null,
        dmarc: '',
        mx: [],
        urlForwarding: null,
      },
    }
  }

  if (!process.env.SSH_PROVISION_PRIVATE_KEY) {
    return {
      success: false,
      dkimSelector: selector,
      dkimPublicKey: null,
      steps: [
        {
          step: 'ssh_connect',
          success: false,
          error: 'SSH_PROVISION_PRIVATE_KEY not set',
        },
      ],
      dnsRecords: {
        a: null,
        aaaa: null,
        nameservers: [],
        spf: '',
        dkim: null,
        dmarc: '',
        mx: [],
        urlForwarding: null,
      },
    }
  }

  const { target, serverIp, serverIpv6, hostname } = serverInfo
  const ips =
    allServerIps ||
    [serverIp, serverIpv6].filter((ip): ip is string => Boolean(ip))
  const advertisedNameservers = await resolveAdvertisedNameservers(
    organizationId,
    clientId ?? serverInfo.clientId,
    serverInfo,
  )
  const deliverabilityProfile = primaryDomain
    ? null
    : await resolveClientDeliverabilityProfile(
        organizationId,
        clientId ?? serverInfo.clientId,
      )
  const urlForwardingPlan = buildUrlForwardingPlan(
    domainName,
    deliverabilityProfile,
    primaryDomain,
  )
  const powerDnsTargets = await resolvePowerDnsTargets(
    organizationId,
    serverInfo,
  )

  logger.info(
    {
      serverId,
      domain: domainName,
      serverIp,
      dnsTargets: powerDnsTargets.map((dnsTarget) => dnsTarget.label),
    },
    'Starting domain provisioning',
  )

  // Step 1: Generate DKIM keys
  try {
    const dkimResult = await generateDkimKeys(target, domainName, selector)
    dkimPublicKey = dkimResult.publicKey
    steps.push({
      step: 'dkim_keygen',
      success: !!dkimPublicKey,
      error: dkimResult.error,
    })
    if (dkimPublicKey) {
      logger.info(
        { domain: domainName, keyLength: dkimPublicKey.length },
        'DKIM key pair generated',
      )
    }
  } catch (err) {
    steps.push({
      step: 'dkim_keygen',
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    })
  }

  // Step 2: Publish DNS zone to the selected authoritative PowerDNS targets.
  const mailserverHostname = hostname || `smtp2.smtpinfra.com`
  const zoneSerial = Math.floor(Date.now() / 1000)
  const baseRrsets = powerdns.buildEmailDomainRecords(
    domainName,
    serverIp,
    mailserverHostname,
    dkimPublicKey || '',
    selector,
    ips,
  )
  const rrsets = applyUrlForwardingRecords(
    baseRrsets,
    urlForwardingPlan?.rrsets ?? [],
  )
  rrsets.unshift(
    powerdns.nsRecord(domainName, advertisedNameservers),
    powerdns.soaRecord(
      domainName,
      advertisedNameservers[0] ?? DEFAULT_PLATFORM_NAMESERVERS[0],
      zoneSerial,
    ),
  )
  const withoutDkim = dkimPublicKey
    ? rrsets
    : rrsets.filter((rs) => !rs.name.includes('_domainkey'))

  // Hold back the records that carry mail when staging. SPF still lists every
  // IP in `allServerIps`, so the old server stays authorized to send for this
  // domain right through the transition and the drain that follows.
  const filteredRrsets = publishTraffic
    ? withoutDkim
    : withoutDkim.filter(
        (rs) => !['A', 'AAAA', 'MX'].includes(String(rs.type).toUpperCase()),
      )
  const powerDnsSteps = await publishZoneToPowerDnsTargets(
    domainName,
    filteredRrsets,
    advertisedNameservers,
    powerDnsTargets,
  )
  steps.push(...powerDnsSteps)

  // Step 2b: prove the DKIM record we just published actually resolves with
  // the key we generated. Without this, a malformed record looks like success.
  if (dkimPublicKey) {
    const dkimVerification = await verifyPublishedDkim(
      domainName,
      selector,
      dkimPublicKey,
      advertisedNameservers,
      // The hosts the zone was just written to, so the check reads back from
      // the machine it wrote to rather than from whatever a recursive resolver
      // still has cached.
      powerDnsTargets.map((t) => t.target.host).filter(Boolean),
    )
    steps.push({
      step: 'dkim_publish_verify',
      success: dkimVerification.verified,
      error: dkimVerification.error,
    })
    if (!dkimVerification.verified) {
      logger.error(
        { domain: domainName, error: dkimVerification.error },
        'Published DKIM record failed verification - mail from this domain will fail DKIM at every receiver',
      )
    }
  }

  if (urlForwardingPlan) {
    steps.push({
      step: 'url_forwarding',
      success: true,
      detail:
        urlForwardingPlan.record.status === 'configured'
          ? `Forwarding DNS points ${urlForwardingPlan.record.hosts.join(', ')} to ${urlForwardingPlan.record.target}`
          : urlForwardingPlan.record.error,
    })
  }

  // Step 3: Configure OpenDKIM
  if (dkimPublicKey) {
    try {
      const opendkimResult = await configureOpenDkim(
        target,
        domainName,
        selector,
      )
      steps.push(opendkimResult)
    } catch (err) {
      steps.push({
        step: 'opendkim_config',
        success: false,
        error: err instanceof Error ? err.message : 'Unknown error',
      })
    }
  } else {
    steps.push({
      step: 'opendkim_config',
      success: false,
      error: 'Skipped because DKIM key generation failed',
    })
  }

  // Step 4: Configure Postfix virtual domain
  try {
    const postfixResult = await configurePostfixDomain(target, domainName)
    steps.push(postfixResult)
  } catch (err) {
    steps.push({
      step: 'postfix_domain',
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    })
  }

  // Step 5: Reload services
  try {
    const reloadResult = await reloadServices(target)
    steps.push(reloadResult)
  } catch (err) {
    steps.push({
      step: 'service_reload',
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    })
  }

  const allSucceeded = steps.every((s) => s.success)
  const spfValue = buildSpfValue(ips)
  const ipv6Addresses = ips.filter((ip) => ip.includes(':'))
  const mailserver = hostname || 'smtp2.smtpinfra.com'
  const apexAValue =
    urlForwardingPlan?.record.status === 'configured' &&
    urlForwardingPlan.record.dnsTarget?.type === 'A'
      ? (urlForwardingPlan.record.dnsTarget.values[0] ?? serverIp)
      : serverIp

  logger.info(
    {
      domain: domainName,
      success: allSucceeded,
      steps: steps.map((s) => `${s.step}:${s.success ? 'ok' : 'FAIL'}`),
    },
    'Domain DNS provisioning complete',
  )

  return {
    success: allSucceeded,
    dkimSelector: selector,
    dkimPublicKey,
    steps,
    dnsRecords: {
      a: { host: domainName, value: apexAValue },
      aaaa:
        ipv6Addresses.length > 0
          ? { host: domainName, values: ipv6Addresses }
          : null,
      nameservers: advertisedNameservers.map((host) => ({ host })),
      spf: spfValue,
      dkim: dkimPublicKey
        ? {
            selector,
            publicKey: dkimPublicKey,
            host: `${selector}._domainkey`,
          }
        : null,
      dmarc: `v=DMARC1; p=none; rua=mailto:dmarc@${domainName}`,
      mx: [{ priority: 10, host: `${mailserver}.` }],
      urlForwarding: urlForwardingPlan?.record ?? null,
    },
  }
}

/**
 * Full domain deprovisioning pipeline:
 * 1. Delete the PowerDNS zone from the selected authoritative DNS targets
 * 2. Remove OpenDKIM config + key files from the assigned mail server
 * 3. Remove from Postfix virtual domains on the assigned mail server
 * 4. Reload mail services on the assigned mail server
 */
export async function deprovisionDomain(
  organizationId: string,
  serverId: string,
  domainName: string,
): Promise<StepResult[]> {
  const steps: StepResult[] = []

  const serverInfo = await getSshTarget(organizationId, serverId)
  if (!serverInfo) {
    return [{ step: 'ssh_connect', success: false, error: 'Server not found' }]
  }

  if (!process.env.SSH_PROVISION_PRIVATE_KEY) {
    return [
      {
        step: 'ssh_connect',
        success: false,
        error: 'SSH_PROVISION_PRIVATE_KEY not set',
      },
    ]
  }

  const { target } = serverInfo
  const selector = DEFAULT_DKIM_SELECTOR
  const powerDnsTargets = await resolvePowerDnsTargets(
    organizationId,
    serverInfo,
  )

  logger.info(
    {
      serverId,
      domain: domainName,
      dnsTargets: powerDnsTargets.map((dnsTarget) => dnsTarget.label),
    },
    'Starting domain deprovisioning',
  )

  // Step 1: Delete the PowerDNS zone from the selected authoritative targets.
  steps.push(
    ...(await deleteZoneFromPowerDnsTargets(domainName, powerDnsTargets)),
  )

  // Step 2: Remove OpenDKIM config
  try {
    const result = await removeOpenDkimConfig(target, domainName, selector)
    steps.push(result)
  } catch (err) {
    steps.push({
      step: 'opendkim_cleanup',
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    })
  }

  // Step 3: Remove Postfix virtual domain
  try {
    const result = await removePostfixDomain(target, domainName)
    steps.push(result)
  } catch (err) {
    steps.push({
      step: 'postfix_cleanup',
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    })
  }

  // Step 4: Reload services
  try {
    const result = await reloadServices(target)
    steps.push(result)
  } catch (err) {
    steps.push({
      step: 'service_reload',
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    })
  }

  logger.info(
    {
      domain: domainName,
      steps: steps.map((s) => `${s.step}:${s.success ? 'ok' : 'FAIL'}`),
    },
    'Domain deprovisioning complete',
  )

  return steps
}

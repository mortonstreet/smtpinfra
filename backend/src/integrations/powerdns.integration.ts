import { chunkTxtValue } from '@/lib/dkim'
import { execSsh, SshTarget } from '@/integrations/ssh.integration'
import logger from '@/lib/logger'

// ── Types ──────────────────────────────────────────────────────────────────

export interface PdnsRecord {
  content: string
  disabled: boolean
}

export interface PdnsRRSet {
  name: string
  type: string
  ttl: number
  changetype?: 'REPLACE' | 'DELETE'
  records: PdnsRecord[]
}

export interface PdnsServerInfo extends PdnsApiResponse {
  id?: string
  type?: string
  version?: string
  daemon_type?: string
}

interface PdnsZone {
  name: string
  kind: string
  nameservers: string[]
  rrsets?: PdnsRRSet[]
}

export interface PdnsZoneDetails extends PdnsApiResponse {
  id?: string
  name?: string
  kind?: string
  nameservers?: string[]
  rrsets?: PdnsRRSet[]
}

interface PdnsApiResponse {
  error?: string
  [key: string]: unknown
}

const PDNS_API_BASE = 'http://127.0.0.1:8081/api/v1/servers/localhost'

// ── Helpers ────────────────────────────────────────────────────────────────

/** Ensure zone/record names end with a dot (FQDN) */
function fqdn(name: string): string {
  return name.endsWith('.') ? name : `${name}.`
}

function isZoneLevelNsRecord(rrset: PdnsRRSet, zoneName: string): boolean {
  return (
    rrset.type.toUpperCase() === 'NS' && fqdn(rrset.name) === fqdn(zoneName)
  )
}

function rrsetsForZoneCreate(
  rrsets: PdnsRRSet[],
  zoneName: string,
): PdnsRRSet[] {
  return rrsets.filter((rrset) => !isZoneLevelNsRecord(rrset, zoneName))
}

function normalizeRecordContents(rrset: PdnsRRSet): string[] {
  return [...(rrset.records ?? [])]
    .map((record) => record.content.trim().toLowerCase())
    .sort()
}

function hasConflictingExistingRecords(
  zoneName: string,
  existing: PdnsRRSet[],
  desired: PdnsRRSet[],
): boolean {
  const desiredByIdentity = new Map(
    desired
      .filter((rrset) => {
        const type = rrset.type.toUpperCase()
        const sameZone = fqdn(rrset.name) === fqdn(zoneName)
        return !(sameZone && (type === 'SOA' || type === 'NS'))
      })
      .map((rrset) => [
        `${fqdn(rrset.name)}:${rrset.type.toUpperCase()}`,
        rrset,
      ]),
  )

  for (const existingRrset of existing) {
    const key = `${fqdn(existingRrset.name)}:${existingRrset.type.toUpperCase()}`
    const desiredRrset = desiredByIdentity.get(key)
    if (!desiredRrset) continue

    const existingContents = normalizeRecordContents(existingRrset)
    const desiredContents = normalizeRecordContents(desiredRrset)
    if (
      existingContents.length !== desiredContents.length ||
      existingContents.some(
        (content, index) => content !== desiredContents[index],
      )
    ) {
      return true
    }
  }

  return false
}

/**
 * Execute a curl command against the local PowerDNS API via SSH.
 * Uses base64-encoded body to avoid shell quoting issues.
 */
async function pdnsCurl(
  target: SshTarget,
  apiKey: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<{ status: number; data: PdnsApiResponse | null }> {
  let cmd: string

  if (body) {
    const json = JSON.stringify(body)
    const b64 = Buffer.from(json).toString('base64')
    cmd = `echo '${b64}' | base64 -d | curl -s -w '\\n%{http_code}' -X ${method} '${PDNS_API_BASE}${path}' -H 'X-API-Key: ${apiKey}' -H 'Content-Type: application/json' -d @-`
  } else {
    cmd = `curl -s -w '\\n%{http_code}' -X ${method} '${PDNS_API_BASE}${path}' -H 'X-API-Key: ${apiKey}'`
  }

  const result = await execSsh(target, cmd)

  if (result.code !== 0) {
    logger.error(
      { stderr: result.stderr, code: result.code, path },
      'PowerDNS curl command failed',
    )
    throw new Error(`PowerDNS API call failed: ${result.stderr}`)
  }

  // Parse response — last line is HTTP status code
  const lines = result.stdout.trim().split('\n')
  const statusCode = parseInt(lines.pop() || '0', 10)
  const responseBody = lines.join('\n').trim()

  let data: PdnsApiResponse | null = null
  if (responseBody) {
    try {
      data = JSON.parse(responseBody)
    } catch {
      // Some endpoints return empty body on success
      data = null
    }
  }

  return { status: statusCode, data }
}

// ── Public API ─────────────────────────────────────────────────────────────

async function readApiKeyFromConfig(target: SshTarget): Promise<string> {
  const result = await execSsh(
    target,
    "sudo sh -c \"grep -hE '^api-key=' /etc/powerdns/pdns.conf /etc/powerdns/pdns.d/*.conf 2>/dev/null | tail -1 | cut -d= -f2- | tr -d ' \\n'\"",
  )

  if (result.code === 0 && result.stdout.trim()) {
    const apiKey = result.stdout.trim()
    if (/^(?:\$|argon2|pbkdf2)/i.test(apiKey)) {
      throw new Error(
        'PowerDNS API key in pdns.conf appears hashed; set PDNS_API_KEY in the backend environment',
      )
    }
    return apiKey
  }

  throw new Error(
    'Could not read PowerDNS API key from /etc/powerdns/pdns.conf and no PDNS_API_KEY fallback was provided',
  )
}

/**
 * Resolve the PowerDNS API key, preferring an explicit fallback.
 * If no fallback is provided, read the plaintext value from pdns.conf.
 */
export async function getApiKey(
  target: SshTarget,
  fallbackKey?: string,
): Promise<string> {
  if (fallbackKey?.trim()) {
    const configuredKey = fallbackKey.trim()

    try {
      const validation = await pdnsCurl(target, configuredKey, 'GET', '')
      if (validation.status !== 401 && validation.status !== 403) {
        return configuredKey
      }

      logger.warn(
        { host: target.host, status: validation.status },
        'Configured PowerDNS API key was unauthorized, trying pdns.conf key',
      )
    } catch (error) {
      logger.warn(
        { host: target.host, error },
        'Could not validate configured PowerDNS API key; using configured key',
      )
      return configuredKey
    }

    return readApiKeyFromConfig(target)
  }

  return readApiKeyFromConfig(target)
}

async function setZoneMetadata(
  target: SshTarget,
  zoneName: string,
  kind: string,
  metadataKey: string,
  metadataValues: string[],
): Promise<void> {
  const values = metadataValues.filter(Boolean)
  if (values.length === 0) return

  const quotedValues = values.map((value) => `'${value}'`).join(' ')
  const commands = [
    `sudo pdnsutil zone set-kind '${zoneName}' '${kind}' 2>/dev/null || sudo pdnsutil set-kind '${zoneName}' '${kind}'`,
    `sudo pdnsutil metadata set '${zoneName}' '${metadataKey}' ${quotedValues} 2>/dev/null || sudo pdnsutil set-meta '${zoneName}' '${metadataKey}' ${quotedValues}`,
  ]

  const result = await execSsh(target, commands.join(' && '))
  if (result.code !== 0) {
    logger.error(
      { zone: zoneName, metadataKey, stderr: result.stderr, code: result.code },
      'Failed to configure PowerDNS zone metadata',
    )
    throw new Error(
      `PowerDNS metadata configuration failed: ${result.stderr || 'unknown error'}`,
    )
  }
}

/**
 * Create a new DNS zone with initial records.
 * Returns true if created, false if zone already exists.
 */
export async function createZone(
  target: SshTarget,
  apiKey: string,
  zoneName: string,
  rrsets: PdnsRRSet[],
  nameservers?: string[],
  options?: {
    conflictMode?: 'patch' | 'error'
  },
): Promise<boolean> {
  const zoneNameFqdn = fqdn(zoneName)
  const zone: PdnsZone = {
    name: zoneNameFqdn,
    kind: 'Master',
    nameservers:
      nameservers && nameservers.length > 0
        ? nameservers.map(fqdn)
        : ['ns1.smtpinfra.com.', 'ns2.smtpinfra.com.'],
    rrsets: rrsetsForZoneCreate(rrsets, zoneNameFqdn),
  }

  const { status, data } = await pdnsCurl(
    target,
    apiKey,
    'POST',
    '/zones',
    zone,
  )

  if (status === 201) {
    await setZoneMetadata(target, zoneName, 'MASTER', 'ALLOW-AXFR-FROM', [
      'AUTO-NS',
    ])
    logger.info({ zone: zoneName }, 'PowerDNS zone created')
    return true
  }

  // 409 = zone already exists — fall back to patching records
  if (status === 409) {
    if (options?.conflictMode === 'error') {
      const existingZone = await getZone(target, apiKey, zoneName)
      if (
        existingZone?.rrsets &&
        hasConflictingExistingRecords(zoneName, existingZone.rrsets, rrsets)
      ) {
        throw new Error(
          `PowerDNS ownership conflict for ${zoneName}: one or more existing records would be overwritten`,
        )
      }
    }

    logger.info(
      { zone: zoneName },
      'PowerDNS zone already exists, patching records',
    )
    await patchRecords(target, apiKey, zoneName, rrsets)
    await setZoneMetadata(target, zoneName, 'MASTER', 'ALLOW-AXFR-FROM', [
      'AUTO-NS',
    ])
    return false
  }

  logger.error(
    { zone: zoneName, status, response: data },
    'Failed to create PowerDNS zone',
  )
  throw new Error(
    `PowerDNS zone creation failed (${status}): ${data?.error || 'unknown error'}`,
  )
}

export async function getLocalServer(
  target: SshTarget,
  apiKey: string,
): Promise<PdnsServerInfo | null> {
  const { status, data } = await pdnsCurl(target, apiKey, 'GET', '')

  if (status === 200) {
    return (data ?? {}) as PdnsServerInfo
  }

  throw new Error(
    `PowerDNS server inspection failed (${status}): ${data?.error || 'unknown error'}`,
  )
}

/**
 * Update records in an existing zone (PATCH).
 * Each rrset must have changetype set.
 */
export async function patchRecords(
  target: SshTarget,
  apiKey: string,
  zoneName: string,
  rrsets: PdnsRRSet[],
): Promise<void> {
  // Ensure all rrsets have changetype
  const patchedRrsets = rrsets.map((rs) => ({
    ...rs,
    changetype: rs.changetype || ('REPLACE' as const),
  }))

  const { status, data } = await pdnsCurl(
    target,
    apiKey,
    'PATCH',
    `/zones/${fqdn(zoneName)}`,
    { rrsets: patchedRrsets },
  )

  if (status === 204 || status === 200) {
    logger.info(
      { zone: zoneName, recordCount: rrsets.length },
      'PowerDNS records patched',
    )
    return
  }

  logger.error(
    { zone: zoneName, status, response: data },
    'Failed to patch PowerDNS records',
  )
  throw new Error(
    `PowerDNS record patch failed (${status}): ${data?.error || 'unknown error'}`,
  )
}

/**
 * Delete a DNS zone.
 */
export async function deleteZone(
  target: SshTarget,
  apiKey: string,
  zoneName: string,
): Promise<void> {
  const { status, data } = await pdnsCurl(
    target,
    apiKey,
    'DELETE',
    `/zones/${fqdn(zoneName)}`,
  )

  if (status === 204 || status === 200) {
    logger.info({ zone: zoneName }, 'PowerDNS zone deleted')
    return
  }

  // 404 = zone doesn't exist — that's fine for cleanup
  if (status === 404) {
    logger.info({ zone: zoneName }, 'PowerDNS zone not found (already deleted)')
    return
  }

  logger.error(
    { zone: zoneName, status, response: data },
    'Failed to delete PowerDNS zone',
  )
  throw new Error(
    `PowerDNS zone deletion failed (${status}): ${data?.error || 'unknown error'}`,
  )
}

/**
 * Check if a zone exists in PowerDNS.
 */
export async function zoneExists(
  target: SshTarget,
  apiKey: string,
  zoneName: string,
): Promise<boolean> {
  const { status } = await pdnsCurl(
    target,
    apiKey,
    'GET',
    `/zones/${fqdn(zoneName)}`,
  )
  return status === 200
}

export async function getZone(
  target: SshTarget,
  apiKey: string,
  zoneName: string,
): Promise<PdnsZoneDetails | null> {
  const { status, data } = await pdnsCurl(
    target,
    apiKey,
    'GET',
    `/zones/${fqdn(zoneName)}`,
  )

  if (status === 200) {
    return (data ?? {}) as PdnsZoneDetails
  }

  if (status === 404) {
    return null
  }

  throw new Error(
    `PowerDNS zone lookup failed (${status}): ${data?.error || 'unknown error'}`,
  )
}

// ── Record Builders ────────────────────────────────────────────────────────

/** Build an A record RRSet */
export function aRecord(name: string, ip: string, ttl = 3600): PdnsRRSet {
  return aRecords(name, [ip], ttl)
}

/** Build an A record RRSet with one or more addresses */
export function aRecords(name: string, ips: string[], ttl = 3600): PdnsRRSet {
  return {
    name: fqdn(name),
    type: 'A',
    ttl,
    changetype: 'REPLACE',
    records: ips.map((ip) => ({ content: ip, disabled: false })),
  }
}

/** Build a CNAME record RRSet */
export function cnameRecord(
  name: string,
  target: string,
  ttl = 3600,
): PdnsRRSet {
  return {
    name: fqdn(name),
    type: 'CNAME',
    ttl,
    changetype: 'REPLACE',
    records: [{ content: fqdn(target), disabled: false }],
  }
}

/** Build an NS record RRSet */
export function nsRecord(
  name: string,
  nameservers: string[],
  ttl = 3600,
): PdnsRRSet {
  return {
    name: fqdn(name),
    type: 'NS',
    ttl,
    changetype: 'REPLACE',
    records: nameservers.map((nameserver) => ({
      content: fqdn(nameserver),
      disabled: false,
    })),
  }
}

/** Build an SOA record RRSet */
export function soaRecord(
  name: string,
  primaryNameserver: string,
  serial: number,
  hostmaster = 'hostmaster.smtpinfra.com',
  ttl = 3600,
): PdnsRRSet {
  return {
    name: fqdn(name),
    type: 'SOA',
    ttl,
    changetype: 'REPLACE',
    records: [
      {
        content: `${fqdn(primaryNameserver)} ${fqdn(hostmaster)} ${serial} 10800 3600 604800 3600`,
        disabled: false,
      },
    ],
  }
}

/** Build an MX record RRSet */
export function mxRecord(
  name: string,
  mailserver: string,
  priority = 10,
  ttl = 3600,
): PdnsRRSet {
  return {
    name: fqdn(name),
    type: 'MX',
    ttl,
    changetype: 'REPLACE',
    records: [{ content: `${priority} ${fqdn(mailserver)}`, disabled: false }],
  }
}

/** Build an AAAA record RRSet */
export function aaaaRecord(
  name: string,
  ipAddress: string,
  ttl = 300,
): PdnsRRSet {
  return {
    name: fqdn(name),
    type: 'AAAA',
    ttl,
    changetype: 'REPLACE',
    records: [{ content: ipAddress, disabled: false }],
  }
}

/** Build an AAAA record RRSet with multiple IPv6 addresses */
export function aaaaRecords(
  name: string,
  ipAddresses: string[],
  ttl = 300,
): PdnsRRSet {
  return {
    name: fqdn(name),
    type: 'AAAA',
    ttl,
    changetype: 'REPLACE',
    records: ipAddresses.map((ip) => ({
      content: ip,
      disabled: false,
    })),
  }
}

/** Build a TXT record RRSet */
/**
 * A DNS TXT record is a sequence of character-strings, each capped at 255
 * bytes (RFC 1035 3.3.14). Anything longer has to be split into several
 * quoted strings within the one record; resolvers concatenate them back.
 *
 * This was previously emitted as a single quoted string, so every DKIM record
 * (a 2048-bit key is ~420 bytes) was silently truncated by PowerDNS at the
 * 255-byte boundary. The published keys ended mid-base64 instead of the usual
 * `IDAQAB`, which means no receiver could verify any signature those domains
 * produced - measured 2026-09-16: 23 of 25 live domains were truncated to 250
 * key characters.
 */
const quoteTxtValue = (value: string): string => {
  if (value.startsWith('"')) return value
  const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  return chunkTxtValue(escaped)
    .map((chunk) => `"${chunk}"`)
    .join(' ')
}

export function txtRecord(name: string, value: string, ttl = 3600): PdnsRRSet {
  return {
    name: fqdn(name),
    type: 'TXT',
    ttl,
    changetype: 'REPLACE',
    records: [{ content: quoteTxtValue(value), disabled: false }],
  }
}

/** Build SPF record */
export function spfRecord(
  domain: string,
  serverIps: string[],
  ttl = 3600,
): PdnsRRSet {
  const ipParts = serverIps
    .map((ip) => ip.trim())
    .filter(Boolean)
    .map((ip) => `${ip.includes(':') ? 'ip6' : 'ip4'}:${ip}`)
    .join(' ')
  // -all (hardfail), not ~all. A softfail tells receivers to accept mail that
  // failed SPF, which throws away most of the value of publishing it - and
  // leaves look-alike domains free to spoof you while you are trying to
  // establish reputation.
  return txtRecord(domain, `v=spf1 ${ipParts} -all`, ttl)
}

/** Build DMARC record */
export function dmarcRecord(
  domain: string,
  policy = 'none',
  ttl = 3600,
): PdnsRRSet {
  return txtRecord(
    `_dmarc.${domain}`,
    `v=DMARC1; p=${policy}; rua=mailto:dmarc@${domain}`,
    ttl,
  )
}

/** Build DKIM record */
export function dkimRecord(
  domain: string,
  publicKey: string,
  selector = 'default',
  ttl = 3600,
): PdnsRRSet {
  return txtRecord(
    `${selector}._domainkey.${domain}`,
    `v=DKIM1; h=sha256; k=rsa; p=${publicKey}`,
    ttl,
  )
}

/**
 * Build the complete set of DNS records for an email domain.
 */
export function buildEmailDomainRecords(
  domain: string,
  serverIp: string,
  mailserverHostname: string,
  dkimPublicKey: string,
  dkimSelector = 'default',
  allServerIps?: string[],
): PdnsRRSet[] {
  const ips = Array.from(
    new Set(
      (allServerIps || [serverIp]).map((ip) => ip.trim()).filter(Boolean),
    ),
  )
  const ipv6Addresses = ips.filter((ip) => ip.includes(':'))
  const records = [
    aRecord(domain, serverIp),
    mxRecord(domain, mailserverHostname),
    spfRecord(domain, ips),
    dkimRecord(domain, dkimPublicKey, dkimSelector),
    dmarcRecord(domain),
  ]

  if (ipv6Addresses.length > 0) {
    records.splice(1, 0, aaaaRecords(domain, ipv6Addresses))
  }

  return records
}

import { db } from '@/lib/db'
import { execSsh, SshTarget } from '@/integrations/ssh.integration'
import * as powerdns from '@/integrations/powerdns.integration'
import { config } from '@/config'
import logger from '@/lib/logger'

// ── Types ──────────────────────────────────────────────────────────────────

interface ServerSshConfig {
  host?: string
  port?: number
  pdnsApiKey?: string
  nameservers?: Array<{ host: string; ip?: string }>
}

export interface ProvisionResult {
  success: boolean
  dkimSelector: string
  dkimPublicKey: string | null
  steps: StepResult[]
  dnsRecords: {
    a: { host: string; value: string } | null
    nameservers: { host: string }[]
    spf: string
    dkim: { selector: string; publicKey: string; host: string } | null
    dmarc: string
    mx: { priority: number; host: string }[]
  }
}

interface StepResult {
  step: string
  success: boolean
  error?: string
}

// ── Helpers ────────────────────────────────────────────────────────────────

async function getSshTarget(
  organizationId: string,
  serverId: string,
): Promise<{
  target: SshTarget
  serverIp: string
  hostname: string
  pdnsApiKey?: string
  nameservers?: string[]
} | null> {
  const server = await db
    .selectFrom('server')
    .where('organizationId', '=', organizationId)
    .where('id', '=', serverId)
    .select(['hostname', 'ipAddress', 'sshConfig'])
    .executeTakeFirst()

  if (!server) return null

  const sshConfig = server.sshConfig as ServerSshConfig | null
  return {
    target: {
      host: sshConfig?.host ?? server.hostname,
      port: sshConfig?.port ?? 22,
    },
    serverIp: server.ipAddress,
    hostname: server.hostname,
    pdnsApiKey: sshConfig?.pdnsApiKey,
    nameservers: sshConfig?.nameservers?.map((nameserver) => nameserver.host),
  }
}

function escapeSedPattern(value: string): string {
  return value.replace(/[\\#.^$*+?()[\]{}|/]/g, '\\$&')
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
): Promise<{ publicKey: string | null; error?: string }> {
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

/**
 * Extract the raw public key (p= value) from an opendkim-genkey .txt file.
 * Input format:
 *   default._domainkey IN TXT ( "v=DKIM1; h=sha256; k=rsa; "
 *     "p=MIIBIjANBgk..." )
 */
function extractDkimPublicKey(txtFileContent: string): string | null {
  // Remove all quotes, parentheses, whitespace around them
  const cleaned = txtFileContent
    .replace(/\(/g, '')
    .replace(/\)/g, '')
    .replace(/"/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  // Find p= value
  const match = cleaned.match(/p=([A-Za-z0-9+/=]+)/)
  return match?.[1] ?? null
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
 * Full domain DNS provisioning pipeline:
 * 1. Generate DKIM key pair
 * 2. Create PowerDNS zone with A, MX, SPF, DKIM, DMARC records
 * 3. Configure OpenDKIM signing/key tables
 * 4. Add domain to Postfix virtual domains
 * 5. Reload Postfix + OpenDKIM
 *
 * Each step is independent and logged. Failures in one step don't block others.
 */
export async function provisionDomain(
  organizationId: string,
  serverId: string,
  domainName: string,
  allServerIps?: string[],
): Promise<ProvisionResult> {
  const selector = 'default'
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
        nameservers: [],
        spf: '',
        dkim: null,
        dmarc: '',
        mx: [],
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
        nameservers: [],
        spf: '',
        dkim: null,
        dmarc: '',
        mx: [],
      },
    }
  }

  const { target, serverIp, hostname, pdnsApiKey, nameservers } = serverInfo
  const ips = allServerIps || [serverIp]

  logger.info(
    { serverId, domain: domainName, serverIp },
    'Starting domain DNS provisioning',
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

  // Step 2: Create PowerDNS zone
  try {
    const apiKey = await powerdns.getApiKey(
      target,
      pdnsApiKey ?? config.powerdns.apiKey,
    )
    const mailserverHostname = hostname || `smtp2.smtpinfra.com`

    const rrsets = powerdns.buildEmailDomainRecords(
      domainName,
      serverIp,
      mailserverHostname,
      dkimPublicKey || '',
      selector,
      ips,
    )

    // Only include DKIM record if we have a public key
    const filteredRrsets = dkimPublicKey
      ? rrsets
      : rrsets.filter((rs) => !rs.name.includes('_domainkey'))

    await powerdns.createZone(
      target,
      apiKey,
      domainName,
      filteredRrsets,
      nameservers,
    )
    steps.push({ step: 'powerdns_zone', success: true })
  } catch (err) {
    steps.push({
      step: 'powerdns_zone',
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error',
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
  const spfValue = `v=spf1 ${ips.map((ip) => `ip4:${ip}`).join(' ')} ~all`
  const mailserver = hostname || 'smtp2.smtpinfra.com'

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
      a: { host: domainName, value: serverIp },
      nameservers: (nameservers && nameservers.length > 0
        ? nameservers
        : ['ns1.smtpinfra.com', 'ns2.smtpinfra.com']
      ).map((host) => ({ host })),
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
    },
  }
}

/**
 * Full domain deprovisioning pipeline:
 * 1. Delete PowerDNS zone
 * 2. Remove OpenDKIM config + key files
 * 3. Remove from Postfix virtual domains
 * 4. Reload services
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

  const { target, pdnsApiKey } = serverInfo
  const selector = 'default'

  logger.info(
    { serverId, domain: domainName },
    'Starting domain deprovisioning',
  )

  // Step 1: Delete PowerDNS zone
  try {
    const apiKey = await powerdns.getApiKey(
      target,
      pdnsApiKey ?? config.powerdns.apiKey,
    )
    await powerdns.deleteZone(target, apiKey, domainName)
    steps.push({ step: 'powerdns_zone_delete', success: true })
  } catch (err) {
    steps.push({
      step: 'powerdns_zone_delete',
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    })
  }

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

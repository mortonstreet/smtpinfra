import { config } from '@/config'
import * as hetzner from '@/integrations/hetzner.integration'
import * as powerdns from '@/integrations/powerdns.integration'
import * as infrastructureRepository from '@/repositories/infrastructure.repository'
import * as clientRepository from '@/repositories/client.repository'
import * as serverRepository from '@/repositories/server.repository'
import * as reputationRepository from '@/repositories/reputation.repository'
import { createLog } from '@/repositories/log.repository'
import { addIpBlacklistCheck } from '@/queues'
import { decryptSecret, encryptSecret } from '@/lib/secrets'
import logger from '@/lib/logger'
import type { SshTarget } from '@/integrations/ssh.integration'
import type {
  CreateDeliverabilitySignalRequest,
  ProvisionHetznerMailServerRequest,
  UpsertDnsTargetRequest,
  UpsertInfrastructureProviderRequest,
} from '@shared/types/src/requests/infrastructure'
import type {
  DBClientDnsNamespace,
  DBDnsTarget,
  DBInfrastructureProvider,
  DBProvisioningJob,
} from '@shared/db/src/types'

export type DnsProvisionTarget = {
  label: string
  target: SshTarget
  pdnsApiKey?: string
  source: 'shared' | 'db'
}

type ClientNameserver = {
  host: string
  ip?: string
}

const DEFAULT_SMTP_PORT = 587
const DEFAULT_IMAP_PORT = 993

const normalizeHost = (host: string) =>
  host.trim().toLowerCase().replace(/\.+$/, '')

const slugifyLabel = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)

const parseRecord = (value: unknown): Record<string, unknown> => {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {}
    } catch {
      return {}
    }
  }
  return typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

const parseString = (
  value: unknown,
  fallback: string | undefined = undefined,
) => {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

const parseStringArray = (value: unknown): Array<string | number> => {
  if (!Array.isArray(value)) return []
  return value.filter(
    (item): item is string | number =>
      (typeof item === 'string' && item.trim().length > 0) ||
      (typeof item === 'number' && Number.isFinite(item)),
  )
}

const parseNameservers = (value: unknown): ClientNameserver[] => {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => {
      if (!item || typeof item !== 'object') return null
      const row = item as Record<string, unknown>
      const host = parseString(row.host)
      if (!host) return null
      const ip = parseString(row.ip)
      return ip ? { host, ip } : { host }
    })
    .filter((item): item is ClientNameserver => Boolean(item))
}

const isMissingInfrastructureTableError = (error: unknown) => {
  const err = error as { code?: unknown; message?: unknown }
  const message = typeof err.message === 'string' ? err.message : ''

  return (
    err.code === '42P01' ||
    message.includes('relation "dns_target" does not exist') ||
    message.includes('relation "client_dns_namespace" does not exist') ||
    message.includes('relation "provisioning_job" does not exist')
  )
}

const missingTableWarnings = new Set<string>()

function warnMissingInfrastructureTables(
  key: string,
  fallback: string,
  error: unknown,
) {
  if (missingTableWarnings.has(key)) return
  missingTableWarnings.add(key)
  logger.warn(
    { error },
    `Infrastructure DNS tables are not installed; ${fallback}`,
  )
}

async function findClientDnsNamespaceForProvisioning(
  organizationId: string,
  clientId: string,
) {
  try {
    return await infrastructureRepository.findClientDnsNamespace(
      organizationId,
      clientId,
    )
  } catch (error) {
    if (isMissingInfrastructureTableError(error)) {
      warnMissingInfrastructureTables(
        'client_dns_namespace',
        'using server or platform nameservers',
        error,
      )
      return undefined
    }
    throw error
  }
}

async function listActiveDnsTargetsForProvisioning(organizationId: string) {
  try {
    return await infrastructureRepository.listActiveDnsTargets(organizationId)
  } catch (error) {
    if (isMissingInfrastructureTableError(error)) {
      warnMissingInfrastructureTables(
        'dns_target',
        'using PDNS_TARGETS or legacy server PowerDNS fallback',
        error,
      )
      return []
    }
    throw error
  }
}

const mapProvider = (provider: DBInfrastructureProvider) => ({
  id: provider.id,
  organizationId: provider.organizationId,
  provider: provider.provider,
  name: provider.name,
  config: parseRecord(provider.config),
  isActive: provider.isActive,
  lastVerifiedAt: provider.lastVerifiedAt,
  createdAt: provider.createdAt,
  updatedAt: provider.updatedAt,
  hasApiKey: Boolean(provider.encryptedApiKey),
})

const mapDnsTarget = (target: DBDnsTarget) => ({
  id: target.id,
  organizationId: target.organizationId,
  name: target.name,
  host: target.host,
  port: target.port,
  publicIp: target.publicIp,
  nameserverHost: target.nameserverHost,
  isActive: target.isActive,
  isDefault: target.isDefault,
  metadata: parseRecord(target.metadata),
  createdAt: target.createdAt,
  updatedAt: target.updatedAt,
  hasApiKey: Boolean(target.encryptedApiKey),
})

const mapProvisioningJob = (job: DBProvisioningJob) => ({
  id: job.id,
  organizationId: job.organizationId,
  clientId: job.clientId,
  serverId: job.serverId,
  infrastructureProviderId: job.infrastructureProviderId,
  type: job.type,
  status: job.status,
  currentStep: job.currentStep,
  input: parseRecord(job.input),
  result: parseRecord(job.result),
  errorMessage: job.errorMessage,
  startedAt: job.startedAt,
  completedAt: job.completedAt,
  createdAt: job.createdAt,
  updatedAt: job.updatedAt,
})

const mapNamespace = (namespace: DBClientDnsNamespace) => ({
  id: namespace.id,
  organizationId: namespace.organizationId,
  clientId: namespace.clientId,
  baseDomain: namespace.baseDomain,
  nameservers: parseNameservers(namespace.nameservers),
  status: namespace.status,
  metadata: parseRecord(namespace.metadata),
  createdAt: namespace.createdAt,
  updatedAt: namespace.updatedAt,
})

export const listProviders = async (organizationId: string) => {
  const providers = await infrastructureRepository.listProviders(organizationId)
  return providers.map(mapProvider)
}

export const upsertProvider = async (
  data: UpsertInfrastructureProviderRequest,
) => {
  const existing = await infrastructureRepository.findActiveProvider(
    data.organizationId,
    data.provider,
  )

  if (!data.apiKey && !existing?.encryptedApiKey) {
    throw new Error('API key is required for a new provider')
  }

  const provider = await infrastructureRepository.upsertProvider({
    organizationId: data.organizationId,
    provider: data.provider,
    name: data.name,
    encryptedApiKey: data.apiKey
      ? encryptSecret(data.apiKey.trim())
      : (existing?.encryptedApiKey ?? ''),
    config: data.config ?? parseRecord(existing?.config),
    isActive: data.isActive ?? existing?.isActive ?? true,
    lastVerifiedAt: data.apiKey ? null : (existing?.lastVerifiedAt ?? null),
  })

  return mapProvider(provider)
}

export const verifyProvider = async (
  organizationId: string,
  providerId: string,
) => {
  const provider = await infrastructureRepository.findProviderById(
    organizationId,
    providerId,
  )
  if (!provider) {
    throw new Error('Infrastructure provider not found')
  }

  if (provider.provider !== 'hetzner') {
    throw new Error(`Unsupported infrastructure provider: ${provider.provider}`)
  }

  const result = await hetzner.verifyApiKey(
    decryptSecret(provider.encryptedApiKey),
  )

  if (!result.valid) {
    return { provider: mapProvider(provider), ...result }
  }

  const updated = await infrastructureRepository.markProviderVerified(
    organizationId,
    providerId,
  )
  return {
    provider: updated ? mapProvider(updated) : mapProvider(provider),
    ...result,
  }
}

export const listDnsTargets = async (organizationId: string) => {
  let targets: DBDnsTarget[]
  try {
    targets = await infrastructureRepository.listDnsTargets(organizationId)
  } catch (error) {
    if (!isMissingInfrastructureTableError(error)) throw error
    warnMissingInfrastructureTables(
      'list_dns_targets',
      'returning an empty DNS target list',
      error,
    )
    targets = []
  }
  return targets.map(mapDnsTarget)
}

export const upsertDnsTarget = async (data: UpsertDnsTargetRequest) => {
  const existingTargets = await infrastructureRepository.listDnsTargets(
    data.organizationId,
  )
  const existing = existingTargets.find((target) => target.name === data.name)

  const target = await infrastructureRepository.upsertDnsTarget({
    organizationId: data.organizationId,
    name: data.name,
    host: data.host,
    port: data.port,
    publicIp: data.publicIp?.trim() || null,
    encryptedApiKey: data.apiKey
      ? encryptSecret(data.apiKey.trim())
      : (existing?.encryptedApiKey ?? null),
    nameserverHost: data.nameserverHost
      ? normalizeHost(data.nameserverHost)
      : null,
    isActive: data.isActive,
    isDefault: data.isDefault,
    metadata: data.metadata ?? parseRecord(existing?.metadata),
  })

  return mapDnsTarget(target)
}

export const resolveDbPowerDnsTargets = async (
  organizationId: string,
): Promise<DnsProvisionTarget[]> => {
  const targets = await listActiveDnsTargetsForProvisioning(organizationId)

  return targets.map((target) => ({
    label: target.name || target.host,
    target: {
      host: target.host,
      port: target.port,
    },
    pdnsApiKey: target.encryptedApiKey
      ? decryptSecret(target.encryptedApiKey)
      : undefined,
    source: 'db' as const,
  }))
}

const resolvePowerDnsTargetsForPlatform = async (
  organizationId: string,
): Promise<DnsProvisionTarget[]> => {
  const dbTargets = await resolveDbPowerDnsTargets(organizationId)
  if (dbTargets.length > 0) return dbTargets

  return config.powerdns.targets.map((target, index) => ({
    label: target.name || target.host || `shared-dns-${index + 1}`,
    target: {
      host: target.host,
      port: target.port,
    },
    pdnsApiKey: target.pdnsApiKey,
    source: 'shared' as const,
  }))
}

export const getAdvertisedNameservers = async (
  organizationId: string,
  clientId?: string | null,
): Promise<string[]> => {
  if (clientId) {
    const namespace = await findClientDnsNamespaceForProvisioning(
      organizationId,
      clientId,
    )
    const nameservers = parseNameservers(namespace?.nameservers)
      .map((nameserver) => nameserver.host)
      .filter(Boolean)
    if (nameservers.length > 0) return nameservers
  }

  const activeTargets =
    await listActiveDnsTargetsForProvisioning(organizationId)
  const targetNameservers = activeTargets
    .map((target) => target.nameserverHost)
    .filter((host): host is string => Boolean(host?.trim()))

  if (targetNameservers.length > 0) return targetNameservers.map(normalizeHost)
  if (config.powerdns.nameservers.length > 0) return config.powerdns.nameservers
  return ['ns1.smtpinfra.com', 'ns2.smtpinfra.com']
}

const publishPlatformRecords = async (
  organizationId: string,
  rrsets: powerdns.PdnsRRSet[],
) => {
  const targets = await resolvePowerDnsTargetsForPlatform(organizationId)
  if (targets.length === 0) {
    return [
      {
        success: false,
        target: 'none',
        error:
          'No DB-backed DNS targets or PDNS_TARGETS are configured for platform DNS publishing',
      },
    ]
  }

  const zoneName = config.platformDns.zone
  const nameservers = await getAdvertisedNameservers(organizationId)
  const steps = []

  for (const dnsTarget of targets) {
    try {
      const apiKey = await powerdns.getApiKey(
        dnsTarget.target,
        dnsTarget.pdnsApiKey ?? config.powerdns.apiKey,
      )
      await powerdns.createZone(
        dnsTarget.target,
        apiKey,
        zoneName,
        [
          powerdns.nsRecord(zoneName, nameservers),
          powerdns.soaRecord(
            zoneName,
            nameservers[0] ?? 'ns1.smtpinfra.com',
            Math.floor(Date.now() / 1000),
            config.platformDns.hostmaster,
          ),
          ...rrsets,
        ],
        nameservers,
      )
      steps.push({ success: true, target: dnsTarget.label })
    } catch (error) {
      steps.push({
        success: false,
        target: dnsTarget.label,
        error: error instanceof Error ? error.message : 'Unknown DNS error',
      })
    }
  }

  return steps
}

export const publishPlatformARecord = async (
  organizationId: string,
  hostname: string,
  ipAddress: string,
) => {
  return publishPlatformRecords(organizationId, [
    powerdns.aRecord(normalizeHost(hostname), ipAddress),
  ])
}

export const setHetznerReverseDnsForIp = async (
  organizationId: string,
  ipAddress: string,
  hostname: string,
) => {
  const provider = await infrastructureRepository.findActiveProvider(
    organizationId,
    'hetzner',
  )
  if (!provider) {
    return {
      success: false,
      skipped: true,
      error: 'No active Hetzner provider is configured',
    }
  }

  const apiKey = decryptSecret(provider.encryptedApiKey)
  const hetznerServer = await hetzner.findServerByIpv4(apiKey, ipAddress)
  if (!hetznerServer) {
    return {
      success: false,
      skipped: true,
      error: `No Hetzner server found with IPv4 ${ipAddress}`,
    }
  }

  const action = await hetzner.changeDnsPtr(
    apiKey,
    hetznerServer.id,
    ipAddress,
    hostname,
  )

  return {
    success: true,
    skipped: false,
    hetznerServerId: hetznerServer.id,
    action,
  }
}

export const ensureClientDnsNamespace = async (
  organizationId: string,
  clientId: string,
) => {
  const client = await clientRepository.findById(organizationId, clientId)
  if (!client) {
    throw new Error('Client not found')
  }

  const baseDomain = config.platformDns.zone
  const clientSlug = slugifyLabel(client.slug || client.name) || 'client'
  const activeTargets =
    await infrastructureRepository.listActiveDnsTargets(organizationId)
  const publicTargets = activeTargets.filter((target) => target.publicIp)

  let status = 'active'
  let metadata: Record<string, unknown> = {
    strategy: 'client-branded-shared-dns',
    targetCount: activeTargets.length,
  }

  let nameservers: ClientNameserver[]
  if (publicTargets.length > 0) {
    const first = publicTargets[0]
    const second = publicTargets[1] ?? publicTargets[0]
    nameservers = [
      {
        host: `ns1.${clientSlug}.${baseDomain}`,
        ip: first.publicIp ?? undefined,
      },
      {
        host: `ns2.${clientSlug}.${baseDomain}`,
        ip: second.publicIp ?? undefined,
      },
    ]

    const dnsSteps = await publishPlatformRecords(
      organizationId,
      nameservers
        .filter((nameserver) => nameserver.ip)
        .map((nameserver) =>
          powerdns.aRecord(nameserver.host, nameserver.ip as string),
        ),
    )

    const failures = dnsSteps.filter((step) => !step.success)
    if (failures.length > 0) {
      status = 'warning'
      metadata = {
        ...metadata,
        dnsSteps,
        warning: 'A record publishing failed',
      }
    } else {
      metadata = { ...metadata, dnsSteps }
    }
  } else {
    nameservers = await getAdvertisedNameservers(organizationId)
      .then((hosts) => hosts.map((host) => ({ host })))
      .catch(() => [])
    status = nameservers.length > 0 ? 'shared' : 'pending'
    metadata = {
      ...metadata,
      warning:
        'No DNS targets with publicIp are configured; using shared/default nameserver hostnames',
    }
  }

  const existing = await infrastructureRepository.findClientDnsNamespace(
    organizationId,
    clientId,
  )

  const namespace = existing
    ? await infrastructureRepository.updateClientDnsNamespace(
        organizationId,
        clientId,
        {
          baseDomain,
          nameservers,
          status,
          metadata,
        },
      )
    : await infrastructureRepository.createClientDnsNamespace({
        organizationId,
        clientId,
        baseDomain,
        nameservers,
        status,
        metadata,
      })

  return mapNamespace(namespace as DBClientDnsNamespace)
}

const buildMailServerCloudInit = (hostname: string) => {
  const fqdn = normalizeHost(hostname)

  return `#cloud-config
hostname: ${fqdn.split('.')[0]}
fqdn: ${fqdn}
manage_etc_hosts: true
debconf_selections:
  postfix: |
    postfix postfix/mailname string ${fqdn}
    postfix postfix/main_mailer_type string Internet Site
package_update: true
packages:
  - postfix
  - postfix-pcre
  - dovecot-core
  - dovecot-imapd
  - dovecot-lmtpd
  - opendkim
  - opendkim-tools
  - pdns-server
  - pdns-backend-sqlite3
  - sqlite3
  - curl
  - openssl
  - ufw
write_files:
  - path: /usr/local/sbin/smtpinfra-configure-powerdns
    owner: root:root
    permissions: '0755'
    content: |
      #!/usr/bin/env bash
      set -euo pipefail
      pdns_api_key_file=/etc/powerdns/smtpinfra-api-key
      if [ ! -s "$pdns_api_key_file" ]; then
        install -m 0600 -o root -g root /dev/null "$pdns_api_key_file"
        openssl rand -hex 24 > "$pdns_api_key_file"
      fi
      pdns_api_key="$(tr -d '\\n' < "$pdns_api_key_file")"
      pdns_local_address="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i <= NF; i++) if ($i == "src") {print $(i + 1); exit}}')"
      [ -n "$pdns_local_address" ] || pdns_local_address="0.0.0.0"

      install -d -m 0755 /etc/powerdns/pdns.d
      install -d -m 0755 /var/lib/powerdns
      if [ ! -s /var/lib/powerdns/pdns.sqlite3 ]; then
        pdns_schema_path="$(find /usr/share/doc /usr/share/pdns-backend-sqlite3 /usr/share/pdns -path '*schema.sqlite3.sql*' -type f 2>/dev/null | head -1 || true)"
        if [ -n "$pdns_schema_path" ]; then
          zcat -f "$pdns_schema_path" | sqlite3 /var/lib/powerdns/pdns.sqlite3
        else
          sqlite3 /var/lib/powerdns/pdns.sqlite3 <<'SMTPINFRA_PDNS_SCHEMA'
      CREATE TABLE IF NOT EXISTS domains (id INTEGER PRIMARY KEY, name VARCHAR(255) NOT NULL COLLATE NOCASE, master VARCHAR(128) DEFAULT NULL, last_check INTEGER DEFAULT NULL, type VARCHAR(6) NOT NULL, notified_serial INTEGER DEFAULT NULL, account VARCHAR(40) DEFAULT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS name_index ON domains(name);
      CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY, domain_id INTEGER DEFAULT NULL, name VARCHAR(255) DEFAULT NULL, type VARCHAR(10) DEFAULT NULL, content VARCHAR(65535) DEFAULT NULL, ttl INTEGER DEFAULT NULL, prio INTEGER DEFAULT NULL, disabled BOOLEAN DEFAULT 0, ordername VARCHAR(255), auth BOOL DEFAULT 1);
      CREATE INDEX IF NOT EXISTS rec_name_index ON records(name);
      CREATE INDEX IF NOT EXISTS nametype_index ON records(name,type);
      CREATE INDEX IF NOT EXISTS domain_id ON records(domain_id);
      CREATE TABLE IF NOT EXISTS supermasters (ip VARCHAR(64) NOT NULL, nameserver VARCHAR(255) NOT NULL COLLATE NOCASE, account VARCHAR(40) NOT NULL);
      CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY, domain_id INTEGER NOT NULL, name VARCHAR(255) NOT NULL, type VARCHAR(10) NOT NULL, modified_at INTEGER NOT NULL, account VARCHAR(40) DEFAULT NULL, comment VARCHAR(65535) NOT NULL);
      CREATE INDEX IF NOT EXISTS comments_name_type_idx ON comments(name, type);
      CREATE INDEX IF NOT EXISTS comments_order_idx ON comments(domain_id, modified_at);
      CREATE TABLE IF NOT EXISTS domainmetadata (id INTEGER PRIMARY KEY, domain_id INT NOT NULL, kind VARCHAR(32), content TEXT);
      CREATE INDEX IF NOT EXISTS domainmetadata_idx ON domainmetadata(domain_id, kind);
      CREATE TABLE IF NOT EXISTS cryptokeys (id INTEGER PRIMARY KEY, domain_id INT NOT NULL, flags INT NOT NULL, active BOOL, published BOOL DEFAULT 1, content TEXT);
      CREATE INDEX IF NOT EXISTS domainidindex ON cryptokeys(domain_id);
      CREATE TABLE IF NOT EXISTS tsigkeys (id INTEGER PRIMARY KEY, name VARCHAR(255), algorithm VARCHAR(50), secret VARCHAR(255));
      CREATE UNIQUE INDEX IF NOT EXISTS namealgoindex ON tsigkeys(name, algorithm);
      SMTPINFRA_PDNS_SCHEMA
        fi
      fi
      chown -R pdns:pdns /var/lib/powerdns

      for pdns_conf in /etc/powerdns/pdns.conf /etc/powerdns/pdns.d/*.conf; do
        [ "$pdns_conf" = "/etc/powerdns/pdns.d/smtpinfra.conf" ] && continue
        [ -f "$pdns_conf" ] || continue
        sed -i -E 's/^[[:space:]]*launch[+]*[[:space:]]*=/# smtpinfra disabled: &/' "$pdns_conf"
      done

      cat > /etc/powerdns/pdns.d/smtpinfra.conf <<SMTPINFRA_PDNS_CONF
      launch=gsqlite3
      gsqlite3-database=/var/lib/powerdns/pdns.sqlite3
      local-address=$pdns_local_address
      local-port=53
      webserver=yes
      webserver-address=127.0.0.1
      webserver-port=8081
      webserver-allow-from=127.0.0.1,::1
      api=yes
      api-key=$pdns_api_key
      SMTPINFRA_PDNS_CONF
  - path: /usr/local/bin/dovecot-add-mailbox
    owner: root:root
    permissions: '0755'
    content: |
      #!/usr/bin/env bash
      set -euo pipefail
      email="$1"
      local_part="\${email%@*}"
      domain="\${email#*@}"
      password="$(openssl rand -base64 18 | tr -d '\\n')"
      hash="$(doveadm pw -s SHA512-CRYPT -p "$password")"
      install -d -m 0750 -o vmail -g vmail "/var/mail/vhosts/$domain/$local_part"
      touch /etc/dovecot/users
      grep -v "^$email:" /etc/dovecot/users > /etc/dovecot/users.tmp || true
      printf '%s:%s::::::\\n' "$email" "$hash" >> /etc/dovecot/users.tmp
      mv /etc/dovecot/users.tmp /etc/dovecot/users
      chown root:dovecot /etc/dovecot/users
      chmod 0640 /etc/dovecot/users
      mkdir -p /etc/postfix/virtual
      touch /etc/postfix/virtual/domains /etc/postfix/virtual/mailboxes
      grep -qxF "$domain OK" /etc/postfix/virtual/domains || printf '%s OK\\n' "$domain" >> /etc/postfix/virtual/domains
      grep -v "^$email[[:space:]]" /etc/postfix/virtual/mailboxes > /etc/postfix/virtual/mailboxes.tmp || true
      printf '%s %s/%s/\\n' "$email" "$domain" "$local_part" >> /etc/postfix/virtual/mailboxes.tmp
      mv /etc/postfix/virtual/mailboxes.tmp /etc/postfix/virtual/mailboxes
      postmap /etc/postfix/virtual/domains
      postmap /etc/postfix/virtual/mailboxes
      systemctl reload postfix || true
      systemctl reload dovecot || true
      printf 'PROVISIONED_PASS:%s\\n' "$password"
  - path: /usr/local/bin/dovecot-remove-mailbox
    owner: root:root
    permissions: '0755'
    content: |
      #!/usr/bin/env bash
      set -euo pipefail
      email="$1"
      local_part="\${email%@*}"
      domain="\${email#*@}"
      if [ -f /etc/dovecot/users ]; then
        grep -v "^$email:" /etc/dovecot/users > /etc/dovecot/users.tmp || true
        mv /etc/dovecot/users.tmp /etc/dovecot/users
        chown root:dovecot /etc/dovecot/users
        chmod 0640 /etc/dovecot/users
      fi
      if [ -f /etc/postfix/virtual/mailboxes ]; then
        grep -v "^$email[[:space:]]" /etc/postfix/virtual/mailboxes > /etc/postfix/virtual/mailboxes.tmp || true
        mv /etc/postfix/virtual/mailboxes.tmp /etc/postfix/virtual/mailboxes
        postmap /etc/postfix/virtual/mailboxes || true
      fi
      if [ -d "/var/mail/vhosts/$domain/$local_part" ]; then
        mv "/var/mail/vhosts/$domain/$local_part" "/var/mail/vhosts/$domain/$local_part.archived.$(date +%s)"
      fi
      systemctl reload postfix || true
      systemctl reload dovecot || true
  - path: /etc/dovecot/conf.d/99-smtpinfra-auth.conf
    owner: root:root
    permissions: '0644'
    content: |
      service auth {
        unix_listener /var/spool/postfix/private/auth {
          mode = 0660
          user = postfix
          group = postfix
        }
      }
runcmd:
  - /usr/local/sbin/smtpinfra-configure-powerdns
  - groupadd -g 5000 vmail || true
  - useradd -u 5000 -g vmail -s /usr/sbin/nologin -d /var/mail/vhosts vmail || true
  - install -d -m 0750 -o vmail -g vmail /var/mail/vhosts
  - install -d /etc/postfix/virtual
  - touch /etc/postfix/virtual/domains /etc/postfix/virtual/mailboxes /etc/dovecot/users
  - chown root:dovecot /etc/dovecot/users
  - chmod 0640 /etc/dovecot/users
  - printf 'passdb {\\n  driver = passwd-file\\n  args = scheme=SHA512-CRYPT username_format=%%u /etc/dovecot/users\\n}\\nuserdb {\\n  driver = static\\n  args = uid=vmail gid=vmail home=/var/mail/vhosts/%%d/%%n\\n}\\n' > /etc/dovecot/conf.d/auth-passwdfile.conf.ext
  - grep -qxF '!include auth-passwdfile.conf.ext' /etc/dovecot/conf.d/10-auth.conf || printf '\\n!include auth-passwdfile.conf.ext\\n' >> /etc/dovecot/conf.d/10-auth.conf
  - sed -i 's#^mail_location =.*#mail_location = maildir:/var/mail/vhosts/%d/%n#' /etc/dovecot/conf.d/10-mail.conf || true
  - touch /etc/opendkim/signing.table /etc/opendkim/key.table /etc/opendkim/trusted.hosts
  - chown -R opendkim:opendkim /etc/opendkim
  - grep -q '^Socket' /etc/opendkim.conf && sed -i 's#^Socket.*#Socket inet:8891@localhost#' /etc/opendkim.conf || printf '\\nSocket inet:8891@localhost\\n' >> /etc/opendkim.conf
  - grep -q '^KeyTable' /etc/opendkim.conf && sed -i 's#^KeyTable.*#KeyTable refile:/etc/opendkim/key.table#' /etc/opendkim.conf || printf '\\nKeyTable refile:/etc/opendkim/key.table\\n' >> /etc/opendkim.conf
  - grep -q '^SigningTable' /etc/opendkim.conf && sed -i 's#^SigningTable.*#SigningTable refile:/etc/opendkim/signing.table#' /etc/opendkim.conf || printf '\\nSigningTable refile:/etc/opendkim/signing.table\\n' >> /etc/opendkim.conf
  - grep -q '^ExternalIgnoreList' /etc/opendkim.conf && sed -i 's#^ExternalIgnoreList.*#ExternalIgnoreList refile:/etc/opendkim/trusted.hosts#' /etc/opendkim.conf || printf '\\nExternalIgnoreList refile:/etc/opendkim/trusted.hosts\\n' >> /etc/opendkim.conf
  - grep -q '^InternalHosts' /etc/opendkim.conf && sed -i 's#^InternalHosts.*#InternalHosts refile:/etc/opendkim/trusted.hosts#' /etc/opendkim.conf || printf '\\nInternalHosts refile:/etc/opendkim/trusted.hosts\\n' >> /etc/opendkim.conf
  - postconf -e "myhostname = ${fqdn}"
  - postconf -e "virtual_mailbox_domains = hash:/etc/postfix/virtual/domains"
  - postconf -e "virtual_mailbox_base = /var/mail/vhosts"
  - postconf -e "virtual_mailbox_maps = hash:/etc/postfix/virtual/mailboxes"
  - postconf -e "virtual_uid_maps = static:5000"
  - postconf -e "virtual_gid_maps = static:5000"
  - postconf -e "smtpd_sasl_type = dovecot"
  - postconf -e "smtpd_sasl_path = private/auth"
  - postconf -e "smtpd_sasl_auth_enable = yes"
  - postconf -e "smtpd_recipient_restrictions = permit_sasl_authenticated,reject_unauth_destination"
  - postconf -e "milter_default_action = accept"
  - postconf -e "milter_protocol = 6"
  - postconf -e "smtpd_milters = inet:127.0.0.1:8891"
  - postconf -e "non_smtpd_milters = inet:127.0.0.1:8891"
  - postconf -M submission/inet="submission inet n - y - - smtpd"
  - postconf -P "submission/inet/syslog_name=postfix/submission"
  - postconf -P "submission/inet/smtpd_tls_security_level=encrypt"
  - postconf -P "submission/inet/smtpd_sasl_auth_enable=yes"
  - postconf -P "submission/inet/smtpd_recipient_restrictions=permit_sasl_authenticated,reject"
  - postmap /etc/postfix/virtual/domains
  - postmap /etc/postfix/virtual/mailboxes
  - systemctl enable postfix dovecot opendkim pdns
  - systemctl restart postfix dovecot opendkim pdns
  - ufw allow 22/tcp
  - ufw allow 53/tcp
  - ufw allow 53/udp
  - ufw allow 25/tcp
  - ufw allow 465/tcp
  - ufw allow 587/tcp
  - ufw allow 993/tcp
  - ufw --force enable
`
}

const allocateHostname = async (
  organizationId: string,
  clientId: string,
  requestedHostname?: string,
) => {
  if (requestedHostname?.trim()) return normalizeHost(requestedHostname)

  const client = await clientRepository.findById(organizationId, clientId)
  if (!client) {
    throw new Error('Client not found')
  }

  const servers = await serverRepository.findAll(organizationId, clientId)
  const next = String(servers.length + 1).padStart(3, '0')
  const clientSlug = slugifyLabel(client.slug || client.name) || 'client'
  return `smtp-${clientSlug}-${next}.${config.platformDns.zone}`
}

export const provisionHetznerMailServer = async (
  data: ProvisionHetznerMailServerRequest,
) => {
  const provider = data.providerId
    ? await infrastructureRepository.findProviderById(
        data.organizationId,
        data.providerId,
      )
    : await infrastructureRepository.findActiveProvider(
        data.organizationId,
        'hetzner',
      )

  if (!provider) {
    throw new Error('Active Hetzner provider not found')
  }
  if (provider.provider !== 'hetzner') {
    throw new Error('Selected provider is not Hetzner')
  }

  const client = await clientRepository.findById(
    data.organizationId,
    data.clientId,
  )
  if (!client) {
    throw new Error('Client not found')
  }

  const hostname = await allocateHostname(
    data.organizationId,
    data.clientId,
    data.hostname,
  )
  const serverName = data.name || hostname
  const job = await infrastructureRepository.createProvisioningJob({
    organizationId: data.organizationId,
    clientId: data.clientId,
    infrastructureProviderId: provider.id,
    serverId: null,
    type: 'hetzner_mail_server',
    status: 'running',
    currentStep: 'creating_hetzner_server',
    input: {
      name: serverName,
      hostname,
      location: data.location,
      serverType: data.serverType,
      image: data.image,
      createFirewall: data.createFirewall,
      startAfterCreate: data.startAfterCreate,
    },
    result: {},
    errorMessage: null,
    startedAt: new Date(),
    completedAt: null,
  })

  const updateJob = (
    patch: Parameters<typeof infrastructureRepository.updateProvisioningJob>[2],
  ) =>
    infrastructureRepository.updateProvisioningJob(
      data.organizationId,
      job.id,
      patch,
    )

  try {
    const providerConfig = parseRecord(provider.config)
    const serverType =
      data.serverType ||
      parseString(providerConfig.defaultServerType, 'cx23') ||
      'cx23'
    const location =
      data.location ||
      parseString(providerConfig.defaultLocation, 'ash') ||
      'ash'
    const image =
      data.image ||
      parseString(providerConfig.defaultImage, 'ubuntu-24.04') ||
      'ubuntu-24.04'
    const sshKeys =
      data.sshKeyIds.length > 0
        ? data.sshKeyIds
        : parseStringArray(providerConfig.defaultSshKeyIds)
    const apiKey = decryptSecret(provider.encryptedApiKey)

    const namespace = await ensureClientDnsNamespace(
      data.organizationId,
      data.clientId,
    )

    const createResponse = await hetzner.createServer(apiKey, {
      name: serverName,
      server_type: serverType,
      image,
      location,
      ssh_keys: sshKeys,
      start_after_create: data.startAfterCreate,
      user_data: buildMailServerCloudInit(hostname),
      labels: {
        managed_by: 'smtpinfra',
        purpose: 'mail-server',
        client: slugifyLabel(client.slug || client.name) || 'client',
      },
    })

    const publicIp = hetzner.getPrimaryIpv4(createResponse.server)
    if (!publicIp) {
      throw new Error(
        'Hetzner server was created without a public IPv4 address',
      )
    }

    await updateJob({
      currentStep: 'configuring_rdns',
      result: {
        hetznerServerId: createResponse.server.id,
        publicIp,
        rootPasswordReturned: Boolean(createResponse.root_password),
      },
    })

    const ptrAction = await hetzner.changeDnsPtr(
      apiKey,
      createResponse.server.id,
      publicIp,
      hostname,
    )

    let firewall: Awaited<
      ReturnType<typeof hetzner.createMailFirewall>
    > | null = null
    if (data.createFirewall) {
      await updateJob({ currentStep: 'configuring_firewall' })
      firewall = await hetzner.createMailFirewall(
        apiKey,
        `${serverName}-mail`,
        createResponse.server.id,
      )
    }

    await updateJob({ currentStep: 'publishing_platform_dns' })
    const platformDnsSteps = await publishPlatformARecord(
      data.organizationId,
      hostname,
      publicIp,
    )

    await updateJob({ currentStep: 'creating_server_inventory' })
    const server = await serverRepository.create({
      organizationId: data.organizationId,
      clientId: data.clientId,
      name: serverName,
      hostname,
      ipAddress: publicIp,
      provider: 'hetzner',
      smtpConfig: {
        host: hostname,
        port: DEFAULT_SMTP_PORT,
        secure: false,
        tls: true,
      },
      imapConfig: null,
      sshConfig: {
        host: publicIp,
        port: 22,
        mailboxAddCommand: '/usr/local/bin/dovecot-add-mailbox',
        mailboxRemoveCommand: '/usr/local/bin/dovecot-remove-mailbox',
        nameservers: namespace.nameservers,
      },
      status: 'disconnected',
    })

    try {
      const ipAddress = await reputationRepository.createIpAddress({
        organizationId: data.organizationId,
        serverId: server.id,
        address: publicIp,
      })
      if (ipAddress) {
        await addIpBlacklistCheck(data.organizationId, ipAddress.id)
      }
    } catch (error) {
      logger.warn(
        { error, serverId: server.id, ipAddress: publicIp },
        'Failed to register newly provisioned Hetzner IP for reputation checks',
      )
    }

    await createLog({
      organizationId: data.organizationId,
      level: 'info',
      category: 'server',
      message: `Hetzner mail server "${serverName}" provisioned`,
      metadata: {
        serverId: server.id,
        clientId: data.clientId,
        hetznerServerId: createResponse.server.id,
        publicIp,
        hostname,
      },
    })

    const completed = await updateJob({
      status: 'completed',
      currentStep: 'completed',
      serverId: server.id,
      completedAt: new Date(),
      result: {
        hetznerServerId: createResponse.server.id,
        publicIp,
        hostname,
        serverId: server.id,
        ptrAction,
        firewall,
        platformDnsSteps,
        clientDnsNamespace: namespace,
        rootPasswordReturned: Boolean(createResponse.root_password),
      },
    })

    return {
      job: completed ? mapProvisioningJob(completed) : mapProvisioningJob(job),
      server,
      namespace,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    const failed = await updateJob({
      status: 'failed',
      errorMessage: message,
      completedAt: new Date(),
    })

    await createLog({
      organizationId: data.organizationId,
      level: 'error',
      category: 'server',
      message: `Hetzner mail server provisioning failed: ${message}`,
      metadata: { clientId: data.clientId, jobId: job.id },
    })

    return {
      job: failed ? mapProvisioningJob(failed) : mapProvisioningJob(job),
      error: message,
    }
  }
}

export const getProvisioningJob = async (
  organizationId: string,
  jobId: string,
) => {
  const job = await infrastructureRepository.findProvisioningJob(
    organizationId,
    jobId,
  )
  return job ? mapProvisioningJob(job) : null
}

export const listProvisioningJobs = async (
  organizationId: string,
  filters?: {
    clientId?: string
    serverId?: string
    status?: string
    limit?: number
  },
) => {
  const jobs = await infrastructureRepository.listProvisioningJobs(
    organizationId,
    filters,
  )
  return jobs.map(mapProvisioningJob)
}

export const createDeliverabilitySignal = async (
  data: CreateDeliverabilitySignalRequest,
) => {
  return infrastructureRepository.createDeliverabilitySignal({
    organizationId: data.organizationId,
    clientId: data.clientId ?? null,
    serverId: data.serverId ?? null,
    domainId: data.domainId ?? null,
    inboxId: data.inboxId ?? null,
    source: data.source,
    metric: data.metric,
    value: data.value,
    dimensions: data.dimensions ?? {},
    occurredAt: data.occurredAt ?? new Date(),
  })
}

export const getDefaultSmtpPort = () => DEFAULT_SMTP_PORT
export const getDefaultImapPort = () => DEFAULT_IMAP_PORT

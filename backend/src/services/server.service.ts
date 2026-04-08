import * as serverRepository from '@/repositories/server.repository'
import * as domainRepository from '@/repositories/domain.repository'
import * as inboxRepository from '@/repositories/inbox.repository'
import {
  provisionMailbox,
  deprovisionMailbox,
} from '@/services/provision.service'
import {
  provisionDomain as provisionDomainDns,
  deprovisionDomain as deprovisionDomainDns,
} from '@/services/dns-provision.service'
import * as reputationRepository from '@/repositories/reputation.repository'
import { createLog } from '@/repositories/log.repository'
import { addIpBlacklistCheck } from '@/queues'
import {
  CreateServerRequest,
  UpdateServerRequest,
  CreateDomainRequest,
  UpdateDomainRequest,
  CreateInboxRequest,
  UpdateInboxRequest,
} from '@shared/types/src/requests/servers'
import * as smtpSendService from '@/services/smtp-send.service'
import * as smartleadIntegration from '@/integrations/smartlead.integration'
import * as settingsService from '@/services/settings.service'
import logger from '@/lib/logger'
import nodemailer from 'nodemailer'
import dns from 'dns/promises'

// Server operations
export const getServers = async (organizationId: string) => {
  return await serverRepository.getAllServersWithCounts(organizationId)
}

export const getServer = async (organizationId: string, serverId: string) => {
  return await serverRepository.getServerWithCounts(organizationId, serverId)
}

export const createServer = async (data: CreateServerRequest) => {
  const server = await serverRepository.create({
    organizationId: data.organizationId,
    name: data.name,
    hostname: data.hostname,
    ipAddress: data.ipAddress,
    provider: data.provider ?? null,
    smtpConfig: data.smtpConfig,
    imapConfig: data.imapConfig ?? null,
    sshConfig: data.sshConfig ?? null,
    status: 'disconnected',
  })

  await createLog({
    organizationId: data.organizationId,
    level: 'info',
    category: 'server',
    message: `Server "${data.name}" created`,
    metadata: { serverId: server.id },
  })

  // Register the IP and immediately queue a reputation check
  if (data.ipAddress) {
    const ipAddress = await reputationRepository.createIpAddress({
      organizationId: data.organizationId,
      serverId: server.id,
      address: data.ipAddress,
    })
    if (ipAddress) {
      await addIpBlacklistCheck(data.organizationId, ipAddress.id).catch(
        (err) =>
          logger.warn({ err }, 'Failed to queue initial blacklist check'),
      )
    }
  }

  return server
}

export const updateServer = async (
  organizationId: string,
  serverId: string,
  data: Omit<UpdateServerRequest, 'organizationId' | 'serverId'>,
) => {
  const updateData: Record<string, unknown> = {}

  if (data.name) updateData.name = data.name
  if (data.hostname) updateData.hostname = data.hostname
  if (data.ipAddress) updateData.ipAddress = data.ipAddress
  if (data.provider !== undefined) updateData.provider = data.provider
  if (data.smtpConfig) updateData.smtpConfig = data.smtpConfig
  if (data.imapConfig) updateData.imapConfig = data.imapConfig
  if (data.sshConfig) updateData.sshConfig = data.sshConfig

  const server = await serverRepository.update(
    organizationId,
    serverId,
    updateData,
  )

  if (server) {
    await createLog({
      organizationId,
      level: 'info',
      category: 'server',
      message: `Server "${server.name}" updated`,
      metadata: { serverId },
    })
  }

  return server
}

export const deleteServer = async (
  organizationId: string,
  serverId: string,
) => {
  const server = await serverRepository.findById(organizationId, serverId)
  const deleted = await serverRepository.remove(organizationId, serverId)

  if (deleted && server) {
    await createLog({
      organizationId,
      level: 'info',
      category: 'server',
      message: `Server "${server.name}" deleted`,
      metadata: { serverId },
    })
  }

  return deleted
}

export const updateServerStatus = async (
  organizationId: string,
  serverId: string,
  status: string,
  errorMessage?: string | null,
) => {
  return await serverRepository.updateStatus(
    organizationId,
    serverId,
    status,
    errorMessage,
  )
}

// Test server SMTP connection
export const testServerConnection = async (
  organizationId: string,
  serverId: string,
): Promise<{
  connected: boolean
  error?: string
  responseTime?: number
}> => {
  const server = await serverRepository.findById(organizationId, serverId)
  if (!server) {
    return { connected: false, error: 'Server not found' }
  }

  const startTime = Date.now()

  try {
    // Parse SMTP config
    const smtpConfig =
      typeof server.smtpConfig === 'string'
        ? JSON.parse(server.smtpConfig)
        : server.smtpConfig

    if (!smtpConfig || !smtpConfig.host) {
      return { connected: false, error: 'SMTP configuration is missing' }
    }

    // Create transporter with server's SMTP config
    // port 465 = implicit SSL/TLS (secure: true), port 587 = STARTTLS (secure: false)
    const port = smtpConfig.port || 587
    const secure =
      port === 465 ? true : port === 587 ? false : (smtpConfig.secure ?? false)
    const transporter = nodemailer.createTransport({
      host: smtpConfig.host,
      port,
      secure,
      auth: {
        user: smtpConfig.username || smtpConfig.user || '',
        pass: smtpConfig.password || smtpConfig.pass || '',
      },
      tls: {
        rejectUnauthorized: false, // Allow self-signed certs
      },
      connectionTimeout: 10000, // 10 second timeout
      greetingTimeout: 10000,
    })

    // Verify connection
    await transporter.verify()

    const responseTime = Date.now() - startTime

    // Update server status to connected
    await serverRepository.updateStatus(
      organizationId,
      serverId,
      'connected',
      null,
    )

    await createLog({
      organizationId,
      level: 'info',
      category: 'server',
      message: `Connection test successful for server "${server.name}"`,
      metadata: { serverId, responseTime },
    })

    return { connected: true, responseTime }
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown error'
    const responseTime = Date.now() - startTime

    // Update server status to error
    await serverRepository.updateStatus(
      organizationId,
      serverId,
      'error',
      errorMessage,
    )

    await createLog({
      organizationId,
      level: 'error',
      category: 'server',
      message: `Connection test failed for server "${server.name}": ${errorMessage}`,
      metadata: { serverId, error: errorMessage, responseTime },
    })

    return { connected: false, error: errorMessage, responseTime }
  }
}

// Domain operations
export const getDomains = async (organizationId: string, serverId?: string) => {
  return await domainRepository.getDomainsWithInboxCount(
    organizationId,
    serverId,
  )
}

export const getDomain = async (organizationId: string, domainId: string) => {
  return await domainRepository.findById(organizationId, domainId)
}

export const createDomain = async (data: CreateDomainRequest) => {
  // Check if domain already exists
  const existing = await domainRepository.findByName(
    data.organizationId,
    data.name,
  )
  if (existing) {
    throw new Error('Domain already exists')
  }

  const server = await serverRepository.findById(
    data.organizationId,
    data.serverId,
  )
  if (!server) {
    throw new Error('Server not found')
  }

  const domain = await domainRepository.create({
    organizationId: data.organizationId,
    serverId: data.serverId,
    name: data.name,
    dnsRecords: data.dnsRecords || {},
    dnsStatus: {},
  })

  await createLog({
    organizationId: data.organizationId,
    level: 'info',
    category: 'server',
    message: `Domain "${data.name}" created`,
    metadata: { domainId: domain.id, serverId: data.serverId },
  })

  // Auto-provision DNS on the mail server (PowerDNS zone, DKIM keys,
  // OpenDKIM config, Postfix virtual domain). Runs in background so
  // the API response isn't delayed by SSH operations.
  provisionDomainDns(data.organizationId, data.serverId, data.name)
    .then(async (result) => {
      // Store the generated DNS records (including DKIM public key) in the domain
      const dnsRecords = {
        ...(data.dnsRecords || {}),
        spf: result.dnsRecords.spf,
        dkim: result.dnsRecords.dkim
          ? {
              selector: result.dnsRecords.dkim.selector,
              publicKey: result.dnsRecords.dkim.publicKey,
              host: result.dnsRecords.dkim.host,
            }
          : undefined,
        dmarc: result.dnsRecords.dmarc,
        mx: result.dnsRecords.mx,
      }

      // Build initial DNS status from provisioning results
      const powerDnsStep = result.steps.find(
        (step) => step.step === 'powerdns_zone',
      )
      const dnsStatus: Record<string, unknown> = {
        provisioned: result.success,
        provisionedAt: new Date().toISOString(),
        provisionSteps: result.steps,
      }
      if (powerDnsStep && !powerDnsStep.success) {
        dnsStatus.provisionError = powerDnsStep.error
      }

      await domainRepository.update(data.organizationId, domain.id, {
        dnsRecords,
        dnsStatus,
      })

      const failedSteps = result.steps.filter((s) => !s.success)
      if (failedSteps.length > 0) {
        await createLog({
          organizationId: data.organizationId,
          level: 'warning',
          category: 'server',
          message: `DNS provisioning partially failed for "${data.name}": ${failedSteps.map((s) => s.step).join(', ')}`,
          metadata: { domainId: domain.id, steps: result.steps },
        })
      } else {
        await createLog({
          organizationId: data.organizationId,
          level: 'info',
          category: 'server',
          message: `DNS fully provisioned for "${data.name}" (PowerDNS + DKIM + OpenDKIM + Postfix)`,
          metadata: { domainId: domain.id, dkimSelector: result.dkimSelector },
        })
      }
    })
    .catch((err) => {
      logger.warn(
        { error: err, domain: data.name },
        'Background DNS provisioning failed',
      )
    })

  return domain
}

export const updateDomain = async (
  organizationId: string,
  domainId: string,
  data: Omit<UpdateDomainRequest, 'organizationId' | 'domainId'>,
) => {
  const updateData: Record<string, unknown> = {}

  if (data.dnsRecords) {
    updateData.dnsRecords = data.dnsRecords
  }

  return await domainRepository.update(organizationId, domainId, updateData)
}

export const deleteDomain = async (
  organizationId: string,
  domainId: string,
) => {
  const domain = await domainRepository.findById(organizationId, domainId)
  const deleted = await domainRepository.remove(organizationId, domainId)

  if (deleted && domain) {
    await createLog({
      organizationId,
      level: 'info',
      category: 'server',
      message: `Domain "${domain.name}" deleted`,
      metadata: { domainId },
    })

    // Deprovision DNS on the mail server (PowerDNS zone, OpenDKIM, Postfix)
    deprovisionDomainDns(organizationId, domain.serverId, domain.name).catch(
      (err) => {
        logger.warn(
          { error: err, domain: domain.name },
          'Background DNS deprovisioning failed',
        )
      },
    )
  }

  return deleted
}

export const verifyDomainDns = async (
  organizationId: string,
  domainId: string,
) => {
  const domain = await domainRepository.findById(organizationId, domainId)
  if (!domain) {
    throw new Error('Domain not found')
  }

  const domainName = domain.name
  const existingDnsStatus =
    typeof domain.dnsStatus === 'string'
      ? (JSON.parse(domain.dnsStatus) as Record<string, unknown>)
      : ((domain.dnsStatus as Record<string, unknown> | null) ?? {})
  const dnsStatus: {
    spf: {
      verified: boolean
      record?: string
      error?: string
      checkedAt: string
    }
    dkim: {
      verified: boolean
      record?: string
      error?: string
      checkedAt: string
    }
    dmarc: {
      verified: boolean
      record?: string
      error?: string
      checkedAt: string
    }
  } = {
    spf: { verified: false, checkedAt: new Date().toISOString() },
    dkim: { verified: false, checkedAt: new Date().toISOString() },
    dmarc: { verified: false, checkedAt: new Date().toISOString() },
  }

  // Check SPF record
  try {
    const txtRecords = await dns.resolveTxt(domainName)
    const spfRecord = txtRecords.flat().find((r) => r.startsWith('v=spf1'))
    if (spfRecord) {
      dnsStatus.spf = {
        verified: true,
        record: spfRecord,
        checkedAt: new Date().toISOString(),
      }
    } else {
      dnsStatus.spf.error = 'No SPF record found'
    }
  } catch (error) {
    dnsStatus.spf.error =
      error instanceof Error ? error.message : 'Failed to check SPF'
  }

  // Check DKIM record — read stored selector from dnsRecords rather than brute-forcing
  const storedDnsRecords =
    typeof domain.dnsRecords === 'string'
      ? (JSON.parse(domain.dnsRecords) as Record<string, unknown>)
      : (domain.dnsRecords as Record<string, unknown>)
  // dnsRecords.dkim.host is stored as "<selector>._domainkey"
  const dkimHost = (storedDnsRecords?.dkim as { host?: string } | undefined)
    ?.host
  const storedSelector = dkimHost?.split('._domainkey')[0]
  const dkimSelectors = storedSelector
    ? [storedSelector]
    : ['default', 'google', 'selector1', 'selector2', 'k1', 'dkim', 'mail']

  for (const selector of dkimSelectors) {
    try {
      const dkimDomain = `${selector}._domainkey.${domainName}`
      const txtRecords = await dns.resolveTxt(dkimDomain)
      const dkimRecord = txtRecords.flat().find((r) => r.includes('v=DKIM1'))
      if (dkimRecord) {
        dnsStatus.dkim = {
          verified: true,
          record: `${selector}: ${dkimRecord.substring(0, 50)}...`,
          checkedAt: new Date().toISOString(),
        }
        break
      }
    } catch {
      // Try next selector
    }
  }
  if (!dnsStatus.dkim.verified) {
    dnsStatus.dkim.error = storedSelector
      ? `No DKIM record found for selector "${storedSelector}"`
      : 'No DKIM record found for common selectors'
  }

  // Check DMARC record
  try {
    const dmarcDomain = `_dmarc.${domainName}`
    const txtRecords = await dns.resolveTxt(dmarcDomain)
    const dmarcRecord = txtRecords.flat().find((r) => r.startsWith('v=DMARC1'))
    if (dmarcRecord) {
      dnsStatus.dmarc = {
        verified: true,
        record: dmarcRecord,
        checkedAt: new Date().toISOString(),
      }
    } else {
      dnsStatus.dmarc.error = 'No DMARC record found'
    }
  } catch (error) {
    dnsStatus.dmarc.error =
      error instanceof Error ? error.message : 'Failed to check DMARC'
  }

  // Determine overall verification status
  const allVerified =
    dnsStatus.spf.verified &&
    dnsStatus.dkim.verified &&
    dnsStatus.dmarc.verified
  const verifiedAt = allVerified ? new Date() : null

  await createLog({
    organizationId,
    level: allVerified ? 'info' : 'warning',
    category: 'server',
    message: `DNS verification for "${domainName}": SPF=${dnsStatus.spf.verified}, DKIM=${dnsStatus.dkim.verified}, DMARC=${dnsStatus.dmarc.verified}`,
    metadata: { domainId, dnsStatus },
  })

  return await domainRepository.updateDnsStatus(
    organizationId,
    domainId,
    {
      ...existingDnsStatus,
      ...dnsStatus,
    },
    verifiedAt,
  )
}

// Inbox operations
export const getInboxes = async (
  organizationId: string,
  serverId?: string,
  domainId?: string,
) => {
  return await inboxRepository.getInboxesWithDomainInfo(
    organizationId,
    serverId,
    domainId,
  )
}

export const getInbox = async (organizationId: string, inboxId: string) => {
  return await inboxRepository.findById(organizationId, inboxId)
}

export const createInbox = async (data: CreateInboxRequest) => {
  // Check if inbox already exists
  const existing = await inboxRepository.findByEmail(
    data.organizationId,
    data.email,
  )
  if (existing) {
    throw new Error('Inbox already exists')
  }

  const inbox = await inboxRepository.create({
    organizationId: data.organizationId,
    serverId: data.serverId,
    domainId: data.domainId,
    email: data.email,
    displayName: data.displayName,
    smtpCredentials: data.smtpCredentials,
    imapCredentials: data.imapCredentials ?? null,
    status: 'active',
    sendingLimits: data.sendingLimits || {
      dailyLimit: 100,
      hourlyLimit: 20,
      minDelay: 60,
      maxDelay: 180,
    },
    warmupConfig: data.warmupConfig ?? null,
    stats: {},
  })

  await createLog({
    organizationId: data.organizationId,
    level: 'info',
    category: 'server',
    message: `Inbox "${data.email}" created`,
    metadata: { inboxId: inbox.id },
  })

  // Auto-provision Dovecot mailbox on the server (no-op if SSH not configured).
  // The provision script returns a per-mailbox password for both SMTP relay and
  // IMAP direct auth — store it in imapCredentials for Smartlead compatibility.
  provisionMailbox(data.serverId, data.email)
    .then(async (provisionedPassword) => {
      if (!data.imapCredentials) {
        // Resolve the SMTP / IMAP host from the server's config
        const server = await serverRepository.findById(
          data.organizationId,
          data.serverId,
        )
        const smtpConfig = server?.smtpConfig
          ? ((typeof server.smtpConfig === 'string'
              ? JSON.parse(server.smtpConfig)
              : server.smtpConfig) as Record<string, unknown>)
          : null

        const imapHost =
          (smtpConfig?.host as string | undefined) ??
          server?.hostname ??
          data.email.split('@')[1]

        // Use the provisioned password if available, otherwise fall back to the
        // SMTP password — both should work for IMAP auth on the mailserver.
        const imapPassword =
          provisionedPassword ??
          ((data.smtpCredentials as Record<string, unknown> | undefined)
            ?.password as string | undefined)

        if (imapPassword) {
          await inboxRepository.update(data.organizationId, inbox.id, {
            imapCredentials: {
              host: imapHost,
              port: 993,
              username: data.email,
              password: imapPassword,
            },
          })
          logger.info(
            {
              inboxId: inbox.id,
              email: data.email,
              source: provisionedPassword ? 'provisioned' : 'smtp-fallback',
            },
            'Per-mailbox IMAP credentials stored',
          )
        }
      }
    })
    .catch((err) => {
      logger.warn(
        { error: err, email: data.email },
        'Background mailbox provisioning failed',
      )
    })

  return inbox
}

export const updateInbox = async (
  organizationId: string,
  inboxId: string,
  data: Omit<UpdateInboxRequest, 'organizationId' | 'inboxId'>,
) => {
  const updateData: Record<string, unknown> = {}

  if (data.displayName) updateData.displayName = data.displayName
  if (data.status) updateData.status = data.status
  if (data.smtpCredentials) updateData.smtpCredentials = data.smtpCredentials
  if (data.imapCredentials) updateData.imapCredentials = data.imapCredentials
  if (data.sendingLimits) updateData.sendingLimits = data.sendingLimits
  if (data.warmupConfig) updateData.warmupConfig = data.warmupConfig

  return await inboxRepository.update(organizationId, inboxId, updateData)
}

export const deleteInbox = async (organizationId: string, inboxId: string) => {
  const inbox = await inboxRepository.findById(organizationId, inboxId)
  const deleted = await inboxRepository.remove(organizationId, inboxId)

  if (deleted && inbox) {
    await createLog({
      organizationId,
      level: 'info',
      category: 'server',
      message: `Inbox "${inbox.email}" deleted`,
      metadata: { inboxId },
    })

    // Deprovision Dovecot mailbox (archives mail, does not hard-delete)
    deprovisionMailbox(inbox.serverId, inbox.email).catch((err) => {
      logger.warn(
        { error: err, email: inbox.email },
        'Background mailbox deprovisioning failed',
      )
    })
  }

  return deleted
}

// Warmup management operations
export const configureWarmup = async (
  organizationId: string,
  inboxId: string,
  data: {
    enabled?: boolean
    provider?: 'seed_pool' | 'smartlead'
    dailyTarget?: number
    totalWarmupPerDay?: number
    dailyRampUp?: number
    replyRatePercent?: number
    smartleadAccountId?: number
  },
) => {
  const inbox = await inboxRepository.findById(organizationId, inboxId)
  if (!inbox) {
    return null
  }

  const currentConfig = (inbox.warmupConfig as Record<string, unknown>) || {}
  const newConfig = {
    ...currentConfig,
    ...data,
    // If enabling and no startDate, set it
    ...(data.enabled && !currentConfig.startDate
      ? { startDate: new Date().toISOString(), currentDay: 0 }
      : {}),
  }

  await inboxRepository.update(organizationId, inboxId, {
    warmupConfig: newConfig,
  })

  await createLog({
    organizationId,
    level: 'info',
    category: 'inbox',
    message: `Warmup configuration updated for "${inbox.email}"`,
    metadata: { inboxId, warmupConfig: newConfig },
  })

  return newConfig
}

export const toggleWarmup = async (
  organizationId: string,
  inboxId: string,
  enabled: boolean,
) => {
  const inbox = await inboxRepository.findById(organizationId, inboxId)
  if (!inbox) {
    return null
  }

  const currentConfig = (inbox.warmupConfig as Record<string, unknown>) || {
    provider: 'seed_pool',
    dailyTarget: 50,
    totalWarmupPerDay: 40,
    dailyRampUp: 3,
    replyRatePercent: 30,
  }

  const provider = (currentConfig.provider as string) || 'seed_pool'
  let smartleadAccountId = currentConfig.smartleadAccountId as
    | number
    | undefined

  // Sync with Smartlead if that provider is configured
  if (provider === 'smartlead') {
    const apiKey = await settingsService.getDecryptedIntegrationKey(
      organizationId,
      'smartlead',
    )

    if (!apiKey) {
      throw new Error(
        'Smartlead integration is not configured. Add your API key in Settings → Integrations.',
      )
    }

    if (enabled) {
      // Find the server to build full SMTP credentials
      const server = await serverRepository.findById(
        organizationId,
        inbox.serverId,
      )
      if (!server) throw new Error('Server not found for inbox')

      const resolvedInbox = smtpSendService.mergeInboxWithServer(
        inbox as Parameters<typeof smtpSendService.mergeInboxWithServer>[0],
        server,
      )
      const creds = resolvedInbox.smtpCredentials as Record<string, unknown>
      const smtpConfig = (
        typeof server.smtpConfig === 'string'
          ? JSON.parse(server.smtpConfig)
          : server.smtpConfig
      ) as Record<string, unknown>

      const imapCreds = inbox.imapCredentials
        ? ((typeof inbox.imapCredentials === 'string'
            ? JSON.parse(inbox.imapCredentials)
            : inbox.imapCredentials) as Record<string, unknown>)
        : null

      // Register / update the account in Smartlead
      smartleadAccountId = await smartleadIntegration.upsertEmailAccount(
        apiKey,
        {
          email: inbox.email,
          displayName: inbox.displayName,
          smtp: {
            host: smtpConfig.host as string,
            port: (smtpConfig.port as number) || 587,
            secure: Boolean(smtpConfig.secure),
            username: (creds.username || creds.user) as string,
            password: (creds.password || creds.pass) as string,
          },
          ...(imapCreds
            ? {
                imap: {
                  host: imapCreds.host as string,
                  port: (imapCreds.port as number) || 993,
                  username: (imapCreds.username || imapCreds.user) as string,
                  password: (imapCreds.password || imapCreds.pass) as string,
                },
              }
            : {}),
          totalWarmupPerDay: (currentConfig.totalWarmupPerDay as number) ?? 40,
          dailyRampUp: (currentConfig.dailyRampUp as number) ?? 3,
          replyRatePercent: (currentConfig.replyRatePercent as number) ?? 30,
        },
      )
    } else if (smartleadAccountId) {
      // Pause warmup in Smartlead — all 4 fields are required by the API
      await smartleadIntegration.pauseWarmup(apiKey, smartleadAccountId, {
        totalWarmupPerDay: (currentConfig.totalWarmupPerDay as number) ?? 40,
        dailyRampUp: (currentConfig.dailyRampUp as number) ?? 3,
        replyRatePercent: (currentConfig.replyRatePercent as number) ?? 30,
      })
    }
  }

  const newConfig = {
    ...currentConfig,
    enabled,
    ...(smartleadAccountId ? { smartleadAccountId } : {}),
    ...(enabled && !currentConfig.startDate
      ? { startDate: new Date().toISOString(), currentDay: 0 }
      : {}),
  }

  await inboxRepository.update(organizationId, inboxId, {
    warmupConfig: newConfig,
  })

  await createLog({
    organizationId,
    level: 'info',
    category: 'inbox',
    message: `Warmup ${enabled ? 'enabled' : 'disabled'} for "${inbox.email}" (${provider})`,
    metadata: { inboxId, provider, smartleadAccountId },
  })

  return newConfig
}

export const getWarmupStats = async (
  organizationId: string,
  inboxId: string,
  days: number = 7,
) => {
  return await inboxRepository.getWarmupStats(organizationId, inboxId, days)
}

export const getDailyStats = async (
  organizationId: string,
  inboxId: string,
) => {
  return await inboxRepository.getDailyStats(organizationId, inboxId)
}

export const getInboxIssues = async (
  organizationId: string,
  inboxId: string,
) => {
  return await inboxRepository.getIssues(organizationId, inboxId)
}

export const testInboxConnection = async (
  organizationId: string,
  inboxId: string,
) => {
  const inbox = await inboxRepository.findById(organizationId, inboxId)
  if (!inbox) {
    return {
      smtp: { success: false, error: 'Inbox not found' },
      imap: { success: false, error: 'Inbox not found' },
    }
  }

  // TODO: Implement actual connection testing with nodemailer and imapflow
  // For now, return mock success
  return {
    smtp: { success: true, latencyMs: 150 },
    imap: { success: true, latencyMs: 200 },
  }
}

export const bulkInboxOperation = async (
  organizationId: string,
  action: 'enable_warmup' | 'disable_warmup' | 'delete' | 'pause' | 'resume',
  inboxIds: string[],
) => {
  let affected = 0

  for (const inboxId of inboxIds) {
    try {
      switch (action) {
        case 'enable_warmup':
          await toggleWarmup(organizationId, inboxId, true)
          affected++
          break
        case 'disable_warmup':
          await toggleWarmup(organizationId, inboxId, false)
          affected++
          break
        case 'delete':
          const deleted = await deleteInbox(organizationId, inboxId)
          if (deleted) affected++
          break
        case 'pause':
          await inboxRepository.update(organizationId, inboxId, {
            status: 'paused',
          })
          affected++
          break
        case 'resume':
          await inboxRepository.update(organizationId, inboxId, {
            status: 'active',
          })
          affected++
          break
      }
    } catch (error) {
      // Log error but continue with other inboxes
      console.error(`Failed to ${action} inbox ${inboxId}:`, error)
    }
  }

  return { success: true, affected }
}

// Mailboxes aggregated view operations
export const getMailboxesWithStats = async (organizationId: string) => {
  return await inboxRepository.getMailboxesWithStats(organizationId)
}

export const getMailboxesStats = async (organizationId: string) => {
  return await inboxRepository.getMailboxesOverviewStats(organizationId)
}

// Send a one-off email from a mailbox
export const sendInboxEmail = async (
  organizationId: string,
  inboxId: string,
  { to, subject, body }: { to: string; subject: string; body: string },
) => {
  const inbox = await inboxRepository.findById(organizationId, inboxId)
  if (!inbox) {
    throw new Error('Inbox not found')
  }

  // Get SMTP host/port/secure from the server, credentials from the inbox
  const server = await serverRepository.findById(organizationId, inbox.serverId)
  if (!server) {
    throw new Error('Server not found for this inbox')
  }

  const smtpConfig =
    typeof server.smtpConfig === 'string'
      ? JSON.parse(server.smtpConfig)
      : server.smtpConfig

  if (!smtpConfig?.host) {
    throw new Error('Server has no SMTP host configured')
  }

  return await smtpSendService.sendEmail(
    smtpSendService.mergeInboxWithServer(inbox, server),
    {
      from: `"${inbox.displayName}" <${inbox.email}>`,
      to,
      subject,
      html: body,
    },
  )
}

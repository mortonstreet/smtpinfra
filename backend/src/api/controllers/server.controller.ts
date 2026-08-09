import { AuthRequestHandler } from '@/types/handlers'
import * as serverService from '@/services/server.service'
import * as reputationService from '@/services/reputation.service'
import {
  GetServersRequest,
  GetServerRequest,
  CreateServerRequest,
  UpdateServerRequest,
  DeleteServerRequest,
  TestServerConnectionRequest,
  TestServerProvisioningRequest,
  GetServerMailHealthRequest,
  BootstrapExistingServerRequest,
  GetDomainsRequest,
  GetDomainRequest,
  CreateDomainRequest,
  UpdateDomainRequest,
  DeleteDomainRequest,
  VerifyDomainDnsRequest,
  BulkDomainOperationRequest,
  BulkImportDomainsRequest,
  GetInboxesRequest,
  GetInboxRequest,
  CreateInboxRequest,
  UpdateInboxRequest,
  DeleteInboxRequest,
  BulkImportInboxesRequest,
  GetBulkImportInboxesJobRequest,
  ConfigureWarmupRequest,
  ToggleWarmupRequest,
  GetInboxWarmupStatsRequest,
  GetDailyStatsRequest,
  GetInboxIssuesRequest,
  TestInboxConnectionRequest,
  BulkInboxOperationRequest,
  BulkRegisterSmartleadRequest,
  ExportSmartleadCsvRequest,
  GetMailboxesRequest,
  GetMailboxesStatsRequest,
  RefreshMailboxesSmartleadRequest,
  SendInboxEmailRequest,
} from '@shared/types/src/requests/servers'

const serverConflictMessages = new Set([
  'Server hostname already exists',
  'Server IP address already exists',
])

const getServerConflictMessage = (error: unknown): string | undefined => {
  if (error instanceof Error && serverConflictMessages.has(error.message)) {
    return error.message
  }

  if (!error || typeof error !== 'object') return undefined

  const dbError = error as { code?: unknown; constraint?: unknown }
  if (dbError.code !== '23505' || typeof dbError.constraint !== 'string') {
    return undefined
  }

  if (dbError.constraint.includes('hostname')) {
    return 'Server hostname already exists'
  }

  if (dbError.constraint.includes('ipAddress')) {
    return 'Server IP address already exists'
  }

  return undefined
}

// Server controllers
export const getServersController: AuthRequestHandler<
  GetServersRequest
> = async (req, res) => {
  const servers = await serverService.getServers(
    req.validated.organizationId,
    req.validated.clientId,
    {
      search: req.validated.search,
      limit: req.validated.limit,
    },
  )
  return res.json({ servers })
}

export const getServerController: AuthRequestHandler<GetServerRequest> = async (
  req,
  res,
) => {
  const server = await serverService.getServer(
    req.validated.organizationId,
    req.validated.serverId,
  )
  if (!server) {
    return res.status(404).json({ error: 'Server not found' })
  }
  return res.json({ server })
}

export const createServerController: AuthRequestHandler<
  CreateServerRequest
> = async (req, res) => {
  try {
    const server = await serverService.createServer(req.validated)
    return res.status(201).json({ server })
  } catch (error) {
    const conflictMessage = getServerConflictMessage(error)
    if (conflictMessage) {
      return res.status(409).json({ error: conflictMessage })
    }

    if (error instanceof Error && error.message === 'Client not found') {
      return res.status(404).json({ error: error.message })
    }
    throw error
  }
}

export const updateServerController: AuthRequestHandler<
  UpdateServerRequest
> = async (req, res) => {
  try {
    const { organizationId, serverId, ...data } = req.validated
    const server = await serverService.updateServer(
      organizationId,
      serverId,
      data,
    )
    if (!server) {
      return res.status(404).json({ error: 'Server not found' })
    }
    return res.json({ server })
  } catch (error) {
    const conflictMessage = getServerConflictMessage(error)
    if (conflictMessage) {
      return res.status(409).json({ error: conflictMessage })
    }

    if (error instanceof Error && error.message === 'Client not found') {
      return res.status(404).json({ error: error.message })
    }

    throw error
  }
}

export const deleteServerController: AuthRequestHandler<
  DeleteServerRequest
> = async (req, res) => {
  try {
    const deleted = await serverService.deleteServer(
      req.validated.organizationId,
      req.validated.serverId,
    )
    if (!deleted) {
      return res.status(404).json({ error: 'Server not found' })
    }
    return res.json({ success: true })
  } catch (error) {
    if (
      error instanceof Error &&
      error.message ===
        'Use Hetzner deprovisioning to remove managed Hetzner servers'
    ) {
      return res.status(409).json({ error: error.message })
    }
    throw error
  }
}

export const testServerConnectionController: AuthRequestHandler<
  TestServerConnectionRequest
> = async (req, res) => {
  const result = await serverService.testServerConnection(
    req.validated.organizationId,
    req.validated.serverId,
  )

  if (result.error === 'Server not found') {
    return res.status(404).json({ error: 'Server not found' })
  }

  // Get the updated server to return
  const server = await serverService.getServer(
    req.validated.organizationId,
    req.validated.serverId,
  )

  return res.json({
    server,
    connected: result.connected,
    error: result.error,
    responseTime: result.responseTime,
    smtpReachableExternally: result.smtpReachableExternally,
    smtpReachableLocally: result.smtpReachableLocally,
    provisioningCanContinue: result.provisioningCanContinue,
    warning: result.warning,
  })
}

export const testServerProvisioningController: AuthRequestHandler<
  TestServerProvisioningRequest
> = async (req, res) => {
  try {
    const result = await serverService.testServerProvisioning(
      req.validated.organizationId,
      req.validated.serverId,
    )
    return res.json(result)
  } catch (error) {
    if (error instanceof Error && error.message === 'Server not found') {
      return res.status(404).json({ error: 'Server not found' })
    }
    throw error
  }
}

export const getServerMailHealthController: AuthRequestHandler<
  GetServerMailHealthRequest
> = async (req, res) => {
  try {
    const result = await serverService.getServerMailHealth(
      req.validated.organizationId,
      req.validated.serverId,
    )
    return res.json(result)
  } catch (error) {
    if (error instanceof Error && error.message === 'Server not found') {
      return res.status(404).json({ error: 'Server not found' })
    }
    throw error
  }
}

export const bootstrapExistingServerController: AuthRequestHandler<
  BootstrapExistingServerRequest
> = async (req, res) => {
  try {
    const result = await serverService.bootstrapExistingServer(req.validated)
    return res.json(result)
  } catch (error) {
    if (error instanceof Error && error.message === 'Server not found') {
      return res.status(404).json({ error: 'Server not found' })
    }
    throw error
  }
}

// Domain controllers
export const getDomainsController: AuthRequestHandler<
  GetDomainsRequest
> = async (req, res) => {
  const domains = await serverService.getDomains(
    req.validated.organizationId,
    req.validated.serverId,
    req.validated.clientId,
    {
      search: req.validated.search,
      limit: req.validated.limit,
    },
  )
  return res.json({ domains })
}

export const getDomainController: AuthRequestHandler<GetDomainRequest> = async (
  req,
  res,
) => {
  const domain = await serverService.getDomain(
    req.validated.organizationId,
    req.validated.domainId,
  )
  if (!domain) {
    return res.status(404).json({ error: 'Domain not found' })
  }
  return res.json({ domain })
}

export const createDomainController: AuthRequestHandler<
  CreateDomainRequest
> = async (req, res) => {
  try {
    const domain = await serverService.createDomain(req.validated)
    return res.status(201).json({ domain })
  } catch (error) {
    if (error instanceof Error && error.message === 'Domain already exists') {
      return res.status(409).json({ error: error.message })
    }
    if (
      error instanceof Error &&
      (error.message === 'Server not found' ||
        error.message === 'Client not found')
    ) {
      return res.status(404).json({ error: error.message })
    }
    throw error
  }
}

export const updateDomainController: AuthRequestHandler<
  UpdateDomainRequest
> = async (req, res) => {
  try {
    const { organizationId, domainId, ...data } = req.validated
    const domain = await serverService.updateDomain(
      organizationId,
      domainId,
      data,
    )
    if (!domain) {
      return res.status(404).json({ error: 'Domain not found' })
    }
    return res.json({ domain })
  } catch (error) {
    if (error instanceof Error && error.message === 'Client not found') {
      return res.status(404).json({ error: error.message })
    }
    throw error
  }
}

export const deleteDomainController: AuthRequestHandler<
  DeleteDomainRequest
> = async (req, res) => {
  const deleted = await serverService.deleteDomain(
    req.validated.organizationId,
    req.validated.domainId,
  )
  if (!deleted) {
    return res.status(404).json({ error: 'Domain not found' })
  }
  return res.json({ success: true })
}

export const verifyDomainDnsController: AuthRequestHandler<
  VerifyDomainDnsRequest
> = async (req, res) => {
  try {
    const domain = await serverService.verifyDomainDns(
      req.validated.organizationId,
      req.validated.domainId,
    )
    await reputationService.recordDomainHealthFromDnsStatus(
      req.validated.organizationId,
      req.validated.domainId,
      domain?.dnsStatus,
    )
    return res.json({ domain })
  } catch (error) {
    if (error instanceof Error && error.message === 'Domain not found') {
      return res.status(404).json({ error: error.message })
    }
    throw error
  }
}

export const reprovisionDomainDnsController: AuthRequestHandler<
  VerifyDomainDnsRequest
> = async (req, res) => {
  try {
    const result = await serverService.reprovisionDomain(
      req.validated.organizationId,
      req.validated.domainId,
      {
        updateRegistrarNameservers: req.validated.updateRegistrarNameservers,
      },
    )
    return res.json(result)
  } catch (error) {
    if (error instanceof Error && error.message === 'Domain not found') {
      return res.status(404).json({ error: error.message })
    }
    throw error
  }
}

export const bulkDomainOperationController: AuthRequestHandler<
  BulkDomainOperationRequest
> = async (req, res) => {
  try {
    const result = await serverService.bulkDomainOperation(req.validated)
    return res.json(result)
  } catch (error) {
    if (error instanceof Error && error.message === 'Client not found') {
      return res.status(404).json({ error: error.message })
    }
    throw error
  }
}

export const bulkImportDomainsController: AuthRequestHandler<
  BulkImportDomainsRequest
> = async (req, res) => {
  const result = await serverService.bulkImportDomains(req.validated)
  return res.json(result)
}

// Inbox controllers
export const getInboxesController: AuthRequestHandler<
  GetInboxesRequest
> = async (req, res) => {
  const inboxes = await serverService.getInboxes(
    req.validated.organizationId,
    req.validated.serverId,
    req.validated.domainId,
    req.validated.clientId,
    {
      search: req.validated.search,
      limit: req.validated.limit,
    },
  )
  return res.json({ inboxes })
}

export const getInboxController: AuthRequestHandler<GetInboxRequest> = async (
  req,
  res,
) => {
  const inbox = await serverService.getInbox(
    req.validated.organizationId,
    req.validated.inboxId,
  )
  if (!inbox) {
    return res.status(404).json({ error: 'Inbox not found' })
  }
  return res.json({ inbox })
}

export const createInboxController: AuthRequestHandler<
  CreateInboxRequest
> = async (req, res) => {
  try {
    const inbox = await serverService.createInbox(req.validated)
    return res.status(201).json({ inbox })
  } catch (error) {
    if (error instanceof Error && error.message === 'Inbox already exists') {
      return res.status(409).json({ error: error.message })
    }
    if (
      error instanceof Error &&
      (error.message === 'Server not found' ||
        error.message === 'Domain not found' ||
        error.message === 'Client not found' ||
        error.message === 'Domain does not belong to the selected server')
    ) {
      return res.status(404).json({ error: error.message })
    }
    if (
      error instanceof Error &&
      (error.message.includes('Automatic mailbox provisioning failed') ||
        error.message.includes(
          'Mailbox provisioning did not return a password',
        ))
    ) {
      return res.status(422).json({ error: error.message })
    }
    throw error
  }
}

export const bulkImportInboxesController: AuthRequestHandler<
  BulkImportInboxesRequest
> = async (req, res) => {
  const result = await serverService.bulkImportInboxes(req.validated)
  return res.json(result)
}

export const startBulkImportInboxesJobController: AuthRequestHandler<
  BulkImportInboxesRequest
> = async (req, res) => {
  const job = await serverService.startBulkImportInboxesJob(req.validated)
  return res.status(202).json({ job })
}

export const getBulkImportInboxesJobController: AuthRequestHandler<
  GetBulkImportInboxesJobRequest
> = async (req, res) => {
  const job = serverService.getBulkImportInboxesJob(
    req.validated.organizationId,
    req.validated.jobId,
  )

  if (!job) {
    return res.status(404).json({ error: 'Inbox generation job not found' })
  }

  return res.json({ job })
}

export const updateInboxController: AuthRequestHandler<
  UpdateInboxRequest
> = async (req, res) => {
  const { organizationId, inboxId, ...data } = req.validated
  const inbox = await serverService.updateInbox(organizationId, inboxId, data)
  if (!inbox) {
    return res.status(404).json({ error: 'Inbox not found' })
  }
  return res.json({ inbox })
}

export const deleteInboxController: AuthRequestHandler<
  DeleteInboxRequest
> = async (req, res) => {
  const deleted = await serverService.deleteInbox(
    req.validated.organizationId,
    req.validated.inboxId,
  )
  if (!deleted) {
    return res.status(404).json({ error: 'Inbox not found' })
  }
  return res.json({ success: true })
}

// Warmup management controllers
export const configureWarmupController: AuthRequestHandler<
  ConfigureWarmupRequest
> = async (req, res) => {
  const { organizationId, inboxId, ...data } = req.validated
  const warmupConfig = await serverService.configureWarmup(
    organizationId,
    inboxId,
    data,
  )
  if (!warmupConfig) {
    return res.status(404).json({ error: 'Inbox not found' })
  }
  return res.json({ warmupConfig })
}

export const toggleWarmupController: AuthRequestHandler<
  ToggleWarmupRequest
> = async (req, res) => {
  const { organizationId, inboxId, enabled } = req.validated
  const warmupConfig = await serverService.toggleWarmup(
    organizationId,
    inboxId,
    enabled,
  )
  if (!warmupConfig) {
    return res.status(404).json({ error: 'Inbox not found' })
  }
  return res.json({ warmupConfig })
}

export const getWarmupStatsController: AuthRequestHandler<
  GetInboxWarmupStatsRequest
> = async (req, res) => {
  const stats = await serverService.getWarmupStats(
    req.validated.organizationId,
    req.validated.inboxId,
    req.validated.days,
  )
  return res.json({ stats })
}

export const getDailyStatsController: AuthRequestHandler<
  GetDailyStatsRequest
> = async (req, res) => {
  const stats = await serverService.getDailyStats(
    req.validated.organizationId,
    req.validated.inboxId,
  )
  return res.json(stats)
}

export const getInboxIssuesController: AuthRequestHandler<
  GetInboxIssuesRequest
> = async (req, res) => {
  const issues = await serverService.getInboxIssues(
    req.validated.organizationId,
    req.validated.inboxId,
  )
  return res.json({ issues })
}

export const testInboxConnectionController: AuthRequestHandler<
  TestInboxConnectionRequest
> = async (req, res) => {
  const result = await serverService.testInboxConnection(
    req.validated.organizationId,
    req.validated.inboxId,
  )
  return res.json(result)
}

export const bulkInboxOperationController: AuthRequestHandler<
  BulkInboxOperationRequest
> = async (req, res) => {
  const { organizationId, action, inboxIds } = req.validated
  const result = await serverService.bulkInboxOperation(
    organizationId,
    action,
    inboxIds,
  )
  return res.json(result)
}

export const bulkRegisterSmartleadController: AuthRequestHandler<
  BulkRegisterSmartleadRequest
> = async (req, res) => {
  const result = await serverService.queueBulkRegisterSmartlead(req.validated)
  return res.status(202).json(result)
}

export const exportSmartleadCsvController: AuthRequestHandler<
  ExportSmartleadCsvRequest
> = async (req, res) => {
  try {
    const result = await serverService.exportSmartleadCsv(req.validated)
    res.setHeader('Content-Type', result.contentType)
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${result.filename}"`,
    )
    return res.send(result.data)
  } catch (error) {
    if (error instanceof Error) {
      return res.status(400).json({ error: error.message })
    }
    throw error
  }
}

// Mailboxes aggregated view controllers
export const getMailboxesController: AuthRequestHandler<
  GetMailboxesRequest
> = async (req, res) => {
  const mailboxes = await serverService.getMailboxesWithStats(
    req.validated.organizationId,
    req.validated.clientId,
  )
  return res.json({ mailboxes })
}

export const getMailboxesStatsController: AuthRequestHandler<
  GetMailboxesStatsRequest
> = async (req, res) => {
  const stats = await serverService.getMailboxesStats(
    req.validated.organizationId,
    req.validated.clientId,
  )
  return res.json(stats)
}

export const refreshMailboxesSmartleadController: AuthRequestHandler<
  RefreshMailboxesSmartleadRequest
> = async (req, res) => {
  const result = await serverService.refreshMailboxesSmartleadData(
    req.validated.organizationId,
    req.validated.clientId,
  )
  return res.status(202).json(result)
}

export const sendInboxEmailController: AuthRequestHandler<
  SendInboxEmailRequest
> = async (req, res) => {
  const { organizationId, inboxId, to, subject, body } = req.validated
  try {
    const result = await serverService.sendInboxEmail(organizationId, inboxId, {
      to,
      subject,
      body,
    })
    if (!result.success) {
      return res
        .status(500)
        .json({ error: result.error || 'Failed to send email' })
    }
    return res.json({
      success: true,
      messageId: result.messageId,
      threadId: 'threadId' in result ? result.threadId : undefined,
      emailId: 'emailId' in result ? result.emailId : undefined,
      uniboxError: 'uniboxError' in result ? result.uniboxError : undefined,
    })
  } catch (error) {
    if (error instanceof Error && error.message === 'Inbox not found') {
      return res.status(404).json({ error: 'Inbox not found' })
    }
    throw error
  }
}

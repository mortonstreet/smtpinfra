import { AuthRequestHandler } from '@/types/handlers'
import * as infrastructureService from '@/services/infrastructure.service'
import type {
  CreateDeliverabilitySignalRequest,
  DeprovisionHetznerMailServerRequest,
  DeprovisionMailServerRequest,
  EnsureClientDnsNamespaceRequest,
  GetProvisioningJobRequest,
  GetDomainRegistrationSummaryRequest,
  ListDnsTargetsRequest,
  ListDomainRegistrationsRequest,
  ListInfrastructureProvidersRequest,
  ListPorkbunDomainsRequest,
  ListProvisioningJobsRequest,
  ProvisionHetznerMailServerRequest,
  ProvisionMailServerRequest,
  UpsertDnsTargetRequest,
  SyncDomainRegistrationsRequest,
  UpsertInfrastructureProviderRequest,
  VerifyInfrastructureProviderRequest,
} from '@shared/types/src/requests/infrastructure'
import * as domainRegistrationService from '@/services/domain-registration.service'
import * as domainRegistrationDeps from '@/services/domain-registration.deps'

export const listInfrastructureProvidersController: AuthRequestHandler<
  ListInfrastructureProvidersRequest
> = async (req, res) => {
  const providers = await infrastructureService.listProviders(
    req.validated.organizationId,
  )
  return res.json({ providers })
}

export const upsertInfrastructureProviderController: AuthRequestHandler<
  UpsertInfrastructureProviderRequest
> = async (req, res) => {
  try {
    const provider = await infrastructureService.upsertProvider(req.validated)
    return res.status(201).json({ provider })
  } catch (error) {
    if (error instanceof Error && error.message.includes('API key')) {
      return res.status(422).json({ error: error.message })
    }
    throw error
  }
}

export const verifyInfrastructureProviderController: AuthRequestHandler<
  VerifyInfrastructureProviderRequest
> = async (req, res) => {
  try {
    const result = await infrastructureService.verifyProvider(
      req.validated.organizationId,
      req.validated.providerId,
    )
    return res.json(result)
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'Infrastructure provider not found'
    ) {
      return res.status(404).json({ error: error.message })
    }
    throw error
  }
}

export const listPorkbunDomainsController: AuthRequestHandler<
  ListPorkbunDomainsRequest
> = async (req, res) => {
  try {
    const domains = await infrastructureService.listPorkbunDomains(
      req.validated.organizationId,
      {
        search: req.validated.search,
        limit: req.validated.limit,
      },
    )
    return res.json({ domains })
  } catch (error) {
    if (
      error instanceof Error &&
      /porkbun|api|credential|not configured/i.test(error.message)
    ) {
      return res.status(400).json({ error: error.message })
    }
    throw error
  }
}

export const listDnsTargetsController: AuthRequestHandler<
  ListDnsTargetsRequest
> = async (req, res) => {
  const targets = await infrastructureService.listDnsTargets(
    req.validated.organizationId,
  )
  return res.json({ targets })
}

export const upsertDnsTargetController: AuthRequestHandler<
  UpsertDnsTargetRequest
> = async (req, res) => {
  const target = await infrastructureService.upsertDnsTarget(req.validated)
  return res.status(201).json({ target })
}

export const ensureClientDnsNamespaceController: AuthRequestHandler<
  EnsureClientDnsNamespaceRequest
> = async (req, res) => {
  try {
    const namespace = await infrastructureService.ensureClientDnsNamespace(
      req.validated.organizationId,
      req.validated.clientId,
    )
    return res.json({ namespace })
  } catch (error) {
    if (error instanceof Error && error.message === 'Client not found') {
      return res.status(404).json({ error: error.message })
    }
    throw error
  }
}

export const provisionHetznerMailServerController: AuthRequestHandler<
  ProvisionHetznerMailServerRequest
> = async (req, res) => {
  try {
    const result = await infrastructureService.provisionHetznerMailServer(
      req.validated,
    )
    if ('error' in result) {
      return res.status(422).json(result)
    }
    if ('queued' in result && result.queued) {
      return res.status(202).json(result)
    }
    return res.status(201).json(result)
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'Active Hetzner provider not found' ||
        error.message === 'Active cloudflare provider not found' ||
        error.message === 'Active porkbun provider not found' ||
        error.message === 'Selected provider is not Hetzner' ||
        error.message === 'Client not found')
    ) {
      return res.status(404).json({ error: error.message })
    }
    throw error
  }
}

export const provisionMailServerController: AuthRequestHandler<
  ProvisionMailServerRequest
> = async (req, res) => {
  try {
    const result = await infrastructureService.provisionMailServer(
      req.validated,
    )
    if ('error' in result) {
      return res.status(422).json(result)
    }
    return res.status(201).json(result)
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('provider not found') ||
        error.message.includes('Provider not found') ||
        error.message === 'Client not found')
    ) {
      return res.status(404).json({ error: error.message })
    }
    if (error instanceof Error) {
      return res.status(422).json({ error: error.message })
    }
    throw error
  }
}

export const deprovisionHetznerMailServerController: AuthRequestHandler<
  DeprovisionHetznerMailServerRequest
> = async (req, res) => {
  try {
    const result = await infrastructureService.deprovisionHetznerMailServer(
      req.validated,
    )
    if ('error' in result) {
      return res.status(422).json(result)
    }
    return res.json(result)
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'Server not found' ||
        error.message === 'Active Hetzner provider not found')
    ) {
      return res.status(404).json({ error: error.message })
    }
    if (error instanceof Error) {
      return res.status(422).json({ error: error.message })
    }
    throw error
  }
}

export const deprovisionMailServerController: AuthRequestHandler<
  DeprovisionMailServerRequest
> = async (req, res) => {
  try {
    const result = await infrastructureService.deprovisionMailServer(
      req.validated,
    )
    if ('error' in result) {
      return res.status(422).json(result)
    }
    return res.json(result)
  } catch (error) {
    if (error instanceof Error && error.message === 'Server not found') {
      return res.status(404).json({ error: error.message })
    }
    if (error instanceof Error) {
      return res.status(422).json({ error: error.message })
    }
    throw error
  }
}

export const getProvisioningJobController: AuthRequestHandler<
  GetProvisioningJobRequest
> = async (req, res) => {
  const job = await infrastructureService.getProvisioningJob(
    req.validated.organizationId,
    req.validated.jobId,
  )
  if (!job) {
    return res.status(404).json({ error: 'Provisioning job not found' })
  }
  return res.json({ job })
}

export const listProvisioningJobsController: AuthRequestHandler<
  ListProvisioningJobsRequest
> = async (req, res) => {
  const jobs = await infrastructureService.listProvisioningJobs(
    req.validated.organizationId,
    {
      clientId: req.validated.clientId,
      serverId: req.validated.serverId,
      status: req.validated.status,
      limit: req.validated.limit,
    },
  )
  return res.json({ jobs })
}

export const createDeliverabilitySignalController: AuthRequestHandler<
  CreateDeliverabilitySignalRequest
> = async (req, res) => {
  const signal = await infrastructureService.createDeliverabilitySignal(
    req.validated,
  )
  return res.status(201).json({ signal })
}

// ============================================
// Domain registrations (registrar expiry / renewal state)
// ============================================

/**
 * Registrar errors are the caller's problem to fix (missing credentials, a
 * rejected key), so they come back as 400 with the message rather than a 500
 * that says nothing.
 */
const registrarErrorStatus = (error: unknown) =>
  error instanceof Error &&
  /porkbun|registrar|credential|api key|not configured/i.test(error.message)
    ? 400
    : null

export const listDomainRegistrationsController: AuthRequestHandler<
  ListDomainRegistrationsRequest
> = async (req, res) => {
  const { organizationId, riskLevels, registrar, inScope } = req.validated
  const deps = domainRegistrationDeps.createReadOnlyDeps(organizationId)

  const registrations = await domainRegistrationService.listRegistrations(
    deps,
    organizationId,
    // Defaults to the operational estate; `inScope=false` shows the parked names.
    { riskLevels, registrar, inScope: inScope ?? true },
  )

  return res.json({ registrations })
}

export const getDomainRegistrationSummaryController: AuthRequestHandler<
  GetDomainRegistrationSummaryRequest
> = async (req, res) => {
  const { organizationId } = req.validated
  const deps = domainRegistrationDeps.createReadOnlyDeps(organizationId)

  const summary = await domainRegistrationService.getRegistrationSummary(
    deps,
    organizationId,
  )

  return res.json({ summary })
}

export const syncDomainRegistrationsController: AuthRequestHandler<
  SyncDomainRegistrationsRequest
> = async (req, res) => {
  const { organizationId, nameservers, raiseAlerts } = req.validated

  try {
    const deps =
      await domainRegistrationDeps.createDomainRegistrationDeps(organizationId)

    const result = await domainRegistrationService.syncRegistrations(
      deps,
      organizationId,
      { raiseAlerts: raiseAlerts !== false },
    )

    const nameserverResult = nameservers
      ? await domainRegistrationService.syncNameservers(deps, organizationId, {
          onlyPlatformDomains: true,
        })
      : null

    return res.json({ result, nameservers: nameserverResult })
  } catch (error) {
    const status = registrarErrorStatus(error)
    if (status) {
      return res.status(status).json({ error: (error as Error).message })
    }
    throw error
  }
}

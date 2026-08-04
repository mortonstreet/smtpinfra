import { AuthRequestHandler } from '@/types/handlers'
import * as infrastructureService from '@/services/infrastructure.service'
import type {
  CreateDeliverabilitySignalRequest,
  DeprovisionHetznerMailServerRequest,
  DeprovisionContaboMailServerRequest,
  EnsureClientDnsNamespaceRequest,
  GetProvisioningJobRequest,
  ListDnsTargetsRequest,
  ListInfrastructureProvidersRequest,
  ListProvisioningJobsRequest,
  ProvisionHetznerMailServerRequest,
  ProvisionContaboMailServerRequest,
  ReinstallContaboMailServerRequest,
  UpsertDnsTargetRequest,
  UpsertInfrastructureProviderRequest,
  VerifyInfrastructureProviderRequest,
} from '@shared/types/src/requests/infrastructure'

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

export const provisionContaboMailServerController: AuthRequestHandler<
  ProvisionContaboMailServerRequest
> = async (req, res) => {
  try {
    const result = await infrastructureService.provisionContaboMailServer(
      req.validated,
    )
    // 202: the instance has not been purchased yet — the worker does that.
    return res.status(202).json(result)
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'Active Contabo provider not found' ||
        error.message === 'Active porkbun provider not found' ||
        error.message === 'Selected provider is not Contabo' ||
        error.message === 'Client not found')
    ) {
      return res.status(404).json({ error: error.message })
    }
    // Preflight failures are the user's to fix, and matter more here than on
    // Hetzner because passing them is what makes the purchase safe.
    if (error instanceof Error) {
      return res.status(422).json({ error: error.message })
    }
    throw error
  }
}

export const reinstallContaboMailServerController: AuthRequestHandler<
  ReinstallContaboMailServerRequest
> = async (req, res) => {
  try {
    const result = await infrastructureService.reinstallContaboMailServer(
      req.validated,
    )
    // 202: the worker performs the reinstall. No charge — the instance is
    // already paid for.
    return res.status(202).json(result)
  } catch (error) {
    if (error instanceof Error) {
      const notFound = error.message === 'Provisioning job not found'
      return res.status(notFound ? 404 : 422).json({ error: error.message })
    }
    throw error
  }
}

export const deprovisionContaboMailServerController: AuthRequestHandler<
  DeprovisionContaboMailServerRequest
> = async (req, res) => {
  try {
    const result = await infrastructureService.deprovisionContaboMailServer(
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
        error.message === 'Active Contabo provider not found')
    ) {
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

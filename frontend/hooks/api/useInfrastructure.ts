'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  ContaboContractPeriod,
  ContaboMailServerProduct,
  ContaboRegion,
  HetznerLocationId,
  HetznerMailServerType,
} from '@shared/types'
import { useActiveOrganization } from '@/lib/auth-client'
import { ENDPOINTS, QUERY_KEYS } from '@/lib/config'
import { get, post } from '@/lib/api'
import type { Server } from './useServers'

export type InfrastructureProvider = {
  id: string
  organizationId: string
  provider: 'hetzner' | 'contabo' | 'cloudflare' | 'porkbun'
  name: string
  isActive: boolean
  lastVerifiedAt?: string | null
  config?: Record<string, unknown>
  hasApiKey?: boolean
  source?: 'settings' | 'environment'
  createdAt: string
  updatedAt: string
}

export type ProvisioningJob = {
  id: string
  organizationId: string
  clientId?: string | null
  serverId?: string | null
  infrastructureProviderId?: string | null
  type: string
  status: string
  currentStep?: string | null
  input?: Record<string, unknown>
  result?: Record<string, unknown>
  errorMessage?: string | null
  startedAt?: string | null
  completedAt?: string | null
  createdAt: string
  updatedAt: string
}

export type ProvisionHetznerMailServerData = {
  clientId: string
  providerId?: string
  name?: string
  hostname?: string
  nameserverLabel?: string
  location?: HetznerLocationId
  serverType?: HetznerMailServerType
  budgetTier?: 'usd_5' | 'usd_6'
  image?: string
  sshKeyIds?: Array<string | number>
  createFirewall?: boolean
  firewallId?: number
  provisionNameservers?: boolean
  startAfterCreate?: boolean
}

export type DeprovisionHetznerMailServerData = {
  serverId: string
}

export type ProvisionContaboMailServerData = {
  clientId: string
  providerId?: string
  name?: string
  hostname?: string
  nameserverLabel?: string
  region?: ContaboRegion
  productId?: ContaboMailServerProduct
  imageId?: string
  sshKeyIds?: Array<string | number>
  period: ContaboContractPeriod
  /** Must be true — the backend rejects the request otherwise. */
  acknowledgePurchase: true
  provisionNameservers?: boolean
}

export type ReinstallContaboMailServerData = {
  /** The failed provisioning job to retry. */
  jobId: string
  /** Must be true — reinstalling erases everything on the instance. */
  acknowledgeDataLoss: true
}

export type DeprovisionContaboMailServerData = {
  serverId: string
  /** Must be true — cancellation takes effect at the end of the paid term. */
  acknowledgeNoRefund: true
}

type UpsertInfrastructureProviderData = {
  provider: 'hetzner' | 'contabo' | 'cloudflare' | 'porkbun'
  name?: string
  apiKey?: string
  secretApiKey?: string
  // Contabo uses an OAuth2 password grant, so it needs four values.
  clientId?: string
  clientSecret?: string
  apiUser?: string
  apiPassword?: string
  config?: Record<string, unknown>
  isActive?: boolean
}

type VerifyInfrastructureProviderResponse = {
  provider: InfrastructureProvider
  valid: boolean
  message?: string
  error?: string
}

type ProvisionHetznerMailServerResponse =
  | {
      job: ProvisioningJob
      server: Server
      namespace?: {
        id: string
        baseDomain: string
        nameservers: Array<{ host: string; ip?: string; ipv6?: string }>
        status: string
      }
    }
  | {
      job: ProvisioningJob
      error: string
    }

type DeprovisionHetznerMailServerResponse =
  | {
      job: ProvisioningJob
      server: {
        id: string
        name: string
        hostname: string
        ipAddress: string
      }
    }
  | {
      job: ProvisioningJob
      error: string
    }

/**
 * The Contabo launch returns 202 with a queued job — the instance is purchased
 * by the worker, not during this request, so there is no server in the response.
 */
type ProvisionContaboMailServerResponse = {
  job: ProvisioningJob
  queued: boolean
}

type DeprovisionContaboMailServerResponse =
  | {
      job: ProvisioningJob
      server: {
        id: string
        name: string
        hostname: string
        ipAddress: string
      }
      warnings?: string[]
    }
  | {
      job: ProvisioningJob
      error: string
    }

type ReinstallContaboMailServerResponse = {
  job: ProvisioningJob
  queued: boolean
  instanceId: number
}

const compactFilters = (filters?: {
  clientId?: string
  serverId?: string
  status?: string
  limit?: number
}) => {
  if (!filters) return undefined
  const next = {
    ...(filters.clientId ? { clientId: filters.clientId } : {}),
    ...(filters.serverId ? { serverId: filters.serverId } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.limit ? { limit: filters.limit } : {}),
  }
  return Object.keys(next).length > 0 ? next : undefined
}

export function useInfrastructureProviders() {
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id

  return useQuery({
    queryKey: QUERY_KEYS.infrastructureProviders(orgId),
    queryFn: async () => {
      const result = await get<{ providers: InfrastructureProvider[] }>(
        ENDPOINTS.INFRASTRUCTURE.PROVIDERS.LIST(orgId!),
      )
      return result.providers
    },
    enabled: !!orgId,
  })
}

export function useUpsertInfrastructureProvider() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id

  return useMutation({
    mutationFn: async (data: UpsertInfrastructureProviderData) => {
      if (!orgId) throw new Error('No active organization')
      const result = await post<{ provider: InfrastructureProvider }>(
        ENDPOINTS.INFRASTRUCTURE.PROVIDERS.UPSERT(orgId),
        {
          name: 'default',
          ...data,
        },
      )
      return result.provider
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.infrastructureProviders(orgId),
      })
    },
  })
}

export function useVerifyInfrastructureProvider() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id

  return useMutation({
    mutationFn: async (providerId: string) => {
      if (!orgId) throw new Error('No active organization')
      return await post<VerifyInfrastructureProviderResponse>(
        ENDPOINTS.INFRASTRUCTURE.PROVIDERS.VERIFY(orgId, providerId),
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.infrastructureProviders(orgId),
      })
    },
  })
}

export function useProvisionHetznerMailServer() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id

  return useMutation({
    mutationFn: async (data: ProvisionHetznerMailServerData) => {
      if (!orgId) throw new Error('No active organization')
      return await post<ProvisionHetznerMailServerResponse>(
        ENDPOINTS.INFRASTRUCTURE.PROVISION_HETZNER_MAIL_SERVER(orgId),
        data,
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.servers(orgId) })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.provisioningJobs(orgId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.dashboardInfrastructure(orgId),
      })
    },
  })
}

export function useDeprovisionHetznerMailServer() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id

  return useMutation({
    mutationFn: async (data: DeprovisionHetznerMailServerData) => {
      if (!orgId) throw new Error('No active organization')
      return await post<DeprovisionHetznerMailServerResponse>(
        ENDPOINTS.INFRASTRUCTURE.DEPROVISION_HETZNER_MAIL_SERVER(orgId),
        data,
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.servers(orgId) })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.provisioningJobs(orgId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.dashboardInfrastructure(orgId),
      })
    },
  })
}

export function useProvisionContaboMailServer() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id

  return useMutation({
    mutationFn: async (data: ProvisionContaboMailServerData) => {
      if (!orgId) throw new Error('No active organization')
      return await post<ProvisionContaboMailServerResponse>(
        ENDPOINTS.INFRASTRUCTURE.PROVISION_CONTABO_MAIL_SERVER(orgId),
        data,
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.servers(orgId) })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.provisioningJobs(orgId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.dashboardInfrastructure(orgId),
      })
    },
  })
}

/**
 * Retries a provision that failed after purchase by reinstalling the existing
 * instance. Free — no second instance is bought.
 */
export function useReinstallContaboMailServer() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id

  return useMutation({
    mutationFn: async (data: ReinstallContaboMailServerData) => {
      if (!orgId) throw new Error('No active organization')
      return await post<ReinstallContaboMailServerResponse>(
        ENDPOINTS.INFRASTRUCTURE.REINSTALL_CONTABO_MAIL_SERVER(orgId),
        data,
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.servers(orgId) })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.provisioningJobs(orgId),
      })
    },
  })
}

export function useDeprovisionContaboMailServer() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id

  return useMutation({
    mutationFn: async (data: DeprovisionContaboMailServerData) => {
      if (!orgId) throw new Error('No active organization')
      return await post<DeprovisionContaboMailServerResponse>(
        ENDPOINTS.INFRASTRUCTURE.DEPROVISION_CONTABO_MAIL_SERVER(orgId),
        data,
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.servers(orgId) })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.provisioningJobs(orgId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.dashboardInfrastructure(orgId),
      })
    },
  })
}

export function useProvisioningJobs(
  filters?: {
    clientId?: string
    serverId?: string
    status?: string
    limit?: number
  },
  options?: {
    /**
     * Poll even when not filtering by status. Asynchronous providers (Contabo)
     * need to observe the terminal state too, which a `status: 'running'`
     * filter stops returning the moment the job completes.
     */
    pollMs?: number | false
  },
) {
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id
  const queryFilters = compactFilters(filters)

  return useQuery({
    queryKey: QUERY_KEYS.provisioningJobs(orgId, queryFilters),
    queryFn: async () => {
      const result = await get<{ jobs: ProvisioningJob[] }>(
        ENDPOINTS.INFRASTRUCTURE.PROVISIONING_JOBS(orgId!, queryFilters),
      )
      return result.jobs
    },
    enabled: !!orgId,
    refetchInterval:
      options?.pollMs !== undefined
        ? options.pollMs
        : filters?.status === 'running' || filters?.status === 'pending'
          ? 1500
          : false,
  })
}

export function useProvisioningJob(jobId?: string) {
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id

  return useQuery({
    queryKey: QUERY_KEYS.provisioningJob(orgId, jobId),
    queryFn: async () => {
      const result = await get<{ job: ProvisioningJob }>(
        ENDPOINTS.INFRASTRUCTURE.PROVISIONING_JOB(orgId!, jobId!),
      )
      return result.job
    },
    enabled: !!orgId && !!jobId,
    refetchInterval: (query) => {
      const status = query.state.data?.status
      return status === 'running' || status === 'pending' ? 3000 : false
    },
  })
}

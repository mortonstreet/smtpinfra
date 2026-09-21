'use client'

import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import type {
  HetznerLocationId,
  HetznerMailServerType,
  InfrastructureProviderId,
  ServerLaunchProviderId,
} from '@shared/types'
import { useActiveOrganization } from '@/lib/auth-client'
import { ENDPOINTS, QUERY_KEYS } from '@/lib/config'
import { get, post } from '@/lib/api'
import type { Server } from './useServers'

export type InfrastructureProvider = {
  id: string
  organizationId: string
  provider: InfrastructureProviderId
  name: string
  isActive: boolean
  lastVerifiedAt?: string | null
  config?: Record<string, unknown>
  hasApiKey?: boolean
  source?: 'settings' | 'environment'
  createdAt: string
  updatedAt: string
}

export type PorkbunSyncedDomain = {
  domain: string
  status?: string | null
  tld?: string | null
  createDate?: string | null
  expireDate?: string | null
  securityLock?: boolean | null
  whoisPrivacy?: boolean | null
  autoRenew?: boolean | null
  apiAccess?: boolean | null
  notLocal?: boolean | null
  labels?: unknown[]
  imported: boolean
  importedDomainId?: string | null
  serverId?: string | null
  serverName?: string | null
  serverHostname?: string | null
  clientId?: string | null
  clientName?: string | null
  inboxCount: number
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

export type ProvisionMailServerData = {
  provider: ServerLaunchProviderId
  clientId: string
  providerId?: string
  name?: string
  hostname?: string
  nameserverLabel?: string
  buildId?: string
  productId?: string
  region?: string
  location?: string
  image?: string
  imageId?: string
  sshKeyIds?: Array<string | number>
  period?: 1 | 3 | 6 | 12
  acknowledgePurchase?: boolean
  createFirewall?: boolean
  firewallId?: string | number
  provisionNameservers?: boolean
  startAfterCreate?: boolean
}

export type DeprovisionMailServerData = {
  serverId: string
  acknowledgeNoRefund?: boolean
}

type UpsertInfrastructureProviderData = {
  provider: InfrastructureProviderId
  name?: string
  apiKey?: string
  secretApiKey?: string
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

type ProvisionMailServerResponse =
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
      queued: true
    }
  | {
      job?: ProvisioningJob
      error: string
    }

type DeprovisionMailServerResponse =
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
      job?: ProvisioningJob
      error: string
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

const invalidateQueriesByPrefix = (
  queryClient: QueryClient,
  prefix: readonly unknown[],
) => {
  queryClient.invalidateQueries({
    predicate: (query) =>
      prefix.every((value, index) => query.queryKey[index] === value),
  })
}

const invalidateServerLists = (queryClient: QueryClient, orgId?: string) => {
  if (!orgId) return
  invalidateQueriesByPrefix(queryClient, ['servers', orgId])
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

export function usePorkbunDomains(
  filters?: { search?: string; limit?: number },
  enabled = true,
) {
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id
  const queryFilters = filters
    ? {
        ...(filters.search ? { search: filters.search } : {}),
        ...(filters.limit ? { limit: filters.limit } : {}),
      }
    : undefined
  const effectiveFilters =
    queryFilters && Object.keys(queryFilters).length > 0
      ? queryFilters
      : undefined

  return useQuery({
    queryKey: QUERY_KEYS.porkbunDomains(orgId, effectiveFilters),
    queryFn: async () => {
      const result = await get<{ domains: PorkbunSyncedDomain[] }>(
        ENDPOINTS.INFRASTRUCTURE.PORKBUN_DOMAINS(orgId!, effectiveFilters),
      )
      return result.domains
    },
    enabled: !!orgId && enabled,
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
      invalidateServerLists(queryClient, orgId)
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
      invalidateServerLists(queryClient, orgId)
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.provisioningJobs(orgId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.dashboardInfrastructure(orgId),
      })
    },
  })
}

export function useProvisionMailServer() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id

  return useMutation({
    mutationFn: async (data: ProvisionMailServerData) => {
      if (!orgId) throw new Error('No active organization')
      return await post<ProvisionMailServerResponse>(
        ENDPOINTS.INFRASTRUCTURE.PROVISION_MAIL_SERVER(orgId),
        data,
      )
    },
    onSuccess: () => {
      invalidateServerLists(queryClient, orgId)
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.provisioningJobs(orgId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.dashboardInfrastructure(orgId),
      })
    },
  })
}

export function useDeprovisionMailServer() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id

  return useMutation({
    mutationFn: async (data: DeprovisionMailServerData) => {
      if (!orgId) throw new Error('No active organization')
      return await post<DeprovisionMailServerResponse>(
        ENDPOINTS.INFRASTRUCTURE.DEPROVISION_MAIL_SERVER(orgId),
        data,
      )
    },
    onSuccess: () => {
      invalidateServerLists(queryClient, orgId)
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.provisioningJobs(orgId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.dashboardInfrastructure(orgId),
      })
    },
  })
}

export function useProvisioningJobs(filters?: {
  clientId?: string
  serverId?: string
  status?: string
  limit?: number
}) {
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
      filters?.status === 'running' || filters?.status === 'pending'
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

// ============================================
// Domain registrations (registrar expiry / renewal state)
// ============================================

export type DomainRiskLevel =
  | 'expired'
  | 'critical'
  | 'warning'
  | 'ok'
  | 'unknown'

export interface DomainRegistration {
  id: string
  domain: string
  registrar: string
  domainId: string | null
  status: string
  expiresAt: string | null
  registeredAt: string | null
  autoRenew: boolean
  securityLock: boolean
  whoisPrivacy: boolean
  riskLevel: DomainRiskLevel
  daysToExpiry: number | null
  /** Whether this domain's renewal is operational. Parked names are stored but not alerted on. */
  inScope: boolean
  scopeReason: string
  nameservers: string[]
  nameserversSyncedAt: string | null
  lastSyncedAt: string
  inboxCount: number
}

export interface DomainRegistrationSummary {
  /** In-scope domains. Every other figure is about these. */
  total: number
  /** Everything the registrar holds, parked names included. */
  totalAtRegistrar: number
  attachedToPlatform: number
  byRisk: Record<DomainRiskLevel, number>
  autoRenewOff: number
  /** Expired despite auto-renew on — a billing failure, not a settings mistake. */
  renewalFailures: number
  mailboxesAtRisk: number
  nextExpiry: {
    domain: string
    expiresAt: string
    daysToExpiry: number
  } | null
  lastSyncedAt: string | null
}

export function useDomainRegistrations(
  filters?: {
    riskLevels?: DomainRiskLevel[]
    registrar?: string
    inScope?: boolean
  },
  enabled = true,
) {
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id

  return useQuery({
    queryKey: QUERY_KEYS.domainRegistrations(orgId, filters),
    queryFn: async () => {
      const result = await get<{ registrations: DomainRegistration[] }>(
        ENDPOINTS.INFRASTRUCTURE.DOMAIN_REGISTRATIONS(orgId!, filters),
      )
      return result.registrations
    },
    enabled: !!orgId && enabled,
  })
}

export function useDomainRegistrationSummary(enabled = true) {
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id

  return useQuery({
    queryKey: QUERY_KEYS.domainRegistrationSummary(orgId),
    queryFn: async () => {
      const result = await get<{ summary: DomainRegistrationSummary }>(
        ENDPOINTS.INFRASTRUCTURE.DOMAIN_REGISTRATION_SUMMARY(orgId!),
      )
      return result.summary
    },
    enabled: !!orgId && enabled,
  })
}

export function useSyncDomainRegistrations() {
  const queryClient = useQueryClient()
  const { data: activeOrganization } = useActiveOrganization()
  const orgId = activeOrganization?.id

  return useMutation({
    mutationFn: async (options?: { nameservers?: boolean }) => {
      if (!orgId) throw new Error('No active organization')
      return post<{ result: unknown }>(
        ENDPOINTS.INFRASTRUCTURE.SYNC_DOMAIN_REGISTRATIONS(orgId),
        { nameservers: options?.nameservers ?? false },
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['infrastructure', 'domain-registrations'],
      })
    },
  })
}

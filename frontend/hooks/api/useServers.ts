'use client'

import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { useActiveOrganization } from '@/lib/auth-client'
import { ENDPOINTS, QUERY_KEYS } from '@/lib/config'
import { get, post, patch, del } from '@/lib/api'
import { getDomainDnsStatusSummary } from '@/lib/domain-dns-status'

// Types
interface SmtpConfig {
  host: string
  port: number
  username?: string
  password?: string
  secure?: boolean
  tls?: boolean
}

interface ImapConfig {
  host: string
  port: number
  username: string
  password: string
  secure?: boolean
  tls?: boolean
}

interface SshConfig {
  host?: string
  ipv6Address?: string | null
  port: number
  username?: string
  pdnsApiKey?: string
  mailboxAddCommand?: string
  mailboxRemoveCommand?: string
  nameservers?: Array<{
    host: string
    ip?: string
    ipv6?: string
  }>
}

export interface ServerProvisioningStep {
  step:
    | 'ssh'
    | 'sudo'
    | 'mailbox_add_script'
    | 'mailbox_remove_script'
    | 'mail_health'
    | 'powerdns'
    | 'authoritative_dns'
  success: boolean
  detail?: string
  error?: string
}

export interface ServerProvisioningResult {
  success: boolean
  target: {
    host: string
    port: number
  }
  nameservers: Array<{
    host: string
    ip?: string
  }>
  steps: ServerProvisioningStep[]
}

export interface ServerBootstrapStep {
  step:
    | 'ssh'
    | 'sudo'
    | 'platform_dns'
    | 'reverse_dns'
    | 'mail_bootstrap'
    | 'provisioning_test'
  success: boolean
  detail?: string
  error?: string
}

export interface ServerBootstrapResult {
  success: boolean
  target: {
    host: string
    port: number
  }
  steps: ServerBootstrapStep[]
  server?: Server
  provisioning?: ServerProvisioningResult
}

export interface ServerMailHealthResult {
  success: boolean
  healthy: boolean
  target: {
    host: string
    port: number
  }
  exitCode?: number
  health?: unknown
  raw?: string
  error?: string
}

export interface ServerConnectionTestResult {
  server: Server
  connected: boolean
  error?: string
  responseTime?: number
  smtpReachableExternally?: boolean
  smtpReachableLocally?: boolean
  provisioningCanContinue?: boolean
  warning?: string
}

export interface BulkDomainImportSummary {
  success: boolean
  created: number
  createdWithErrors: number
  skipped: number
  failed: number
  inboxCreated?: number
  inboxSkipped?: number
  inboxFailed?: number
  results: Array<{
    rowNumber: number
    domain?: string
    serverId?: string
    status: 'created' | 'skipped' | 'failed'
    detail: string
    inboxes?: {
      created: number
      skipped: number
      failed: number
      results?: Array<{
        rowNumber: number
        email?: string
        status: 'created' | 'skipped' | 'failed'
        detail: string
      }>
    }
  }>
}

export interface BulkInboxImportDnsRecords {
  a: { host: string; value: string } | null
  aaaa?: { host: string; values: string[] } | null
  nameservers: { host: string }[]
  spf: string
  dkim: { selector: string; publicKey: string; host: string } | null
  dmarc: string
  mx: { priority: number; host: string }[]
  urlForwarding?: {
    status: 'configured' | 'pending'
    target: string
    hosts: string[]
    source?: 'request' | 'client'
    dnsTarget?: {
      type: 'A' | 'CNAME'
      values: string[]
    }
    error?: string
  } | null
}

export interface BulkInboxImportAttempt {
  rowNumber: number
  email?: string
  status: 'created' | 'skipped' | 'failed'
  detail: string
}

export interface BulkInboxImportDomainResult {
  domain: string
  status: 'created' | 'skipped' | 'failed'
  detail: string
  publicDnsVerified?: boolean
  dnsRecords?: BulkInboxImportDnsRecords
  dnsSteps?: Array<{
    step: string
    success: boolean
    error?: string
    detail?: string
    target?: string
  }>
  inboxes?: {
    created: number
    skipped: number
    failed: number
    emails: string[]
    results?: BulkInboxImportAttempt[]
  }
}

export interface BulkInboxImportSummary {
  success: boolean
  domains: {
    created: number
    skipped: number
    failed: number
  }
  inboxes: {
    created: number
    skipped: number
    failed: number
  }
  results: BulkInboxImportDomainResult[]
}

export interface BulkInboxImportJob {
  id: string
  organizationId: string
  serverId?: string
  clientId?: string
  status: 'queued' | 'running' | 'completed' | 'failed'
  createdAt: string
  updatedAt: string
  startedAt?: string
  completedAt?: string
  totalDomains: number
  plannedInboxes: number
  completedDomains: number
  activeDomains: string[]
  summary: BulkInboxImportSummary
  error?: string
}

export interface BulkDomainOperationSummary {
  success: boolean
  updated: number
  skipped: number
  inboxesUpdated: number
}

export interface Server {
  id: string
  organizationId: string
  clientId?: string | null
  name: string
  hostname: string
  ipAddress: string
  provider?: string
  status: string
  smtpConfig: SmtpConfig | string
  imapConfig?: ImapConfig | string | null
  sshConfig?: SshConfig | string | null
  lastCheckedAt?: string
  errorMessage?: string
  createdAt: string
  updatedAt: string
  ipCount?: number
  domainCount?: number
  inboxCount?: number
}

export interface Domain {
  id: string
  organizationId: string
  serverId: string
  clientId?: string | null
  name: string
  dnsRecords: Record<string, unknown> | string
  dnsStatus: Record<string, unknown> | string
  verifiedAt?: string
  createdAt: string
  updatedAt: string
  inboxCount?: number
  serverName?: string | null
  serverHostname?: string | null
  clientName?: string | null
  clientPrimaryDomain?: string | null
  clientPrivacyPolicyUrl?: string | null
  clientWhoisStatus?: string | null
  nameserverSummary?: string | null
}

function hasUnverifiedDomainDns(domains?: Domain[]) {
  return Boolean(
    domains?.some(
      (domain) =>
        getDomainDnsStatusSummary(domain.dnsStatus, domain.verifiedAt).state !==
        'verified',
    ),
  )
}

export interface Inbox {
  id: string
  organizationId: string
  serverId: string
  domainId: string
  clientId?: string | null
  email: string
  displayName: string
  smtpCredentials: Record<string, unknown> | string
  imapCredentials?: Record<string, unknown> | string | null
  status: string
  warmupConfig?: Record<string, unknown> | string | null
  sendingLimits: Record<string, unknown> | string
  stats: Record<string, unknown> | string
  createdAt: string
  updatedAt: string
  domainName?: string
  serverName?: string
  clientName?: string
}

interface CreateServerData {
  clientId?: string
  name: string
  hostname: string
  ipAddress: string
  provider?: string
  smtpConfig: SmtpConfig
  imapConfig?: ImapConfig
  sshConfig?: SshConfig
}

interface UpdateServerData {
  clientId?: string | null
  name?: string
  hostname?: string
  ipAddress?: string
  provider?: string
  smtpConfig?: SmtpConfig
  imapConfig?: ImapConfig
  sshConfig?: SshConfig | null
}

interface CreateDomainData {
  serverId: string
  clientId?: string
  name: string
  primaryDomain?: string
  dnsRecords?: Record<string, unknown>
  updateRegistrarNameservers?: boolean
}

interface UpdateDomainData {
  clientId?: string | null
  dnsRecords?: Record<string, unknown>
}

interface BulkDomainOperationData {
  action: 'assign_client' | 'clear_client' | 'delete'
  domainIds: string[]
  clientId?: string
}

interface CreateInboxData {
  serverId: string
  domainId: string
  clientId?: string
  email: string
  displayName: string
  smtpCredentials?: {
    username: string
    password: string
  }
  imapCredentials?: {
    username: string
    password: string
  }
  sendingLimits?: {
    dailyLimit: number
    hourlyLimit: number
    minDelay: number
    maxDelay: number
  }
  warmupConfig?: {
    enabled: boolean
    dailyTarget: number
  }
}

interface UpdateInboxData {
  displayName?: string
  smtpCredentials?: {
    username: string
    password: string
  }
  imapCredentials?: {
    host: string
    port: number
    user: string
    password: string
    tls?: boolean
  }
  status?: 'active' | 'paused' | 'disabled'
  sendingLimits?: {
    dailyLimit: number
    hourlyLimit: number
    minDelay: number
    maxDelay: number
  }
  warmupConfig?: {
    enabled: boolean
    dailyTarget: number
    currentDay?: number
    startDate?: string
  }
}

interface BulkImportDomainsData {
  csvContent: string
  serverId?: string
  clientId?: string
  primaryDomain?: string
  skipExisting?: boolean
  waitForProvisioning?: boolean
  autoCreateInboxes?: boolean
  updateRegistrarNameservers?: boolean
  inboxNames?: Array<{
    firstName: string
    lastName: string
  }>
  inboxFirstName?: string
  inboxLastName?: string
}

export interface BulkImportInboxesData {
  domains?: string
  csvContent?: string
  serverId?: string
  clientId?: string
  primaryDomain?: string
  inboxNames?: Array<{
    firstName: string
    lastName: string
  }>
  firstName?: string
  lastName?: string
  skipExisting?: boolean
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

const invalidateServerDetailQueries = (
  queryClient: QueryClient,
  orgId?: string,
  serverId?: string,
) => {
  if (!orgId) return

  if (serverId) {
    queryClient.invalidateQueries({
      queryKey: QUERY_KEYS.server(orgId, serverId),
    })
    return
  }

  invalidateQueriesByPrefix(queryClient, ['servers', 'detail', orgId])
}

const invalidateInfrastructureCounts = (
  queryClient: QueryClient,
  orgId?: string,
  serverId?: string,
) => {
  if (!orgId) return

  invalidateQueriesByPrefix(queryClient, ['servers', orgId])
  invalidateServerDetailQueries(queryClient, orgId, serverId)
}

const invalidateDomainLists = (queryClient: QueryClient, orgId?: string) => {
  if (!orgId) return
  invalidateQueriesByPrefix(queryClient, ['domains', orgId])
}

const invalidateInboxLists = (queryClient: QueryClient, orgId?: string) => {
  if (!orgId) return
  invalidateQueriesByPrefix(queryClient, ['inboxes', orgId])
}

const invalidateMailboxLists = (queryClient: QueryClient, orgId?: string) => {
  if (!orgId) return
  invalidateQueriesByPrefix(queryClient, ['mailboxes', orgId])
  invalidateQueriesByPrefix(queryClient, ['mailboxes', 'stats', orgId])
}

// Servers hooks
export function useServers(
  clientId?: string,
  filters?: {
    search?: string
    limit?: number
  },
) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id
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
    queryKey: QUERY_KEYS.servers(orgId, clientId, effectiveFilters),
    queryFn: async () => {
      const result = await get<{ servers: Server[] }>(
        ENDPOINTS.SERVERS.LIST(orgId!, {
          clientId,
          ...effectiveFilters,
        }),
      )
      return result.servers ?? []
    },
    enabled: !!orgId,
  })
}

export function useServer(serverId?: string) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.server(orgId, serverId),
    queryFn: async () => {
      const result = await get<{ server: Server }>(
        ENDPOINTS.SERVERS.GET(orgId!, serverId!),
      )
      if (!result.server) {
        throw new Error('Server not found')
      }
      return result.server
    },
    enabled: !!orgId && !!serverId,
  })
}

export function useCreateServer() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (data: CreateServerData) => {
      const result = await post<{ server: Server }>(
        ENDPOINTS.SERVERS.CREATE(orgId!),
        data,
      )
      return result.server
    },
    onSuccess: () => {
      invalidateInfrastructureCounts(queryClient, orgId)
    },
  })
}

export function useUpdateServer() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async ({
      serverId,
      data,
    }: {
      serverId: string
      data: UpdateServerData
    }) => {
      const result = await patch<{ server: Server }>(
        ENDPOINTS.SERVERS.UPDATE(orgId!, serverId),
        data,
      )
      return result.server
    },
    onSuccess: (_, { serverId }) => {
      invalidateInfrastructureCounts(queryClient, orgId, serverId)
    },
  })
}

export function useDeleteServer() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (serverId: string) => {
      await del(ENDPOINTS.SERVERS.DELETE(orgId!, serverId))
    },
    onSuccess: (_, serverId) => {
      invalidateInfrastructureCounts(queryClient, orgId, serverId)
      invalidateDomainLists(queryClient, orgId)
      invalidateInboxLists(queryClient, orgId)
    },
  })
}

export function useTestServerConnection() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (serverId: string) => {
      const result = await post<ServerConnectionTestResult>(
        ENDPOINTS.SERVERS.TEST(orgId!, serverId),
      )
      return result
    },
    onSuccess: (_, serverId) => {
      invalidateInfrastructureCounts(queryClient, orgId, serverId)
      queryClient.invalidateQueries({ queryKey: ['logs', 'server', orgId] })
    },
  })
}

export function useTestServerProvisioning() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (serverId: string) => {
      return await post<ServerProvisioningResult>(
        ENDPOINTS.SERVERS.TEST_PROVISIONING(orgId!, serverId),
      )
    },
    onSuccess: (_, serverId) => {
      invalidateInfrastructureCounts(queryClient, orgId, serverId)
      queryClient.invalidateQueries({ queryKey: ['logs', 'server', orgId] })
    },
  })
}

export function useServerMailHealth(serverId?: string) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.serverMailHealth(orgId, serverId),
    queryFn: async () => {
      return await get<ServerMailHealthResult>(
        ENDPOINTS.SERVERS.MAIL_HEALTH(orgId!, serverId!),
      )
    },
    enabled: !!orgId && !!serverId,
  })
}

export function useBootstrapServer() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (serverId: string) => {
      return await post<ServerBootstrapResult>(
        ENDPOINTS.SERVERS.BOOTSTRAP(orgId!, serverId),
      )
    },
    onSuccess: (_, serverId) => {
      invalidateInfrastructureCounts(queryClient, orgId, serverId)
      queryClient.invalidateQueries({ queryKey: ['logs', 'server', orgId] })
    },
  })
}

// Domains hooks
export function useDomains(
  serverId?: string,
  clientId?: string,
  filters?: {
    search?: string
    limit?: number
  },
) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id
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
    queryKey: QUERY_KEYS.domains(orgId, serverId, clientId, effectiveFilters),
    queryFn: async () => {
      const result = await get<{ domains: Domain[] }>(
        ENDPOINTS.DOMAINS.LIST(orgId!, serverId, clientId, effectiveFilters),
      )
      return result.domains
    },
    enabled: !!orgId,
    refetchInterval: (query) =>
      hasUnverifiedDomainDns(query.state.data as Domain[] | undefined)
        ? 15_000
        : false,
  })
}

export function useDomain(domainId?: string) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.domain(orgId, domainId),
    queryFn: async () => {
      const result = await get<{ domain: Domain }>(
        ENDPOINTS.DOMAINS.GET(orgId!, domainId!),
      )
      return result.domain
    },
    enabled: !!orgId && !!domainId,
  })
}

export function useCreateDomain() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (data: CreateDomainData) => {
      const result = await post<{ domain: Domain }>(
        ENDPOINTS.DOMAINS.CREATE(orgId!),
        data,
      )
      return result.domain
    },
    onSuccess: (_, { serverId }) => {
      invalidateDomainLists(queryClient, orgId)
      invalidateInfrastructureCounts(queryClient, orgId, serverId)
    },
  })
}

export function useBulkImportDomains() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (data: BulkImportDomainsData) => {
      return await post<BulkDomainImportSummary>(
        ENDPOINTS.DOMAINS.IMPORT(orgId!),
        data,
      )
    },
    onSuccess: (result, variables) => {
      invalidateDomainLists(queryClient, orgId)
      invalidateInboxLists(queryClient, orgId)
      invalidateMailboxLists(queryClient, orgId)
      invalidateInfrastructureCounts(queryClient, orgId, variables.serverId)

      const serverIds = new Set(
        result.results
          .map((row) => row.serverId)
          .filter((serverId): serverId is string => Boolean(serverId)),
      )
      serverIds.forEach((serverId) =>
        invalidateServerDetailQueries(queryClient, orgId, serverId),
      )
    },
  })
}

export function useBulkDomainOperation() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (data: BulkDomainOperationData) => {
      return await post<BulkDomainOperationSummary>(
        ENDPOINTS.DOMAINS.BULK(orgId!),
        data,
      )
    },
    onSuccess: () => {
      invalidateDomainLists(queryClient, orgId)
      invalidateInboxLists(queryClient, orgId)
      invalidateMailboxLists(queryClient, orgId)
      invalidateInfrastructureCounts(queryClient, orgId)
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.workspaceClients(orgId),
      })
    },
  })
}

export function useUpdateDomain() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async ({
      domainId,
      data,
    }: {
      domainId: string
      data: UpdateDomainData
    }) => {
      const result = await patch<{ domain: Domain }>(
        ENDPOINTS.DOMAINS.UPDATE(orgId!, domainId),
        data,
      )
      return result.domain
    },
    onSuccess: (_, { domainId }) => {
      invalidateDomainLists(queryClient, orgId)
      invalidateInboxLists(queryClient, orgId)
      invalidateMailboxLists(queryClient, orgId)
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.domain(orgId, domainId),
      })
    },
  })
}

export function useDeleteDomain() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (domainId: string) => {
      await del(ENDPOINTS.DOMAINS.DELETE(orgId!, domainId))
    },
    onSuccess: () => {
      invalidateDomainLists(queryClient, orgId)
      invalidateInboxLists(queryClient, orgId)
      invalidateInfrastructureCounts(queryClient, orgId)
      invalidateMailboxLists(queryClient, orgId)
    },
  })
}

export function useProvisionDomainDns() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (
      input:
        | string
        | {
            domainId: string
            updateRegistrarNameservers?: boolean
          },
    ) => {
      const domainId = typeof input === 'string' ? input : input.domainId
      return await post<{
        domain?: Domain
        provisioning: {
          success: boolean
          steps: Array<{
            step: string
            success: boolean
            error?: string
            detail?: string
            target?: string
          }>
        }
      }>(
        ENDPOINTS.DOMAINS.PROVISION(orgId!, domainId),
        typeof input === 'string'
          ? undefined
          : {
              updateRegistrarNameservers: input.updateRegistrarNameservers,
            },
      )
    },
    onSuccess: (_, input) => {
      const domainId = typeof input === 'string' ? input : input.domainId
      invalidateDomainLists(queryClient, orgId)
      invalidateInfrastructureCounts(queryClient, orgId)
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.domain(orgId, domainId),
      })
    },
  })
}

export function useVerifyDomainDns() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (domainId: string) => {
      const result = await post<{ domain: Domain }>(
        ENDPOINTS.DOMAINS.VERIFY(orgId!, domainId),
      )
      return result.domain
    },
    onSuccess: (_, domainId) => {
      invalidateDomainLists(queryClient, orgId)
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.domain(orgId, domainId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.reputationDomains(orgId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.reputationDomain(orgId, domainId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.reputationDomainHistory(orgId, domainId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.reputationOverview(orgId),
      })
    },
  })
}

// Inboxes hooks
export function useInboxes(
  serverId?: string,
  domainId?: string,
  clientId?: string,
  filters?: {
    search?: string
    limit?: number
  },
) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id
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
    queryKey: QUERY_KEYS.inboxes(
      orgId,
      serverId,
      domainId,
      clientId,
      effectiveFilters,
    ),
    queryFn: async () => {
      const result = await get<{ inboxes: Inbox[] }>(
        ENDPOINTS.INBOXES.LIST(
          orgId!,
          serverId,
          domainId,
          clientId,
          effectiveFilters,
        ),
      )
      return result.inboxes
    },
    enabled: !!orgId,
  })
}

export function useInbox(inboxId?: string) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.inbox(orgId, inboxId),
    queryFn: async () => {
      const result = await get<{ inbox: Inbox }>(
        ENDPOINTS.INBOXES.GET(orgId!, inboxId!),
      )
      return result.inbox
    },
    enabled: !!orgId && !!inboxId,
  })
}

export function useCreateInbox() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (data: CreateInboxData) => {
      const result = await post<{ inbox: Inbox }>(
        ENDPOINTS.INBOXES.CREATE(orgId!),
        data,
      )
      return result.inbox
    },
    onSuccess: (_, { serverId, domainId }) => {
      invalidateInboxLists(queryClient, orgId)
      invalidateDomainLists(queryClient, orgId)
      invalidateInfrastructureCounts(queryClient, orgId, serverId)
      invalidateMailboxLists(queryClient, orgId)
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.domains(orgId, serverId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.inboxes(orgId, serverId, domainId),
      })
    },
  })
}

export function useBulkImportInboxes() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (data: BulkImportInboxesData) => {
      return await post<BulkInboxImportSummary>(
        ENDPOINTS.INBOXES.IMPORT(orgId!),
        data,
      )
    },
    onSuccess: (_, variables) => {
      invalidateInboxLists(queryClient, orgId)
      invalidateDomainLists(queryClient, orgId)
      invalidateInfrastructureCounts(queryClient, orgId, variables.serverId)
      invalidateMailboxLists(queryClient, orgId)
      invalidateServerDetailQueries(queryClient, orgId, variables.serverId)
    },
  })
}

export function useStartBulkImportInboxesJob() {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (data: BulkImportInboxesData) => {
      const result = await post<{ job: BulkInboxImportJob }>(
        ENDPOINTS.INBOXES.IMPORT_JOB(orgId!),
        data,
      )
      return result.job
    },
  })
}

export function useBulkImportInboxesJob(jobId?: string) {
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useQuery({
    queryKey: QUERY_KEYS.inboxImportJob(orgId, jobId),
    queryFn: async () => {
      const result = await get<{ job: BulkInboxImportJob }>(
        ENDPOINTS.INBOXES.IMPORT_JOB_STATUS(orgId!, jobId!),
      )
      return result.job
    },
    enabled: !!orgId && !!jobId,
    refetchInterval: (query) => {
      const status = query.state.data?.status
      return status === 'queued' || status === 'running' ? 2000 : false
    },
  })
}

export function useUpdateInbox() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async ({
      inboxId,
      data,
    }: {
      inboxId: string
      data: UpdateInboxData
    }) => {
      const result = await patch<{ inbox: Inbox }>(
        ENDPOINTS.INBOXES.UPDATE(orgId!, inboxId),
        data,
      )
      return result.inbox
    },
    onSuccess: (_, { inboxId }) => {
      invalidateInboxLists(queryClient, orgId)
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.inbox(orgId, inboxId),
      })
    },
  })
}

export function useDeleteInbox() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id

  return useMutation({
    mutationFn: async (inboxId: string) => {
      await del(ENDPOINTS.INBOXES.DELETE(orgId!, inboxId))
    },
    onSuccess: () => {
      invalidateInboxLists(queryClient, orgId)
      invalidateDomainLists(queryClient, orgId)
      invalidateInfrastructureCounts(queryClient, orgId)
      invalidateMailboxLists(queryClient, orgId)
    },
  })
}

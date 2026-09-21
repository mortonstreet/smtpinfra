import { z } from 'zod'
import {
  HETZNER_LOCATION_IDS,
  HETZNER_MAIL_SERVER_TYPES,
} from '../constants/hetzner'
import {
  CONTABO_CONTRACT_PERIODS,
  CONTABO_MAIL_SERVER_PRODUCTS,
} from '../constants/contabo'
import {
  INFRASTRUCTURE_PROVIDER_IDS,
  SERVER_LAUNCH_PROVIDER_IDS,
} from '../constants/server-providers'

export const InfrastructureProviderSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  provider: z.enum(INFRASTRUCTURE_PROVIDER_IDS),
  name: z.string(),
  isActive: z.boolean(),
  lastVerifiedAt: z.date().nullable().optional(),
  config: z.record(z.string(), z.unknown()).default({}),
  hasApiKey: z.boolean().optional(),
  source: z.enum(['settings', 'environment']).optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
})

export const DnsTargetSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  name: z.string(),
  host: z.string(),
  port: z.number(),
  publicIp: z.string().nullable().optional(),
  nameserverHost: z.string().nullable().optional(),
  isActive: z.boolean(),
  isDefault: z.boolean(),
  metadata: z.record(z.string(), z.unknown()).default({}),
  hasApiKey: z.boolean().optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
})

export const ProvisioningJobSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  clientId: z.string().nullable().optional(),
  serverId: z.string().nullable().optional(),
  infrastructureProviderId: z.string().nullable().optional(),
  type: z.string(),
  status: z.string(),
  currentStep: z.string().nullable().optional(),
  input: z.record(z.string(), z.unknown()).default({}),
  result: z.record(z.string(), z.unknown()).default({}),
  errorMessage: z.string().nullable().optional(),
  startedAt: z.date().nullable().optional(),
  completedAt: z.date().nullable().optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
})

export const ClientDnsNamespaceSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  clientId: z.string(),
  baseDomain: z.string(),
  nameservers: z.array(
    z.object({
      host: z.string(),
      ip: z.string().optional(),
      ipv6: z.string().optional(),
    }),
  ),
  status: z.string(),
  metadata: z.record(z.string(), z.unknown()).default({}),
  createdAt: z.date(),
  updatedAt: z.date(),
})

const JsonRecordSchema = z.record(z.string(), z.unknown())

export const ListInfrastructureProvidersRequestSchema = z.object({
  organizationId: z.string(),
})

export const UpsertInfrastructureProviderRequestSchema = z.object({
  organizationId: z.string(),
  provider: z.enum(INFRASTRUCTURE_PROVIDER_IDS),
  name: z.string().trim().min(1).default('default'),
  apiKey: z.string().trim().min(1).optional(),
  secretApiKey: z.string().trim().min(1).optional(),
  clientId: z.string().trim().min(1).optional(),
  clientSecret: z.string().trim().min(1).optional(),
  apiUser: z.string().trim().min(1).optional(),
  apiPassword: z.string().trim().min(1).optional(),
  config: JsonRecordSchema.optional(),
  isActive: z.boolean().optional(),
})

export const VerifyInfrastructureProviderRequestSchema = z.object({
  organizationId: z.string(),
  providerId: z.string(),
})

export const ListPorkbunDomainsRequestSchema = z.object({
  organizationId: z.string(),
  search: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(500),
})

/**
 * Registrar expiry/renewal state. `riskLevels` filters to what needs acting on;
 * omitted returns the whole account, including domains the platform does not
 * send from — those expire too.
 */
export const ListDomainRegistrationsRequestSchema = z.object({
  organizationId: z.string(),
  riskLevels: z
    .union([
      z.array(z.enum(['expired', 'critical', 'warning', 'ok', 'unknown'])),
      z
        .string()
        .transform((v) =>
          v
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        )
        .pipe(
          z.array(z.enum(['expired', 'critical', 'warning', 'ok', 'unknown'])),
        ),
    ])
    .optional(),
  registrar: z.string().trim().optional(),
  /**
   * Defaults to the operational estate. Pass false to see the parked names the
   * registrar also holds — they are stored, just not alerted on.
   */
  inScope: z
    .union([
      z.boolean(),
      z.enum(['true', 'false']).transform((v) => v === 'true'),
    ])
    .optional(),
})

export const GetDomainRegistrationSummaryRequestSchema = z.object({
  organizationId: z.string(),
})

/**
 * Trigger a sync on demand. `nameservers` costs one registrar call per domain,
 * so it is opt-in rather than the default.
 */
export const SyncDomainRegistrationsRequestSchema = z.object({
  organizationId: z.string(),
  nameservers: z.coerce.boolean().optional(),
  raiseAlerts: z.coerce.boolean().optional(),
})

export const ListDnsTargetsRequestSchema = z.object({
  organizationId: z.string(),
})

export const UpsertDnsTargetRequestSchema = z.object({
  organizationId: z.string(),
  name: z.string().trim().min(1),
  host: z.string().trim().min(1),
  port: z.number().int().min(1).max(65535).default(22),
  publicIp: z.string().trim().optional(),
  apiKey: z.string().trim().optional(),
  nameserverHost: z.string().trim().optional(),
  isActive: z.boolean().default(true),
  isDefault: z.boolean().default(false),
  metadata: JsonRecordSchema.optional(),
})

export const EnsureClientDnsNamespaceRequestSchema = z.object({
  organizationId: z.string(),
  clientId: z.string(),
})

export const ProvisionHetznerMailServerRequestSchema = z.object({
  organizationId: z.string(),
  clientId: z.string(),
  providerId: z.string().optional(),
  name: z.string().trim().min(1).optional(),
  hostname: z.string().trim().min(1).optional(),
  nameserverLabel: z
    .string()
    .trim()
    .min(1)
    .max(48)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9-]*$/, {
      message: 'Use letters, numbers, and hyphens only',
    })
    .optional(),
  location: z.enum(HETZNER_LOCATION_IDS).optional(),
  serverType: z.enum(HETZNER_MAIL_SERVER_TYPES).optional(),
  budgetTier: z.enum(['usd_5', 'usd_6']).optional(),
  image: z.string().trim().min(1).default('ubuntu-24.04'),
  sshKeyIds: z.array(z.union([z.string(), z.number().int()])).default([]),
  createFirewall: z.boolean().default(true),
  firewallId: z.coerce.number().int().positive().optional(),
  provisionNameservers: z.boolean().default(false),
  startAfterCreate: z.boolean().default(true),
})

export const DeprovisionHetznerMailServerRequestSchema = z.object({
  organizationId: z.string(),
  serverId: z.string(),
})

const NameserverLabelSchema = z
  .string()
  .trim()
  .min(1)
  .max(48)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9-]*$/, {
    message: 'Use letters, numbers, and hyphens only',
  })

export const ProvisionMailServerRequestSchema = z.object({
  organizationId: z.string(),
  clientId: z.string(),
  provider: z.enum(SERVER_LAUNCH_PROVIDER_IDS),
  providerId: z.string().optional(),
  name: z.string().trim().min(1).optional(),
  hostname: z.string().trim().min(1).optional(),
  nameserverLabel: NameserverLabelSchema.optional(),
  buildId: z.string().trim().min(1).optional(),
  productId: z.enum(CONTABO_MAIL_SERVER_PRODUCTS).optional(),
  region: z.string().trim().min(1).optional(),
  location: z.string().trim().min(1).optional(),
  image: z.string().trim().min(1).optional(),
  imageId: z.string().trim().min(1).optional(),
  sshKeyIds: z.array(z.union([z.string(), z.number().int()])).default([]),
  period: z
    .union([
      z.literal(CONTABO_CONTRACT_PERIODS[0]),
      z.literal(CONTABO_CONTRACT_PERIODS[1]),
      z.literal(CONTABO_CONTRACT_PERIODS[2]),
      z.literal(CONTABO_CONTRACT_PERIODS[3]),
    ])
    .optional(),
  acknowledgePurchase: z.boolean().optional(),
  createFirewall: z.boolean().default(true),
  firewallId: z.union([z.string().trim().min(1), z.number().int()]).optional(),
  provisionNameservers: z.boolean().default(true),
  startAfterCreate: z.boolean().default(true),
})

export const DeprovisionMailServerRequestSchema = z.object({
  organizationId: z.string(),
  serverId: z.string(),
  acknowledgeNoRefund: z.boolean().optional(),
})

export const GetProvisioningJobRequestSchema = z.object({
  organizationId: z.string(),
  jobId: z.string(),
})

export const ListProvisioningJobsRequestSchema = z.object({
  organizationId: z.string(),
  clientId: z.string().optional(),
  serverId: z.string().optional(),
  status: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
})

export const CreateDeliverabilitySignalRequestSchema = z.object({
  organizationId: z.string(),
  clientId: z.string().optional(),
  serverId: z.string().optional(),
  domainId: z.string().optional(),
  inboxId: z.string().optional(),
  source: z.string().trim().min(1),
  metric: z.string().trim().min(1),
  value: z.number(),
  dimensions: JsonRecordSchema.optional(),
  occurredAt: z.coerce.date().optional(),
})

export type InfrastructureProvider = z.infer<
  typeof InfrastructureProviderSchema
>
export type DnsTarget = z.infer<typeof DnsTargetSchema>
export type ProvisioningJob = z.infer<typeof ProvisioningJobSchema>
export type ClientDnsNamespace = z.infer<typeof ClientDnsNamespaceSchema>
export type ListInfrastructureProvidersRequest = z.infer<
  typeof ListInfrastructureProvidersRequestSchema
>
export type UpsertInfrastructureProviderRequest = z.infer<
  typeof UpsertInfrastructureProviderRequestSchema
>
export type VerifyInfrastructureProviderRequest = z.infer<
  typeof VerifyInfrastructureProviderRequestSchema
>
export type ListPorkbunDomainsRequest = z.infer<
  typeof ListPorkbunDomainsRequestSchema
>
export type ListDomainRegistrationsRequest = z.infer<
  typeof ListDomainRegistrationsRequestSchema
>
export type GetDomainRegistrationSummaryRequest = z.infer<
  typeof GetDomainRegistrationSummaryRequestSchema
>
export type SyncDomainRegistrationsRequest = z.infer<
  typeof SyncDomainRegistrationsRequestSchema
>
export type ListDnsTargetsRequest = z.infer<typeof ListDnsTargetsRequestSchema>
export type UpsertDnsTargetRequest = z.infer<
  typeof UpsertDnsTargetRequestSchema
>
export type EnsureClientDnsNamespaceRequest = z.infer<
  typeof EnsureClientDnsNamespaceRequestSchema
>
export type ProvisionHetznerMailServerRequest = z.infer<
  typeof ProvisionHetznerMailServerRequestSchema
>
export type DeprovisionHetznerMailServerRequest = z.infer<
  typeof DeprovisionHetznerMailServerRequestSchema
>
export type ProvisionMailServerRequest = z.infer<
  typeof ProvisionMailServerRequestSchema
>
export type DeprovisionMailServerRequest = z.infer<
  typeof DeprovisionMailServerRequestSchema
>
export type GetProvisioningJobRequest = z.infer<
  typeof GetProvisioningJobRequestSchema
>
export type ListProvisioningJobsRequest = z.infer<
  typeof ListProvisioningJobsRequestSchema
>
export type CreateDeliverabilitySignalRequest = z.infer<
  typeof CreateDeliverabilitySignalRequestSchema
>

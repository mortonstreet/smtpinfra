import { z } from 'zod'
import {
  HETZNER_LOCATION_IDS,
  HETZNER_MAIL_SERVER_TYPES,
} from '../constants/hetzner'
import {
  CONTABO_CONTRACT_PERIODS,
  CONTABO_MAIL_SERVER_PRODUCTS,
  CONTABO_REGIONS,
} from '../constants/contabo'

export const InfrastructureProviderSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  provider: z.enum(['hetzner', 'contabo', 'cloudflare', 'porkbun']),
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
  provider: z.enum(['hetzner', 'contabo', 'cloudflare', 'porkbun']),
  name: z.string().trim().min(1).default('default'),
  apiKey: z.string().trim().min(1).optional(),
  secretApiKey: z.string().trim().min(1).optional(),
  // Contabo authenticates with an OAuth2 password grant, so it needs four values
  // rather than a single token. Stored as one encrypted JSON blob, the same way
  // Porkbun stores its key/secret pair.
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

export const ProvisionContaboMailServerRequestSchema = z.object({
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
  region: z.enum(CONTABO_REGIONS).optional(),
  productId: z.enum(CONTABO_MAIL_SERVER_PRODUCTS).optional(),
  imageId: z.string().trim().min(1).optional(),
  sshKeyIds: z.array(z.union([z.string(), z.number().int()])).default([]),
  // A Contabo instance is prepaid for this many months and is not refundable.
  period: z
    .union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)])
    .default(CONTABO_CONTRACT_PERIODS[0]),
  // Guards against an accidental paid launch: the caller must explicitly opt in.
  acknowledgePurchase: z.literal(true, {
    message: 'You must acknowledge that this purchases a paid Contabo instance',
  }),
  provisionNameservers: z.boolean().default(false),
})

/**
 * Brings an instance that already exists on the Contabo account — bought
 * through the web panel, or left behind by an earlier experiment — under
 * management, by reinstalling it with the mail-stack cloud-init and running the
 * normal provisioning pipeline over it.
 *
 * Distinct from ReinstallContaboMailServerRequest, which recovers a *failed
 * job* and reads the instance ID from that job's result. This one takes the
 * instance ID directly, so it works for an instance the platform has never
 * seen. Nothing is purchased either way; both wipe the instance, hence the
 * shared acknowledgement.
 */
export const AdoptContaboInstanceRequestSchema = z.object({
  organizationId: z.string(),
  clientId: z.string(),
  contaboInstanceId: z.number().int().positive(),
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
  imageId: z.string().trim().min(1).optional(),
  sshKeyIds: z.array(z.union([z.string(), z.number().int()])).default([]),
  acknowledgeDataLoss: z.literal(true, {
    message:
      'You must acknowledge that reinstalling erases everything on the instance',
  }),
  provisionNameservers: z.boolean().default(false),
})

/**
 * Retries a provision that failed AFTER the instance was purchased, by
 * reinstalling the existing (already paid for) instance rather than buying a
 * replacement. Free, but it wipes the instance, hence the acknowledgement.
 */
export const ReinstallContaboMailServerRequestSchema = z.object({
  organizationId: z.string(),
  /** The failed provisioning job to retry. */
  jobId: z.string(),
  acknowledgeDataLoss: z.literal(true, {
    message:
      'You must acknowledge that reinstalling erases everything on the instance',
  }),
})

export const DeprovisionContaboMailServerRequestSchema = z.object({
  organizationId: z.string(),
  serverId: z.string(),
  // Cancelling a Contabo instance stops billing only at the end of the paid term.
  acknowledgeNoRefund: z.literal(true, {
    message:
      'You must acknowledge that cancellation takes effect at the end of the paid term',
  }),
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
export type ProvisionContaboMailServerRequest = z.infer<
  typeof ProvisionContaboMailServerRequestSchema
>
export type DeprovisionContaboMailServerRequest = z.infer<
  typeof DeprovisionContaboMailServerRequestSchema
>
export type AdoptContaboInstanceRequest = z.infer<
  typeof AdoptContaboInstanceRequestSchema
>
export type ReinstallContaboMailServerRequest = z.infer<
  typeof ReinstallContaboMailServerRequestSchema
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

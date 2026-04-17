import { z } from 'zod'

// Provider types
export const IntegrationProviderSchema = z.enum(['instantly', 'smartlead'])
export type IntegrationProvider = z.infer<typeof IntegrationProviderSchema>
export const WhoisStatusSchema = z.enum([
  'unknown',
  'published',
  'private',
  'missing',
])
export type WhoisStatus = z.infer<typeof WhoisStatusSchema>

// Workspace Settings
export const WorkspaceSettingsSchema = z.object({
  timezone: z.string().default('America/New_York'),
  defaultThrottlePerInbox: z.number().default(30),
  defaultDailyLimitPerInbox: z.number().default(50),
  defaultSendingWindow: z
    .object({
      start: z.string().default('09:00'),
      end: z.string().default('17:00'),
    })
    .default({ start: '09:00', end: '17:00' }),
  defaultSendingDays: z
    .array(z.number().min(0).max(6))
    .default([1, 2, 3, 4, 5]),
})

export type WorkspaceSettings = z.infer<typeof WorkspaceSettingsSchema>

// Integration types
export interface Integration {
  id: string
  organizationId: string
  provider: IntegrationProvider
  isActive: boolean
  lastVerifiedAt?: Date | null
  createdAt: Date
  updatedAt: Date
}

export interface Client {
  id: string
  organizationId: string
  name: string
  slug: string
  description?: string | null
  primaryDomain?: string | null
  privacyPolicyUrl?: string | null
  whoisStatus: WhoisStatus
  hasSmartleadApiKey: boolean
  smartleadIsActive: boolean
  smartleadLastVerifiedAt?: Date | null
  createdAt: Date
  updatedAt: Date
  serverCount?: number
  domainCount?: number
  inboxCount?: number
}

// API Key types (without full key for listing)
export interface ApiKeyInfo {
  id: string
  organizationId: string
  name: string
  keyPrefix: string
  lastUsedAt?: Date | null
  expiresAt?: Date | null
  createdAt: Date
}

// API Key with full key (only returned on creation)
export interface ApiKeyWithSecret extends ApiKeyInfo {
  key: string
}

// Request schemas
export const GetWorkspaceSettingsRequestSchema = z.object({
  organizationId: z.string(),
})

export const UpdateWorkspaceSettingsRequestSchema = z.object({
  organizationId: z.string(),
  settings: WorkspaceSettingsSchema.partial(),
})

export const ListIntegrationsRequestSchema = z.object({
  organizationId: z.string(),
})

export const ListClientsRequestSchema = z.object({
  organizationId: z.string(),
  search: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
})

export const CreateClientRequestSchema = z.object({
  organizationId: z.string(),
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  primaryDomain: z.string().max(253).optional(),
  privacyPolicyUrl: z.string().max(2048).optional(),
  whoisStatus: WhoisStatusSchema.optional(),
  smartleadApiKey: z.string().min(1).optional(),
})

export const UpdateClientRequestSchema = z.object({
  organizationId: z.string(),
  clientId: z.string(),
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(500).nullable().optional(),
  primaryDomain: z.string().max(253).nullable().optional(),
  privacyPolicyUrl: z.string().max(2048).nullable().optional(),
  whoisStatus: WhoisStatusSchema.optional(),
  smartleadApiKey: z.string().min(1).optional(),
  clearSmartleadApiKey: z.boolean().optional(),
  smartleadIsActive: z.boolean().optional(),
})

export const DeleteClientRequestSchema = z.object({
  organizationId: z.string(),
  clientId: z.string(),
})

export const VerifyClientSmartleadRequestSchema = z.object({
  organizationId: z.string(),
  clientId: z.string(),
})

export const CreateIntegrationRequestSchema = z.object({
  organizationId: z.string(),
  provider: IntegrationProviderSchema,
  apiKey: z.string().min(1),
})

export const UpdateIntegrationRequestSchema = z.object({
  organizationId: z.string(),
  provider: IntegrationProviderSchema,
  apiKey: z.string().min(1).optional(),
  isActive: z.boolean().optional(),
})

export const DeleteIntegrationRequestSchema = z.object({
  organizationId: z.string(),
  provider: IntegrationProviderSchema,
})

export const VerifyIntegrationRequestSchema = z.object({
  organizationId: z.string(),
  provider: IntegrationProviderSchema,
})

export const ListApiKeysRequestSchema = z.object({
  organizationId: z.string(),
})

export const CreateApiKeyRequestSchema = z.object({
  organizationId: z.string(),
  name: z.string().min(1).max(100),
  expiresAt: z.string().datetime().optional(),
})

export const DeleteApiKeyRequestSchema = z.object({
  organizationId: z.string(),
  keyId: z.string(),
})

// Request types
export type GetWorkspaceSettingsRequest = z.infer<
  typeof GetWorkspaceSettingsRequestSchema
>
export type UpdateWorkspaceSettingsRequest = z.infer<
  typeof UpdateWorkspaceSettingsRequestSchema
>
export type ListIntegrationsRequest = z.infer<
  typeof ListIntegrationsRequestSchema
>
export type ListClientsRequest = z.infer<typeof ListClientsRequestSchema>
export type CreateClientRequest = z.infer<typeof CreateClientRequestSchema>
export type UpdateClientRequest = z.infer<typeof UpdateClientRequestSchema>
export type DeleteClientRequest = z.infer<typeof DeleteClientRequestSchema>
export type VerifyClientSmartleadRequest = z.infer<
  typeof VerifyClientSmartleadRequestSchema
>
export type CreateIntegrationRequest = z.infer<
  typeof CreateIntegrationRequestSchema
>
export type UpdateIntegrationRequest = z.infer<
  typeof UpdateIntegrationRequestSchema
>
export type DeleteIntegrationRequest = z.infer<
  typeof DeleteIntegrationRequestSchema
>
export type VerifyIntegrationRequest = z.infer<
  typeof VerifyIntegrationRequestSchema
>
export type ListApiKeysRequest = z.infer<typeof ListApiKeysRequestSchema>
export type CreateApiKeyRequest = z.infer<typeof CreateApiKeyRequestSchema>
export type DeleteApiKeyRequest = z.infer<typeof DeleteApiKeyRequestSchema>

import { z } from 'zod'

// ==========================================
// IP Reputation Request Schemas
// ==========================================

export const ListIpReputationsRequestSchema = z.object({
  organizationId: z.string(),
})

export const GetIpReputationRequestSchema = z.object({
  organizationId: z.string(),
  ipId: z.string(),
})

export const GetIpReputationHistoryRequestSchema = z.object({
  organizationId: z.string(),
  ipId: z.string(),
  days: z.coerce.number().min(1).max(90).optional().default(30),
})

export const TriggerBlacklistCheckRequestSchema = z.object({
  organizationId: z.string(),
  ipId: z.string(),
})

// ==========================================
// Domain Health Request Schemas
// ==========================================

export const ListDomainHealthRequestSchema = z.object({
  organizationId: z.string(),
})

export const GetDomainHealthRequestSchema = z.object({
  organizationId: z.string(),
  domainId: z.string(),
})

export const GetDomainHealthHistoryRequestSchema = z.object({
  organizationId: z.string(),
  domainId: z.string(),
  days: z.coerce.number().min(1).max(90).optional().default(30),
})

export const TriggerDnsCheckRequestSchema = z.object({
  organizationId: z.string(),
  domainId: z.string(),
})

// ==========================================
// Warmup Stats Request Schemas
// ==========================================

export const ListWarmupOverviewRequestSchema = z.object({
  organizationId: z.string(),
})

export const GetWarmupStatsRequestSchema = z.object({
  organizationId: z.string(),
  inboxId: z.string(),
})

export const GetWarmupHistoryRequestSchema = z.object({
  organizationId: z.string(),
  inboxId: z.string(),
  days: z.coerce.number().min(1).max(90).optional().default(30),
})

// ==========================================
// Deliverability Request Schemas
// ==========================================

export const ListDeliverabilityRequestSchema = z.object({
  organizationId: z.string(),
  days: z.coerce.number().min(1).max(90).optional().default(30),
})

export const GetProviderDeliverabilityRequestSchema = z.object({
  organizationId: z.string(),
  provider: z.string(),
  days: z.coerce.number().min(1).max(90).optional().default(30),
})

// ==========================================
// Alerts Request Schemas
// ==========================================

export const ListAlertsRequestSchema = z.object({
  organizationId: z.string(),
  severity: z.enum(['critical', 'warning', 'info']).optional(),
  acknowledged: z.enum(['true', 'false']).optional(),
})

export const AcknowledgeAlertRequestSchema = z.object({
  organizationId: z.string(),
  alertId: z.string(),
})

export const DismissAlertRequestSchema = z.object({
  organizationId: z.string(),
  alertId: z.string(),
})

// ==========================================
// Type Exports
// ==========================================

export type ListIpReputationsRequest = z.infer<typeof ListIpReputationsRequestSchema>
export type GetIpReputationRequest = z.infer<typeof GetIpReputationRequestSchema>
export type GetIpReputationHistoryRequest = z.infer<typeof GetIpReputationHistoryRequestSchema>
export type TriggerBlacklistCheckRequest = z.infer<typeof TriggerBlacklistCheckRequestSchema>

export type ListDomainHealthRequest = z.infer<typeof ListDomainHealthRequestSchema>
export type GetDomainHealthRequest = z.infer<typeof GetDomainHealthRequestSchema>
export type GetDomainHealthHistoryRequest = z.infer<typeof GetDomainHealthHistoryRequestSchema>
export type TriggerDnsCheckRequest = z.infer<typeof TriggerDnsCheckRequestSchema>

export type ListWarmupOverviewRequest = z.infer<typeof ListWarmupOverviewRequestSchema>
export type GetWarmupStatsRequest = z.infer<typeof GetWarmupStatsRequestSchema>
export type GetWarmupHistoryRequest = z.infer<typeof GetWarmupHistoryRequestSchema>

export type ListDeliverabilityRequest = z.infer<typeof ListDeliverabilityRequestSchema>
export type GetProviderDeliverabilityRequest = z.infer<typeof GetProviderDeliverabilityRequestSchema>

export type ListAlertsRequest = z.infer<typeof ListAlertsRequestSchema>
export type AcknowledgeAlertRequest = z.infer<typeof AcknowledgeAlertRequestSchema>
export type DismissAlertRequest = z.infer<typeof DismissAlertRequestSchema>

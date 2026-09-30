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

export const GetDomainBurnRequestSchema = z.object({
  organizationId: z.string(),
  lookbackDays: z.coerce.number().int().min(1).max(90).default(14),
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
// Infrastructure RBL Monitor Request Schemas
// ==========================================

export const RblOrganizationRequestSchema = z.object({
  organizationId: z.string(),
})

export const RblTargetRequestSchema = z.object({
  organizationId: z.string(),
  target: z.string(),
})

export const RblEventsRequestSchema = z.object({
  organizationId: z.string(),
  limit: z.coerce.number().min(1).max(500).optional().default(50),
  event_type: z.enum(['listed', 'delisted']).optional(),
})

export const RblTargetCreateRequestSchema = z.object({
  organizationId: z.string(),
  value: z.string().min(1),
  type: z.enum(['ip', 'domain']),
  label: z.string().optional().nullable(),
  client_id: z.string().optional().nullable(),
  metadata: z.record(z.string(), z.unknown()).optional(),
})

export const RblDiscoverRequestSchema = z.object({
  organizationId: z.string(),
  domains: z.array(z.string().min(1)).min(1),
  client_id: z.string().optional().nullable(),
})

// A one-off audit of arbitrary domains, typically a client's, that are not in
// this organization's inventory. Nothing is stored; the result is the report.
export const DomainAuditRequestSchema = z.object({
  organizationId: z.string(),
  domains: z.array(z.string().trim().min(1).max(253)).min(1).max(40),
  preparedFor: z.string().trim().max(120).optional().nullable(),
  preparedBy: z.string().trim().max(120).optional().nullable(),
})

export const RblRunCheckRequestSchema = z.object({
  organizationId: z.string(),
  target: z.string().optional(),
})

export const RblInfrastructureCheckRequestSchema = z.object({
  organizationId: z.string(),
  target_type: z.enum(['ip', 'domain', 'all']).optional().default('all'),
})

export const RblDelistRequestSchema = z.object({
  organizationId: z.string(),
  target: z.string(),
  rbl: z.string(),
})

// ==========================================
// Type Exports
// ==========================================

export type ListIpReputationsRequest = z.infer<
  typeof ListIpReputationsRequestSchema
>
export type GetIpReputationRequest = z.infer<
  typeof GetIpReputationRequestSchema
>
export type GetIpReputationHistoryRequest = z.infer<
  typeof GetIpReputationHistoryRequestSchema
>
export type TriggerBlacklistCheckRequest = z.infer<
  typeof TriggerBlacklistCheckRequestSchema
>

export type ListDomainHealthRequest = z.infer<
  typeof ListDomainHealthRequestSchema
>
export type GetDomainBurnRequest = z.infer<
  typeof GetDomainBurnRequestSchema
>

export type GetDomainHealthRequest = z.infer<
  typeof GetDomainHealthRequestSchema
>
export type GetDomainHealthHistoryRequest = z.infer<
  typeof GetDomainHealthHistoryRequestSchema
>
export type TriggerDnsCheckRequest = z.infer<
  typeof TriggerDnsCheckRequestSchema
>

export type ListWarmupOverviewRequest = z.infer<
  typeof ListWarmupOverviewRequestSchema
>
export type GetWarmupStatsRequest = z.infer<typeof GetWarmupStatsRequestSchema>
export type GetWarmupHistoryRequest = z.infer<
  typeof GetWarmupHistoryRequestSchema
>

export type ListDeliverabilityRequest = z.infer<
  typeof ListDeliverabilityRequestSchema
>
export type GetProviderDeliverabilityRequest = z.infer<
  typeof GetProviderDeliverabilityRequestSchema
>

export type ListAlertsRequest = z.infer<typeof ListAlertsRequestSchema>
export type AcknowledgeAlertRequest = z.infer<
  typeof AcknowledgeAlertRequestSchema
>
export type DismissAlertRequest = z.infer<typeof DismissAlertRequestSchema>

export type RblOrganizationRequest = z.infer<
  typeof RblOrganizationRequestSchema
>
export type RblTargetRequest = z.infer<typeof RblTargetRequestSchema>
export type RblEventsRequest = z.infer<typeof RblEventsRequestSchema>
export type RblTargetCreateRequest = z.infer<
  typeof RblTargetCreateRequestSchema
>
export type RblDiscoverRequest = z.infer<typeof RblDiscoverRequestSchema>
export type RblRunCheckRequest = z.infer<typeof RblRunCheckRequestSchema>
export type RblInfrastructureCheckRequest = z.infer<
  typeof RblInfrastructureCheckRequestSchema
>
export type RblDelistRequest = z.infer<typeof RblDelistRequestSchema>
export type DomainAuditRequest = z.infer<typeof DomainAuditRequestSchema>

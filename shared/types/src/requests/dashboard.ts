import { z } from 'zod';

// ============================================
// Date Range
// ============================================

export const DateRangeSchema = z.object({
  start: z.string().datetime(),
  end: z.string().datetime(),
});

export type DateRange = z.infer<typeof DateRangeSchema>;

export const DatePresetSchema = z.enum(['today', '7d', '30d', '90d', 'custom']);
export type DatePreset = z.infer<typeof DatePresetSchema>;

// ============================================
// Request Schemas
// ============================================

export const GetDashboardOverviewRequestSchema = z.object({
  organizationId: z.string(),
  start: z.string(),
  end: z.string(),
  comparePrevious: z.coerce.boolean().optional().default(false),
});

export type GetDashboardOverviewRequest = z.infer<typeof GetDashboardOverviewRequestSchema>;

export const GetDashboardTimelineRequestSchema = z.object({
  organizationId: z.string(),
  start: z.string(),
  end: z.string(),
  granularity: z.enum(['hour', 'day', 'week']).optional().default('day'),
});

export type GetDashboardTimelineRequest = z.infer<typeof GetDashboardTimelineRequestSchema>;

export const GetDashboardCampaignsRequestSchema = z.object({
  organizationId: z.string(),
  start: z.string(),
  end: z.string(),
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(50).optional().default(10),
});

export type GetDashboardCampaignsRequest = z.infer<typeof GetDashboardCampaignsRequestSchema>;

export const GetDashboardInfrastructureRequestSchema = z.object({
  organizationId: z.string(),
});

export type GetDashboardInfrastructureRequest = z.infer<typeof GetDashboardInfrastructureRequestSchema>;

export const ExportDashboardRequestSchema = z.object({
  organizationId: z.string(),
  start: z.string(),
  end: z.string(),
  format: z.enum(['csv', 'json']).optional().default('csv'),
});

export type ExportDashboardRequest = z.infer<typeof ExportDashboardRequestSchema>;

// ============================================
// Response Types
// ============================================

export type ChangeDirection = 'up' | 'down' | 'flat';

export interface MetricValue {
  current: number;
  previous?: number;
  change?: number;
  changeDirection?: ChangeDirection;
}

export interface DashboardMetrics {
  period: DateRange;
  previousPeriod?: DateRange;

  sent: MetricValue;
  delivered: MetricValue;
  opened: MetricValue;
  clicked: MetricValue;
  replied: MetricValue;
  bounced: MetricValue;
  unsubscribed: MetricValue;

  deliveryRate: MetricValue;
  openRate: MetricValue;
  clickRate: MetricValue;
  replyRate: MetricValue;
  bounceRate: MetricValue;
}

export interface TimeSeriesPoint {
  date: string;
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  replied: number;
  bounced: number;
}

export interface CampaignSummary {
  id: string;
  name: string;
  status: string;
  sent: number;
  delivered: number;
  openRate: number;
  clickRate: number;
  replyRate: number;
  bounceRate: number;
}

export type ServerStatus = 'healthy' | 'degraded' | 'offline';
export type IpStatus = 'clean' | 'warning' | 'blacklisted';
export type InboxStatus = 'active' | 'warming' | 'paused';

export interface ServerHealthSummary {
  id: string;
  name: string;
  status: ServerStatus;
  domainCount: number;
  inboxCount: number;
}

export interface IpHealthSummary {
  id: string;
  address: string;
  status: IpStatus;
  reputationScore: number;
  blacklistCount: number;
}

export interface InboxHealthSummary {
  id: string;
  email: string;
  status: InboxStatus;
  warmupProgress?: number;
  sentToday: number;
  dailyLimit: number;
}

export interface InfrastructureHealth {
  servers: ServerHealthSummary[];
  ips: IpHealthSummary[];
  inboxes: InboxHealthSummary[];
  summary: {
    totalServers: number;
    healthyServers: number;
    totalIps: number;
    cleanIps: number;
    warningIps: number;
    blacklistedIps: number;
    totalInboxes: number;
    activeInboxes: number;
    warmingInboxes: number;
  };
}

export interface DashboardOverviewResponse {
  metrics: DashboardMetrics;
}

export interface DashboardTimelineResponse {
  data: TimeSeriesPoint[];
  granularity: 'hour' | 'day' | 'week';
}

export interface DashboardCampaignsResponse {
  campaigns: CampaignSummary[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
}

export interface DashboardInfrastructureResponse {
  infrastructure: InfrastructureHealth;
}

export interface DashboardExportResponse {
  data: string;
  filename: string;
  contentType: string;
}

import {
  getEmailStats,
  getTimeSeriesData,
  getCampaignStatsPaginated,
  getTotalCampaignCount,
  getServerHealth,
  getIpHealth,
  getInboxHealth,
} from '@/repositories/dashboard.repository'
import {
  DashboardMetrics,
  MetricValue,
  ChangeDirection,
  TimeSeriesPoint,
  CampaignSummary,
  InfrastructureHealth,
  DashboardOverviewResponse,
  DashboardTimelineResponse,
  DashboardCampaignsResponse,
  DashboardInfrastructureResponse,
  IpHealthSummary,
} from '@shared/types/src'
import logger from '@/lib/logger'
import * as rblMonitorService from '@/services/rbl-monitor.service'

interface DateRange {
  start: Date
  end: Date
}

const calculateChange = (
  current: number,
  previous?: number,
): number | undefined => {
  if (previous === undefined || previous === 0) return undefined
  return ((current - previous) / previous) * 100
}

const getChangeDirection = (
  current: number,
  previous?: number,
): ChangeDirection | undefined => {
  if (previous === undefined) return undefined
  if (current > previous) return 'up'
  if (current < previous) return 'down'
  return 'flat'
}

const createMetricValue = (
  current: number,
  previous?: number,
): MetricValue => ({
  current,
  previous,
  change: calculateChange(current, previous),
  changeDirection: getChangeDirection(current, previous),
})

const calculateRate = (numerator: number, denominator: number): number => {
  if (denominator === 0) return 0
  return (numerator / denominator) * 100
}

const getPreviousPeriod = (dateRange: DateRange): DateRange => {
  const duration = dateRange.end.getTime() - dateRange.start.getTime()
  return {
    start: new Date(dateRange.start.getTime() - duration),
    end: new Date(dateRange.start.getTime() - 1),
  }
}

export const getOverview = async (
  organizationId: string,
  start: string,
  end: string,
  comparePrevious: boolean,
): Promise<DashboardOverviewResponse> => {
  const dateRange: DateRange = {
    start: new Date(start),
    end: new Date(end),
  }

  const currentStats = await getEmailStats(organizationId, dateRange)

  let previousStats
  let previousPeriod
  if (comparePrevious) {
    previousPeriod = getPreviousPeriod(dateRange)
    previousStats = await getEmailStats(organizationId, previousPeriod)
  }

  const currentDeliveryRate = calculateRate(
    currentStats.delivered,
    currentStats.sent,
  )
  const currentOpenRate = calculateRate(
    currentStats.opened,
    currentStats.delivered,
  )
  const currentClickRate = calculateRate(
    currentStats.clicked,
    currentStats.delivered,
  )
  const currentReplyRate = calculateRate(
    currentStats.replied,
    currentStats.delivered,
  )
  const currentBounceRate = calculateRate(
    currentStats.bounced,
    currentStats.sent,
  )

  let previousDeliveryRate,
    previousOpenRate,
    previousClickRate,
    previousReplyRate,
    previousBounceRate
  if (previousStats) {
    previousDeliveryRate = calculateRate(
      previousStats.delivered,
      previousStats.sent,
    )
    previousOpenRate = calculateRate(
      previousStats.opened,
      previousStats.delivered,
    )
    previousClickRate = calculateRate(
      previousStats.clicked,
      previousStats.delivered,
    )
    previousReplyRate = calculateRate(
      previousStats.replied,
      previousStats.delivered,
    )
    previousBounceRate = calculateRate(
      previousStats.bounced,
      previousStats.sent,
    )
  }

  const metrics: DashboardMetrics = {
    period: {
      start: dateRange.start.toISOString(),
      end: dateRange.end.toISOString(),
    },
    previousPeriod: previousPeriod
      ? {
          start: previousPeriod.start.toISOString(),
          end: previousPeriod.end.toISOString(),
        }
      : undefined,

    sent: createMetricValue(currentStats.sent, previousStats?.sent),
    delivered: createMetricValue(
      currentStats.delivered,
      previousStats?.delivered,
    ),
    opened: createMetricValue(currentStats.opened, previousStats?.opened),
    clicked: createMetricValue(currentStats.clicked, previousStats?.clicked),
    replied: createMetricValue(currentStats.replied, previousStats?.replied),
    bounced: createMetricValue(currentStats.bounced, previousStats?.bounced),
    unsubscribed: createMetricValue(0, 0),

    deliveryRate: createMetricValue(currentDeliveryRate, previousDeliveryRate),
    openRate: createMetricValue(currentOpenRate, previousOpenRate),
    clickRate: createMetricValue(currentClickRate, previousClickRate),
    replyRate: createMetricValue(currentReplyRate, previousReplyRate),
    bounceRate: createMetricValue(currentBounceRate, previousBounceRate),
  }

  return { metrics }
}

export const getTimeline = async (
  organizationId: string,
  start: string,
  end: string,
  granularity: 'hour' | 'day' | 'week',
): Promise<DashboardTimelineResponse> => {
  const dateRange: DateRange = {
    start: new Date(start),
    end: new Date(end),
  }

  const timeSeriesData = await getTimeSeriesData(
    organizationId,
    dateRange,
    granularity,
  )

  const data: TimeSeriesPoint[] = timeSeriesData.map((row) => ({
    date: row.date.toISOString(),
    sent: row.sent,
    delivered: row.delivered,
    opened: row.opened,
    clicked: row.clicked,
    replied: row.replied,
    bounced: row.bounced,
  }))

  return { data, granularity }
}

export const getCampaigns = async (
  organizationId: string,
  start: string,
  end: string,
  page: number,
  limit: number,
): Promise<DashboardCampaignsResponse> => {
  const dateRange: DateRange = {
    start: new Date(start),
    end: new Date(end),
  }

  const [campaignStats, total] = await Promise.all([
    getCampaignStatsPaginated(organizationId, dateRange, page, limit),
    getTotalCampaignCount(organizationId, dateRange),
  ])

  const campaigns: CampaignSummary[] = campaignStats.map((stats) => ({
    id: stats.campaignId,
    name: `Campaign ${stats.campaignId.slice(0, 8)}`,
    status: 'active',
    sent: stats.sent,
    delivered: stats.delivered,
    openRate: calculateRate(stats.opened, stats.delivered),
    clickRate: calculateRate(stats.clicked, stats.delivered),
    replyRate: calculateRate(stats.replied, stats.delivered),
    bounceRate: calculateRate(stats.bounced, stats.sent),
  }))

  const totalPages = Math.ceil(total / limit)

  return {
    campaigns,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
  }
}

const applyRblIpHealth = async (
  organizationId: string,
  ips: IpHealthSummary[],
): Promise<IpHealthSummary[]> => {
  const status = await rblMonitorService.getStatus(organizationId)

  if (status.monitor_error || (status.summary.ip_rbls_total ?? 0) <= 0) {
    return ips
  }

  const byAddress = new Map(
    status.targets.map((target) => [target.value, target]),
  )

  return ips.map((ip) => {
    const rblTarget = byAddress.get(ip.address)

    if (!rblTarget || !rblTarget.last_checked) {
      return ip
    }

    const blacklistCount = rblTarget.listed_count
    const mappedStatus =
      blacklistCount > 0
        ? 'blacklisted'
        : rblTarget.error_count > 0
          ? 'warning'
          : 'clean'

    return {
      ...ip,
      status: mappedStatus,
      blacklistCount,
      reputationScore:
        blacklistCount > 0
          ? Math.min(ip.reputationScore, 60)
          : ip.reputationScore,
    }
  })
}

export const getInfrastructure = async (
  organizationId: string,
): Promise<DashboardInfrastructureResponse> => {
  const [serversResult, ipsResult, inboxesResult] = await Promise.allSettled([
    getServerHealth(organizationId),
    getIpHealth(organizationId),
    getInboxHealth(organizationId),
  ])

  const servers =
    serversResult.status === 'fulfilled'
      ? serversResult.value
      : (logger.error(
          {
            error: serversResult.reason,
            organizationId,
            section: 'servers',
          },
          'Failed to load dashboard infrastructure servers',
        ),
        [])

  const repositoryIps =
    ipsResult.status === 'fulfilled'
      ? ipsResult.value
      : (logger.error(
          {
            error: ipsResult.reason,
            organizationId,
            section: 'ips',
          },
          'Failed to load dashboard infrastructure IPs',
        ),
        [])

  const ips = await applyRblIpHealth(organizationId, repositoryIps).catch(
    (error) => (
      logger.error(
        { error, organizationId, section: 'ips' },
        'Failed to apply RBL dashboard IP health',
      ),
      repositoryIps
    ),
  )

  const inboxes =
    inboxesResult.status === 'fulfilled'
      ? inboxesResult.value
      : (logger.error(
          {
            error: inboxesResult.reason,
            organizationId,
            section: 'inboxes',
          },
          'Failed to load dashboard infrastructure inboxes',
        ),
        [])

  const infrastructure: InfrastructureHealth = {
    servers,
    ips,
    inboxes,
    summary: {
      totalServers: servers.length,
      healthyServers: servers.filter((s) => s.status === 'healthy').length,
      totalIps: ips.length,
      cleanIps: ips.filter((ip) => ip.status === 'clean').length,
      warningIps: ips.filter((ip) => ip.status === 'warning').length,
      blacklistedIps: ips.filter((ip) => ip.status === 'blacklisted').length,
      totalInboxes: inboxes.length,
      activeInboxes: inboxes.filter((i) => i.status === 'active').length,
      warmingInboxes: inboxes.filter((i) => i.status === 'warming').length,
    },
  }

  return { infrastructure }
}

export const exportDashboard = async (
  organizationId: string,
  start: string,
  end: string,
  format: 'csv' | 'json',
): Promise<{ data: string; filename: string; contentType: string }> => {
  const [overview, timeline] = await Promise.all([
    getOverview(organizationId, start, end, false),
    getTimeline(organizationId, start, end, 'day'),
  ])

  const startDate = new Date(start).toISOString().split('T')[0]
  const endDate = new Date(end).toISOString().split('T')[0]

  if (format === 'json') {
    return {
      data: JSON.stringify(
        { overview: overview.metrics, timeline: timeline.data },
        null,
        2,
      ),
      filename: `dashboard-export-${startDate}-to-${endDate}.json`,
      contentType: 'application/json',
    }
  }

  const csvHeaders = [
    'Date',
    'Sent',
    'Delivered',
    'Opened',
    'Clicked',
    'Replied',
    'Bounced',
  ]
  const csvRows = timeline.data.map((point) =>
    [
      point.date.split('T')[0],
      point.sent,
      point.delivered,
      point.opened,
      point.clicked,
      point.replied,
      point.bounced,
    ].join(','),
  )

  const summaryRows = [
    '',
    'Summary',
    `Total Sent,${overview.metrics.sent.current}`,
    `Total Delivered,${overview.metrics.delivered.current}`,
    `Open Rate,${overview.metrics.openRate.current.toFixed(2)}%`,
    `Click Rate,${overview.metrics.clickRate.current.toFixed(2)}%`,
    `Reply Rate,${overview.metrics.replyRate.current.toFixed(2)}%`,
    `Bounce Rate,${overview.metrics.bounceRate.current.toFixed(2)}%`,
  ]

  const csvContent = [csvHeaders.join(','), ...csvRows, ...summaryRows].join(
    '\n',
  )

  return {
    data: csvContent,
    filename: `dashboard-export-${startDate}-to-${endDate}.csv`,
    contentType: 'text/csv',
  }
}

import { AuthRequestHandler } from '@/types/handlers'
import {
  GetDashboardOverviewRequest,
  GetDashboardTimelineRequest,
  GetDashboardCampaignsRequest,
  GetDashboardInfrastructureRequest,
  ExportDashboardRequest,
} from '@shared/types/src'
import * as dashboardService from '@/services/dashboard.service'

export const getOverviewController: AuthRequestHandler<
  GetDashboardOverviewRequest
> = async (req, res) => {
  const { organizationId, start, end, comparePrevious } = req.validated
  const result = await dashboardService.getOverview(
    organizationId,
    start,
    end,
    comparePrevious,
  )
  return res.json(result)
}

export const getTimelineController: AuthRequestHandler<
  GetDashboardTimelineRequest
> = async (req, res) => {
  const { organizationId, start, end, granularity } = req.validated
  const result = await dashboardService.getTimeline(
    organizationId,
    start,
    end,
    granularity,
  )
  return res.json(result)
}

export const getCampaignsController: AuthRequestHandler<
  GetDashboardCampaignsRequest
> = async (req, res) => {
  const { organizationId, start, end, page, limit } = req.validated
  const result = await dashboardService.getCampaigns(
    organizationId,
    start,
    end,
    page,
    limit,
  )
  return res.json(result)
}

export const getInfrastructureController: AuthRequestHandler<
  GetDashboardInfrastructureRequest
> = async (req, res) => {
  const { organizationId } = req.validated
  const result = await dashboardService.getInfrastructure(organizationId)
  return res.json(result)
}

export const exportDashboardController: AuthRequestHandler<
  ExportDashboardRequest
> = async (req, res) => {
  const { organizationId, start, end, format } = req.validated
  const result = await dashboardService.exportDashboard(
    organizationId,
    start,
    end,
    format,
  )

  res.setHeader('Content-Type', result.contentType)
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${result.filename}"`,
  )
  return res.send(result.data)
}

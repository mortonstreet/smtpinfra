import { AuthRequestHandler } from '@/types/handlers'
import * as rblMonitorService from '@/services/rbl-monitor.service'
import {
  RblDelistRequest,
  RblDiscoverRequest,
  RblEventsRequest,
  RblInfrastructureCheckRequest,
  RblOrganizationRequest,
  RblRunCheckRequest,
  RblTargetCreateRequest,
  RblTargetRequest,
} from '@shared/types/src'

export const getStatus: AuthRequestHandler<RblOrganizationRequest> = async (
  req,
  res,
) => {
  const { organizationId } = req.validated
  const result = await rblMonitorService.getStatus(organizationId)
  return res.json({ data: result })
}

export const getTargetStatus: AuthRequestHandler<RblTargetRequest> = async (
  req,
  res,
) => {
  const { organizationId, target } = req.validated
  const result = await rblMonitorService.getTargetStatus(organizationId, target)
  return res.json({ data: result })
}

export const getEvents: AuthRequestHandler<RblEventsRequest> = async (
  req,
  res,
) => {
  const { organizationId, limit, event_type } = req.validated
  const result = await rblMonitorService.getEvents(organizationId, {
    limit,
    event_type,
  })
  return res.json({ data: result })
}

export const getTargets: AuthRequestHandler<RblOrganizationRequest> = async (
  req,
  res,
) => {
  const { organizationId } = req.validated
  const result = await rblMonitorService.getTargets(organizationId)
  return res.json({ data: result })
}

export const addTarget: AuthRequestHandler<RblTargetCreateRequest> = async (
  req,
  res,
) => {
  const { organizationId, value, type, label, client_id, metadata } =
    req.validated
  const result = await rblMonitorService.addTarget(organizationId, {
    value,
    type,
    label,
    client_id,
    metadata,
  })
  return res.status(201).json({ data: result })
}

export const removeTarget: AuthRequestHandler<RblTargetRequest> = async (
  req,
  res,
) => {
  const { organizationId, target } = req.validated
  await rblMonitorService.removeTarget(organizationId, target)
  return res.json({ success: true })
}

export const discover: AuthRequestHandler<RblDiscoverRequest> = async (
  req,
  res,
) => {
  const { organizationId, domains, client_id } = req.validated
  const result = await rblMonitorService.discover(organizationId, {
    domains,
    client_id,
  })
  return res.json({ data: result })
}

export const runCheck: AuthRequestHandler<RblRunCheckRequest> = async (
  req,
  res,
) => {
  const { organizationId, target } = req.validated
  const result = await rblMonitorService.runCheck(organizationId, target)
  return res.json({ data: result })
}

export const checkInfrastructure: AuthRequestHandler<
  RblInfrastructureCheckRequest
> = async (req, res) => {
  const { organizationId, target_type } = req.validated
  const result = await rblMonitorService.checkInfrastructure(
    organizationId,
    target_type,
  )
  return res.json({ data: result })
}

export const getDelistUrl: AuthRequestHandler<RblDelistRequest> = async (
  req,
  res,
) => {
  const { target, rbl } = req.validated
  const result = await rblMonitorService.getDelistUrl(target, rbl)
  return res.json({ data: result })
}

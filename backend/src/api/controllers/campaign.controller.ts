import { AuthRequestHandler } from '@/types/handlers'
import * as campaignService from '@/services/campaign.service'
import {
  GetCampaignsRequest,
  GetCampaignRequest,
  CreateCampaignRequest,
  UpdateCampaignRequest,
  DeleteCampaignRequest,
  DuplicateCampaignRequest,
  StartCampaignRequest,
  PauseCampaignRequest,
  ResumeCampaignRequest,
  StopCampaignRequest,
  GetSequencesRequest,
  SaveSequencesRequest,
  DeleteSequenceRequest,
  AddVariantRequest,
  UpdateVariantRequest,
  DeleteVariantRequest,
  GetCampaignInboxesRequest,
  AssignInboxesRequest,
  RemoveInboxRequest,
  UpdateScheduleRequest,
  UpdateSettingsRequest,
  AssignListRequest,
  GetCampaignLeadsRequest,
  PauseLeadRequest,
  ResumeLeadRequest,
  GetCampaignStatsRequest,
  GetSequenceStatsRequest,
  GetVariantStatsRequest,
  GetTimelineStatsRequest,
  SpintaxPreviewRequest,
  SpintaxValidateRequest,
} from '@shared/types/src'

// =====================
// Campaign CRUD
// =====================

export const getCampaigns: AuthRequestHandler<GetCampaignsRequest> = async (
  req,
  res,
) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const { page, limit, status, search, sortOrder, sortBy } = req.validated
  const result = await campaignService.listCampaigns(organizationId, {
    page,
    limit,
    status,
    search,
    sortOrder,
    sortBy,
  })
  res.json(result)
}

export const getCampaign: AuthRequestHandler<GetCampaignRequest> = async (
  req,
  res,
) => {
  const { campaignId } = req.validated
  const campaign = await campaignService.getCampaign(campaignId)

  if (!campaign) {
    return res.status(404).json({ error: 'Campaign not found' })
  }

  res.json(campaign)
}

export const createCampaign: AuthRequestHandler<CreateCampaignRequest> = async (
  req,
  res,
) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const { name } = req.validated
  const campaign = await campaignService.createCampaign(organizationId, name)
  res.status(201).json(campaign)
}

export const updateCampaign: AuthRequestHandler<UpdateCampaignRequest> = async (
  req,
  res,
) => {
  const { campaignId, name, listId } = req.validated
  const campaign = await campaignService.updateCampaign(campaignId, {
    name,
    listId,
  })

  if (!campaign) {
    return res.status(404).json({ error: 'Campaign not found' })
  }

  res.json(campaign)
}

export const deleteCampaign: AuthRequestHandler<DeleteCampaignRequest> = async (
  req,
  res,
) => {
  const { campaignId } = req.validated
  await campaignService.deleteCampaign(campaignId)
  res.status(204).send()
}

export const duplicateCampaign: AuthRequestHandler<
  DuplicateCampaignRequest
> = async (req, res) => {
  const { campaignId, name } = req.validated
  const campaign = await campaignService.duplicateCampaign(campaignId, name)

  if (!campaign) {
    return res.status(404).json({ error: 'Campaign not found' })
  }

  res.status(201).json(campaign)
}

// =====================
// Campaign Status
// =====================

export const startCampaign: AuthRequestHandler<StartCampaignRequest> = async (
  req,
  res,
) => {
  const { campaignId } = req.validated
  try {
    const campaign = await campaignService.startCampaign(campaignId)
    if (!campaign) {
      return res.status(404).json({ error: 'Campaign not found' })
    }
    res.json(campaign)
  } catch (error) {
    res.status(400).json({ error: (error as Error).message })
  }
}

export const pauseCampaign: AuthRequestHandler<PauseCampaignRequest> = async (
  req,
  res,
) => {
  const { campaignId } = req.validated
  try {
    const campaign = await campaignService.pauseCampaign(campaignId)
    if (!campaign) {
      return res.status(404).json({ error: 'Campaign not found' })
    }
    res.json(campaign)
  } catch (error) {
    res.status(400).json({ error: (error as Error).message })
  }
}

export const resumeCampaign: AuthRequestHandler<ResumeCampaignRequest> = async (
  req,
  res,
) => {
  const { campaignId } = req.validated
  try {
    const campaign = await campaignService.resumeCampaign(campaignId)
    if (!campaign) {
      return res.status(404).json({ error: 'Campaign not found' })
    }
    res.json(campaign)
  } catch (error) {
    res.status(400).json({ error: (error as Error).message })
  }
}

export const stopCampaign: AuthRequestHandler<StopCampaignRequest> = async (
  req,
  res,
) => {
  const { campaignId } = req.validated
  try {
    const campaign = await campaignService.stopCampaign(campaignId)
    if (!campaign) {
      return res.status(404).json({ error: 'Campaign not found' })
    }
    res.json(campaign)
  } catch (error) {
    res.status(400).json({ error: (error as Error).message })
  }
}

// =====================
// Sequences
// =====================

export const getSequences: AuthRequestHandler<GetSequencesRequest> = async (
  req,
  res,
) => {
  const { campaignId } = req.validated
  const sequences = await campaignService.getSequences(campaignId)
  res.json(sequences)
}

export const saveSequences: AuthRequestHandler<SaveSequencesRequest> = async (
  req,
  res,
) => {
  const { campaignId, sequences } = req.validated
  const result = await campaignService.saveSequences(campaignId, sequences)
  res.json(result)
}

export const deleteSequence: AuthRequestHandler<DeleteSequenceRequest> = async (
  req,
  res,
) => {
  const { campaignId, sequenceId } = req.validated
  try {
    await campaignService.deleteSequence(campaignId, sequenceId)
    res.status(204).send()
  } catch (error) {
    res.status(404).json({ error: (error as Error).message })
  }
}

// =====================
// Campaign Inboxes
// =====================

export const getCampaignInboxes: AuthRequestHandler<
  GetCampaignInboxesRequest & { organizationId: string }
> = async (req, res) => {
  const { campaignId, organizationId } = req.validated
  const inboxes = await campaignService.getCampaignInboxes(
    campaignId,
    organizationId,
  )
  res.json(inboxes)
}

export const assignInboxes: AuthRequestHandler<AssignInboxesRequest> = async (
  req,
  res,
) => {
  const { campaignId, inboxIds } = req.validated
  await campaignService.assignInboxes(campaignId, inboxIds)
  res.status(201).json({ success: true })
}

export const removeInbox: AuthRequestHandler<RemoveInboxRequest> = async (
  req,
  res,
) => {
  const { campaignId, inboxId } = req.validated
  await campaignService.removeInbox(campaignId, inboxId)
  res.status(204).send()
}

// =====================
// Schedule & Settings
// =====================

export const updateSchedule: AuthRequestHandler<UpdateScheduleRequest> = async (
  req,
  res,
) => {
  const { campaignId, schedule } = req.validated
  const campaign = await campaignService.updateSchedule(campaignId, schedule)

  if (!campaign) {
    return res.status(404).json({ error: 'Campaign not found' })
  }

  res.json(campaign)
}

export const updateSettings: AuthRequestHandler<UpdateSettingsRequest> = async (
  req,
  res,
) => {
  const { campaignId, settings } = req.validated
  const campaign = await campaignService.updateSettings(campaignId, settings)

  if (!campaign) {
    return res.status(404).json({ error: 'Campaign not found' })
  }

  res.json(campaign)
}

export const assignList: AuthRequestHandler<AssignListRequest> = async (
  req,
  res,
) => {
  const { campaignId, listId } = req.validated
  const campaign = await campaignService.assignList(campaignId, listId)

  if (!campaign) {
    return res.status(404).json({ error: 'Campaign not found' })
  }

  res.json(campaign)
}

// =====================
// Campaign Leads
// =====================

export const getCampaignLeads: AuthRequestHandler<
  GetCampaignLeadsRequest
> = async (req, res) => {
  const {
    campaignId,
    page,
    limit,
    status,
    sortOrder = 'desc',
    sortBy,
  } = req.validated
  const result = await campaignService.getCampaignLeads(campaignId, {
    page,
    limit,
    status,
    sortOrder,
    sortBy,
  })
  res.json(result)
}

export const pauseLead: AuthRequestHandler<PauseLeadRequest> = async (
  req,
  res,
) => {
  const { campaignId, leadId } = req.validated
  await campaignService.pauseLead(campaignId, leadId)
  res.json({ success: true })
}

export const resumeLead: AuthRequestHandler<ResumeLeadRequest> = async (
  req,
  res,
) => {
  const { campaignId, leadId } = req.validated
  try {
    await campaignService.resumeLead(campaignId, leadId)
    res.json({ success: true })
  } catch (error) {
    res.status(404).json({ error: (error as Error).message })
  }
}

// =====================
// Analytics
// =====================

export const getCampaignStats: AuthRequestHandler<
  GetCampaignStatsRequest
> = async (req, res) => {
  const { campaignId } = req.validated
  const stats = await campaignService.getCampaignStats(campaignId)
  res.json(stats)
}

export const getSequenceStats: AuthRequestHandler<
  GetSequenceStatsRequest
> = async (req, res) => {
  const { campaignId } = req.validated
  const stats = await campaignService.getSequenceStats(campaignId)
  res.json(stats)
}

export const getVariantStats: AuthRequestHandler<
  GetVariantStatsRequest
> = async (req, res) => {
  const { campaignId } = req.validated
  const stats = await campaignService.getVariantStats(campaignId)
  res.json(stats)
}

export const getTimelineStats: AuthRequestHandler<
  GetTimelineStatsRequest
> = async (req, res) => {
  const { campaignId, startDate, endDate, interval } = req.validated
  const stats = await campaignService.getTimelineStats(
    campaignId,
    startDate ? new Date(startDate) : undefined,
    endDate ? new Date(endDate) : undefined,
    interval,
  )
  res.json(stats)
}

// =====================
// Spintax
// =====================

export const previewSpintax: AuthRequestHandler<SpintaxPreviewRequest> = async (
  req,
  res,
) => {
  const { subject, body, sampleData } = req.validated
  const preview = campaignService.previewSpintax(
    subject,
    body,
    sampleData as Record<string, string> | undefined,
  )
  res.json(preview)
}

export const validateSpintax: AuthRequestHandler<
  SpintaxValidateRequest
> = async (req, res) => {
  const { text } = req.validated
  const result = campaignService.validateSpintax(text)
  res.json(result)
}

// =====================
// Campaign Validation
// =====================

export const getCampaignValidation: AuthRequestHandler<
  GetCampaignRequest
> = async (req, res) => {
  const { campaignId } = req.validated
  const validation = await campaignService.validateCampaign(campaignId)
  res.json(validation)
}

// =====================
// Campaign Import
// =====================

interface ImportLeadsRequest {
  fileName: string
  fileContent: string
  columnMapping: Record<string, string>
  importSettings: {
    skipDuplicatesWithinList?: boolean
    skipDuplicatesGlobally?: boolean
    skipBlockedEmails?: boolean
    skipUnsubscribedEmails?: boolean
  }
}

export const importLeadsForCampaign: AuthRequestHandler<{
  params: { campaignId: string }
  body: ImportLeadsRequest
}> = async (req, res) => {
  const campaignId = req.params.campaignId
  const organizationId = req.session.activeOrganizationId

  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const body = req.body as ImportLeadsRequest

  try {
    const result = await campaignService.importLeadsForCampaign(
      campaignId,
      organizationId,
      body.fileName,
      body.fileContent,
      body.columnMapping,
      body.importSettings,
    )
    res.json(result)
  } catch (error) {
    res.status(400).json({ error: (error as Error).message })
  }
}

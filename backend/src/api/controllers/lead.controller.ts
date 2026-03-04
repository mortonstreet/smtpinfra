import { AuthRequestHandler } from '@/types/handlers'
import * as leadService from '@/services/lead.service'
import * as csvImportService from '@/services/csvimport.service'
import { LeadStatus } from '@shared/db/src/types'

interface PaginationQuery {
  page?: string
  limit?: string
}

interface LeadParams {
  leadId: string
}

interface ListLeadsQuery extends PaginationQuery {
  listId?: string
  status?: string
  tags?: string
  search?: string
}

interface CreateLeadBody {
  listId: string
  email: string
  firstName?: string
  lastName?: string
  company?: string
  phone?: string
  website?: string
  location?: string
  customFields?: Record<string, string>
  tags?: string[]
  source?: string
}

interface UpdateLeadBody {
  firstName?: string
  lastName?: string
  company?: string
  phone?: string
  website?: string
  location?: string
  customFields?: Record<string, string>
  tags?: string[]
  status?: LeadStatus
}

interface BulkActionBody {
  ids: string[]
  action: 'delete' | 'move' | 'tag'
  targetListId?: string
  tags?: string[]
}

interface TagsBody {
  tags: string[]
}

export const getLeads: AuthRequestHandler<{ query: ListLeadsQuery }> = async (
  req,
  res,
) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const page = parseInt(String(req.query.page || '1'), 10)
  const limit = parseInt(String(req.query.limit || '50'), 10)

  const filter: any = {}
  if (req.query.listId) filter.listId = String(req.query.listId)
  if (req.query.status)
    filter.status = String(req.query.status).split(',') as LeadStatus[]
  if (req.query.tags) filter.tags = String(req.query.tags).split(',')
  if (req.query.search) filter.search = String(req.query.search)

  const result = await leadService.getAll(organizationId, filter, {
    page,
    limit,
    offset: (page - 1) * limit,
  })

  res.json({
    data: result.leads,
    pagination: {
      page,
      limit,
      total: result.total,
      totalPages: Math.ceil(result.total / limit),
    },
  })
}

export const getLead: AuthRequestHandler<{ params: LeadParams }> = async (
  req,
  res,
) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const lead = await leadService.getById(req.params.leadId, organizationId)

  if (!lead) {
    return res.status(404).json({ error: 'Lead not found' })
  }

  res.json({ data: lead })
}

export const getLeadWithActivity: AuthRequestHandler<{
  params: LeadParams
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  try {
    const result = await leadService.getLeadWithActivity(
      req.params.leadId,
      organizationId,
    )
    res.json({ data: result })
  } catch (e) {
    return res.status(404).json({ error: 'Lead not found' })
  }
}

export const createLead: AuthRequestHandler<{ body: CreateLeadBody }> = async (
  req,
  res,
) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const { listId, email, ...rest } = req.body

  if (!listId || !email) {
    return res.status(400).json({ error: 'listId and email are required' })
  }

  try {
    const lead = await leadService.create({
      organizationId,
      listId,
      email,
      ...rest,
    })

    res.status(201).json({ data: lead })
  } catch (e: any) {
    return res.status(400).json({ error: e.message })
  }
}

export const updateLead: AuthRequestHandler<{
  params: LeadParams
  body: UpdateLeadBody
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  try {
    const lead = await leadService.update(
      req.params.leadId,
      organizationId,
      req.body,
    )
    res.json({ data: lead })
  } catch (e) {
    return res.status(404).json({ error: 'Lead not found' })
  }
}

export const deleteLead: AuthRequestHandler<{ params: LeadParams }> = async (
  req,
  res,
) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  try {
    await leadService.deleteLead(req.params.leadId, organizationId)
    res.status(204).send()
  } catch (e) {
    return res.status(404).json({ error: 'Lead not found' })
  }
}

export const addTags: AuthRequestHandler<{
  params: LeadParams
  body: TagsBody
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const { tags } = req.body
  if (!tags || !Array.isArray(tags)) {
    return res.status(400).json({ error: 'tags array is required' })
  }

  try {
    const lead = await leadService.addTags(
      req.params.leadId,
      organizationId,
      tags,
    )
    res.json({ data: lead })
  } catch (e) {
    return res.status(404).json({ error: 'Lead not found' })
  }
}

export const removeTags: AuthRequestHandler<{
  params: LeadParams
  body: TagsBody
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const { tags } = req.body
  if (!tags || !Array.isArray(tags)) {
    return res.status(400).json({ error: 'tags array is required' })
  }

  try {
    const lead = await leadService.removeTags(
      req.params.leadId,
      organizationId,
      tags,
    )
    res.json({ data: lead })
  } catch (e) {
    return res.status(404).json({ error: 'Lead not found' })
  }
}

export const bulkAction: AuthRequestHandler<{ body: BulkActionBody }> = async (
  req,
  res,
) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const { ids, action, targetListId, tags } = req.body

  if (!ids || !Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'ids array is required' })
  }

  let result

  switch (action) {
    case 'delete':
      result = await leadService.bulkDelete(ids, organizationId)
      break
    case 'move':
      if (!targetListId) {
        return res
          .status(400)
          .json({ error: 'targetListId is required for move action' })
      }
      result = await leadService.bulkMove(ids, organizationId, targetListId)
      break
    case 'tag':
      if (!tags || !Array.isArray(tags)) {
        return res
          .status(400)
          .json({ error: 'tags array is required for tag action' })
      }
      result = await leadService.bulkAddTags(ids, organizationId, tags)
      break
    default:
      return res.status(400).json({ error: 'Invalid action' })
  }

  res.json({ data: result })
}

export const searchByEmail: AuthRequestHandler<{
  query: { email: string }
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const email = req.query.email as string | undefined
  if (!email) {
    return res.status(400).json({ error: 'email query parameter is required' })
  }

  const leads = await leadService.searchByEmail(String(email), organizationId)
  res.json({ data: leads })
}

export const getAllTags: AuthRequestHandler<{}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const tags = await leadService.getAllTags(organizationId)
  res.json({ data: tags })
}

export const blockLead: AuthRequestHandler<{
  params: LeadParams
  body: { reason?: string }
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  try {
    await leadService.blockLead(
      req.params.leadId,
      organizationId,
      req.body.reason,
    )
    res.status(204).send()
  } catch (e) {
    return res.status(404).json({ error: 'Lead not found' })
  }
}

export const unsubscribeLead: AuthRequestHandler<{
  params: LeadParams
  body: { reason?: string }
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  try {
    await leadService.unsubscribeLead(
      req.params.leadId,
      organizationId,
      req.body.reason,
    )
    res.status(204).send()
  } catch (e) {
    return res.status(404).json({ error: 'Lead not found' })
  }
}

// CSV Import endpoints

interface ImportUploadBody {
  fileName: string
  fileContent: string
}

interface ImportMappingBody {
  columnMapping: Record<string, string>
  deduplicationOptions: {
    skipDuplicatesWithinList: boolean
    skipDuplicatesGlobally: boolean
    skipBlockedEmails: boolean
    skipUnsubscribedEmails: boolean
  }
}

export const uploadCsv: AuthRequestHandler<{
  params: { listId: string }
  body: ImportUploadBody
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const { fileName, fileContent } = req.body

  if (!fileName || !fileContent) {
    return res
      .status(400)
      .json({ error: 'fileName and fileContent are required' })
  }

  // Parse CSV to get headers and preview
  const parseResult = csvImportService.parseCsv(fileContent)

  if (parseResult.errors.length > 0) {
    return res
      .status(400)
      .json({ error: 'Failed to parse CSV', details: parseResult.errors })
  }

  res.json({
    data: {
      totalRows: parseResult.totalRows,
      headers: parseResult.headers,
      sampleRows: parseResult.sampleRows,
    },
  })
}

export const previewImport: AuthRequestHandler<{
  params: { listId: string }
  body: ImportMappingBody & { fileName: string; fileContent: string }
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const { fileName, fileContent, columnMapping, deduplicationOptions } =
    req.body

  const preview = await csvImportService.previewImport({
    organizationId,
    listId: req.params.listId,
    fileName,
    fileContent,
    columnMapping,
    deduplicationOptions,
  })

  res.json({ data: preview })
}

export const executeImport: AuthRequestHandler<{
  params: { listId: string }
  body: ImportMappingBody & { fileName: string; fileContent: string }
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const { fileName, fileContent, columnMapping, deduplicationOptions } =
    req.body

  // Parse to get total rows
  const parseResult = csvImportService.parseCsv(fileContent)

  // Create import job
  const importJob = await csvImportService.createImportJob({
    organizationId,
    listId: req.params.listId,
    fileName,
    totalRows: parseResult.totalRows,
    columnMapping,
    deduplicationOptions,
  })

  // Execute import (in real implementation, this would be done in a background worker)
  try {
    const result = await csvImportService.executeImport(
      importJob.id,
      organizationId,
      fileContent,
      deduplicationOptions,
    )

    res.json({ data: result })
  } catch (e: any) {
    return res.status(500).json({ error: e.message })
  }
}

export const getImportStatus: AuthRequestHandler<{
  params: { listId: string; importId: string }
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  try {
    const importJob = await csvImportService.getImportStatus(
      req.params.importId,
      organizationId,
    )
    res.json({ data: importJob })
  } catch (e) {
    return res.status(404).json({ error: 'Import not found' })
  }
}

export const cancelImport: AuthRequestHandler<{
  params: { listId: string; importId: string }
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  try {
    await csvImportService.cancelImport(req.params.importId, organizationId)
    res.status(204).send()
  } catch (e: any) {
    return res.status(400).json({ error: e.message })
  }
}

export const exportLeads: AuthRequestHandler<{
  params: { listId: string }
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const leads = await leadService.exportLeads(req.params.listId, organizationId)

  const headers = [
    'email',
    'firstName',
    'lastName',
    'company',
    'phone',
    'website',
    'location',
    'status',
    'tags',
    'createdAt',
  ]
  const rows = leads.map((lead) => [
    lead.email,
    lead.firstName || '',
    lead.lastName || '',
    lead.company || '',
    lead.phone || '',
    lead.website || '',
    lead.location || '',
    lead.status,
    (lead.tags || []).join(';'),
    new Date(lead.createdAt).toISOString(),
  ])

  const csv = [headers, ...rows]
    .map((row) =>
      row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','),
    )
    .join('\n')

  res.setHeader('Content-Type', 'text/csv')
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="leads-${req.params.listId}.csv"`,
  )
  res.send(csv)
}

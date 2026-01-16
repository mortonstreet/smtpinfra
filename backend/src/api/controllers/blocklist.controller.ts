import { AuthRequestHandler } from '@/types/handlers'
import * as blocklistService from '@/services/blocklist.service'
import { BlockListEntryType } from '@shared/db/src/types'

interface PaginationQuery {
  page?: string
  limit?: string
}

interface BlockListQuery extends PaginationQuery {
  type?: BlockListEntryType
  search?: string
}

interface CreateBlockListEntryBody {
  type: BlockListEntryType
  value: string
  reason?: string
}

interface BulkBlockListBody {
  entries: Array<{
    type: BlockListEntryType
    value: string
    reason?: string
  }>
}

interface CreateUnsubscribeBody {
  email: string
  campaignId?: string
  reason?: string
}

// Block List Controllers

export const getBlockList: AuthRequestHandler<{
  query: BlockListQuery
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const page = parseInt(String(req.query.page || '1'), 10)
  const limit = parseInt(String(req.query.limit || '50'), 10)
  const type = req.query.type as BlockListEntryType | undefined
  const search = req.query.search as string | undefined

  if (search) {
    const entries = await blocklistService.searchBlockList(
      organizationId,
      search,
      type,
      { page, limit, offset: (page - 1) * limit },
    )
    return res.json({ data: entries })
  }

  const result = await blocklistService.getBlockList(organizationId, type, {
    page,
    limit,
    offset: (page - 1) * limit,
  })

  res.json({
    data: result.entries,
    pagination: {
      page,
      limit,
      total: result.total,
      totalPages: Math.ceil(result.total / limit),
    },
  })
}

export const addToBlockList: AuthRequestHandler<{
  body: CreateBlockListEntryBody
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const { type, value, reason } = req.body

  if (!type || !value) {
    return res.status(400).json({ error: 'type and value are required' })
  }

  if (!['email', 'domain'].includes(type)) {
    return res.status(400).json({ error: 'type must be "email" or "domain"' })
  }

  try {
    const entry = await blocklistService.addToBlockList({
      organizationId,
      type,
      value,
      reason,
      addedBy: req.user.id,
    })

    res.status(201).json({ data: entry })
  } catch (e: any) {
    return res.status(400).json({ error: e.message })
  }
}

export const bulkAddToBlockList: AuthRequestHandler<{
  body: BulkBlockListBody
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const { entries } = req.body

  if (!entries || !Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ error: 'entries array is required' })
  }

  const entriesWithOrg = entries.map((entry) => ({
    ...entry,
    organizationId,
    addedBy: req.user.id,
  }))

  const result = await blocklistService.addManyToBlockList(entriesWithOrg)

  res.status(201).json({ data: result })
}

export const removeFromBlockList: AuthRequestHandler<{
  params: { id: string }
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  await blocklistService.removeFromBlockList(req.params.id, organizationId)
  res.status(204).send()
}

// Unsubscribe Controllers

export const getUnsubscribeList: AuthRequestHandler<{
  query: PaginationQuery & { search?: string }
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const page = parseInt(String(req.query.page || '1'), 10)
  const limit = parseInt(String(req.query.limit || '50'), 10)
  const search = req.query.search as string | undefined

  if (search) {
    const entries = await blocklistService.searchUnsubscribeList(
      organizationId,
      search,
      { page, limit, offset: (page - 1) * limit },
    )
    return res.json({ data: entries })
  }

  const result = await blocklistService.getUnsubscribeList(organizationId, {
    page,
    limit,
    offset: (page - 1) * limit,
  })

  res.json({
    data: result.entries,
    pagination: {
      page,
      limit,
      total: result.total,
      totalPages: Math.ceil(result.total / limit),
    },
  })
}

export const addToUnsubscribeList: AuthRequestHandler<{
  body: CreateUnsubscribeBody
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const { email, campaignId, reason } = req.body

  if (!email) {
    return res.status(400).json({ error: 'email is required' })
  }

  try {
    const entry = await blocklistService.addToUnsubscribeList({
      organizationId,
      email,
      campaignId,
      reason,
    })

    res.status(201).json({ data: entry })
  } catch (e: any) {
    return res.status(400).json({ error: e.message })
  }
}

export const removeFromUnsubscribeList: AuthRequestHandler<{
  params: { id: string }
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  await blocklistService.removeFromUnsubscribeList(
    req.params.id,
    organizationId,
  )
  res.status(204).send()
}

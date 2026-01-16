import { AuthRequestHandler } from '@/types/handlers'
import * as listService from '@/services/list.service'

interface PaginationQuery {
  page?: string
  limit?: string
}

interface ListParams {
  listId: string
}

interface CreateListBody {
  name: string
  description?: string
}

interface UpdateListBody {
  name?: string
  description?: string
}

export const getLists: AuthRequestHandler<{ query: PaginationQuery }> = async (
  req,
  res,
) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const page = parseInt(String(req.query.page || '1'), 10)
  const limit = parseInt(String(req.query.limit || '20'), 10)

  const result = await listService.getAll(organizationId, {
    page,
    limit,
    offset: (page - 1) * limit,
  })

  res.json({
    data: result.lists,
    pagination: {
      page,
      limit,
      total: result.total,
      totalPages: Math.ceil(result.total / limit),
    },
  })
}

export const getList: AuthRequestHandler<{ params: ListParams }> = async (
  req,
  res,
) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const list = await listService.getById(req.params.listId, organizationId)

  if (!list) {
    return res.status(404).json({ error: 'List not found' })
  }

  res.json({ data: list })
}

export const getListWithStats: AuthRequestHandler<{
  params: ListParams
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  try {
    const result = await listService.getListWithStats(
      req.params.listId,
      organizationId,
    )
    res.json({ data: result })
  } catch (e) {
    return res.status(404).json({ error: 'List not found' })
  }
}

export const createList: AuthRequestHandler<{ body: CreateListBody }> = async (
  req,
  res,
) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const { name, description } = req.body

  if (!name) {
    return res.status(400).json({ error: 'Name is required' })
  }

  const list = await listService.create({
    organizationId,
    name,
    description,
  })

  res.status(201).json({ data: list })
}

export const updateList: AuthRequestHandler<{
  params: ListParams
  body: UpdateListBody
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const { name, description } = req.body

  try {
    const list = await listService.update(req.params.listId, organizationId, {
      name,
      description,
    })
    res.json({ data: list })
  } catch (e) {
    return res.status(404).json({ error: 'List not found' })
  }
}

export const deleteList: AuthRequestHandler<{ params: ListParams }> = async (
  req,
  res,
) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  try {
    await listService.deleteList(req.params.listId, organizationId)
    res.status(204).send()
  } catch (e) {
    return res.status(404).json({ error: 'List not found' })
  }
}

export const searchLists: AuthRequestHandler<{
  query: { q: string } & PaginationQuery
}> = async (req, res) => {
  const organizationId = req.session.activeOrganizationId
  if (!organizationId) {
    return res.status(400).json({ error: 'No active organization' })
  }

  const q = req.query.q as string | undefined
  const page = parseInt(String(req.query.page || '1'), 10)
  const limit = parseInt(String(req.query.limit || '20'), 10)

  const lists = await listService.search(organizationId, String(q || ''), {
    page,
    limit,
    offset: (page - 1) * limit,
  })

  res.json({ data: lists })
}

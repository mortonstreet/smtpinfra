import * as listRepository from '@/repositories/list.repository'
import * as leadRepository from '@/repositories/lead.repository'
import { DBList, DBPagination } from '@shared/db/src/types'

export interface CreateListInput {
  organizationId: string
  name: string
  description?: string
}

export interface UpdateListInput {
  name?: string
  description?: string
}

export const getAll = async (
  organizationId: string,
  pagination?: DBPagination,
): Promise<{ lists: DBList[]; total: number }> => {
  const [lists, total] = await Promise.all([
    listRepository.findAll(organizationId, pagination),
    listRepository.count(organizationId),
  ])

  return { lists, total }
}

export const getById = async (
  id: string,
  organizationId: string,
): Promise<DBList | undefined> => {
  return await listRepository.findById(id, organizationId)
}

export const getByIdOrThrow = async (
  id: string,
  organizationId: string,
): Promise<DBList> => {
  return await listRepository.findByIdOrThrow(id, organizationId)
}

export const create = async (input: CreateListInput): Promise<DBList> => {
  return await listRepository.create({
    organizationId: input.organizationId,
    name: input.name,
    description: input.description,
    leadCount: 0,
  })
}

export const update = async (
  id: string,
  organizationId: string,
  input: UpdateListInput,
): Promise<DBList> => {
  return await listRepository.update(id, organizationId, input)
}

export const deleteList = async (
  id: string,
  organizationId: string,
): Promise<void> => {
  // Leads are deleted via cascade
  await listRepository.deleteById(id, organizationId)
}

export const refreshLeadCount = async (
  id: string,
  organizationId: string,
): Promise<DBList> => {
  return await listRepository.updateLeadCount(id, organizationId)
}

export const search = async (
  organizationId: string,
  searchTerm: string,
  pagination?: DBPagination,
): Promise<DBList[]> => {
  return await listRepository.search(organizationId, searchTerm, pagination)
}

export const getListWithStats = async (
  id: string,
  organizationId: string,
): Promise<{
  list: DBList
  stats: {
    total: number
    byStatus: Record<string, number>
  }
}> => {
  const list = await listRepository.findByIdOrThrow(id, organizationId)

  // Get lead counts by status
  const leads = await leadRepository.findAll(organizationId, { listId: id })

  const byStatus: Record<string, number> = {}
  for (const lead of leads) {
    byStatus[lead.status] = (byStatus[lead.status] || 0) + 1
  }

  return {
    list,
    stats: {
      total: leads.length,
      byStatus,
    },
  }
}

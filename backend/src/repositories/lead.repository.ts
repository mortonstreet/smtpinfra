import { db } from '@/lib/db'
import {
  DBLead,
  InsertDBLead,
  UpdateDBLead,
  DBPagination,
  LeadStatus,
} from '@shared/db/src/types'
import { withIdAndTimestamps, withTimestamps, withPagination } from './utils'
import { sql } from 'kysely'

export interface LeadFilter {
  listId?: string
  status?: LeadStatus[]
  tags?: string[]
  search?: string
  hasEmail?: boolean
  createdAfter?: Date
  createdBefore?: Date
}

export const findAll = async (
  organizationId: string,
  filter?: LeadFilter,
  pagination?: DBPagination,
) => {
  let query = db
    .selectFrom('lead')
    .where('organizationId', '=', organizationId)
    .selectAll()
    .orderBy('createdAt', 'desc')

  if (filter?.listId) {
    query = query.where('listId', '=', filter.listId)
  }

  if (filter?.status && filter.status.length > 0) {
    query = query.where('status', 'in', filter.status)
  }

  if (filter?.search) {
    query = query.where((eb) =>
      eb.or([
        eb('email', 'ilike', `%${filter.search}%`),
        eb('firstName', 'ilike', `%${filter.search}%`),
        eb('lastName', 'ilike', `%${filter.search}%`),
        eb('company', 'ilike', `%${filter.search}%`),
      ]),
    )
  }

  if (filter?.createdAfter) {
    query = query.where('createdAt', '>=', filter.createdAfter)
  }

  if (filter?.createdBefore) {
    query = query.where('createdAt', '<=', filter.createdBefore)
  }

  if (pagination) {
    query = withPagination(pagination, query)
  }

  return await query.execute()
}

export const count = async (organizationId: string, filter?: LeadFilter) => {
  let query = db
    .selectFrom('lead')
    .where('organizationId', '=', organizationId)
    .select(db.fn.count('id').as('count'))

  if (filter?.listId) {
    query = query.where('listId', '=', filter.listId)
  }

  if (filter?.status && filter.status.length > 0) {
    query = query.where('status', 'in', filter.status)
  }

  if (filter?.search) {
    query = query.where((eb) =>
      eb.or([
        eb('email', 'ilike', `%${filter.search}%`),
        eb('firstName', 'ilike', `%${filter.search}%`),
        eb('lastName', 'ilike', `%${filter.search}%`),
        eb('company', 'ilike', `%${filter.search}%`),
      ]),
    )
  }

  const result = await query.executeTakeFirstOrThrow()
  return Number(result.count)
}

export const findById = async (
  id: string,
  organizationId: string,
): Promise<DBLead | undefined> => {
  return await db
    .selectFrom('lead')
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .selectAll()
    .executeTakeFirst()
}

export const findByIdOrThrow = async (
  id: string,
  organizationId: string,
): Promise<DBLead> => {
  return await db
    .selectFrom('lead')
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .selectAll()
    .executeTakeFirstOrThrow()
}

export const findByEmail = async (
  email: string,
  organizationId: string,
  listId?: string,
): Promise<DBLead | undefined> => {
  let query = db
    .selectFrom('lead')
    .where('email', '=', email.toLowerCase())
    .where('organizationId', '=', organizationId)

  if (listId) {
    query = query.where('listId', '=', listId)
  }

  return await query.selectAll().executeTakeFirst()
}

export const findByEmailGlobal = async (
  email: string,
  organizationId: string,
): Promise<DBLead[]> => {
  return await db
    .selectFrom('lead')
    .where('email', '=', email.toLowerCase())
    .where('organizationId', '=', organizationId)
    .selectAll()
    .execute()
}

export const create = async (
  data: Omit<InsertDBLead, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<DBLead> => {
  const insertData = withIdAndTimestamps(
    {
      ...data,
      email: data.email.toLowerCase(),
    },
    true,
  )
  return await db
    .insertInto('lead')
    .values(insertData)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const createMany = async (
  leads: Omit<InsertDBLead, 'id' | 'createdAt' | 'updatedAt'>[],
): Promise<DBLead[]> => {
  if (leads.length === 0) return []

  const insertData = leads.map((lead) =>
    withIdAndTimestamps(
      {
        ...lead,
        email: lead.email.toLowerCase(),
      },
      true,
    ),
  )

  return await db.insertInto('lead').values(insertData).returningAll().execute()
}

export const update = async (
  id: string,
  organizationId: string,
  data: Partial<Omit<UpdateDBLead, 'id' | 'createdAt' | 'updatedAt'>>,
): Promise<DBLead> => {
  const updateData = withTimestamps(data)
  return await db
    .updateTable('lead')
    .set(updateData)
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const updateStatus = async (
  id: string,
  organizationId: string,
  status: LeadStatus,
): Promise<DBLead> => {
  return await db
    .updateTable('lead')
    .set({
      status,
      updatedAt: new Date(),
    })
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const addTags = async (
  id: string,
  organizationId: string,
  tags: string[],
): Promise<DBLead> => {
  const lead = await findByIdOrThrow(id, organizationId)
  const existingTags = lead.tags || []
  const newTags = [...new Set([...existingTags, ...tags])]

  return await db
    .updateTable('lead')
    .set({
      tags: newTags,
      updatedAt: new Date(),
    })
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const removeTags = async (
  id: string,
  organizationId: string,
  tagsToRemove: string[],
): Promise<DBLead> => {
  const lead = await findByIdOrThrow(id, organizationId)
  const existingTags = lead.tags || []
  const newTags = existingTags.filter((tag) => !tagsToRemove.includes(tag))

  return await db
    .updateTable('lead')
    .set({
      tags: newTags,
      updatedAt: new Date(),
    })
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const deleteById = async (
  id: string,
  organizationId: string,
): Promise<void> => {
  await db
    .deleteFrom('lead')
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .execute()
}

export const deleteByIds = async (
  ids: string[],
  organizationId: string,
): Promise<void> => {
  if (ids.length === 0) return

  await db
    .deleteFrom('lead')
    .where('id', 'in', ids)
    .where('organizationId', '=', organizationId)
    .execute()
}

export const moveToList = async (
  ids: string[],
  organizationId: string,
  newListId: string,
): Promise<void> => {
  if (ids.length === 0) return

  await db
    .updateTable('lead')
    .set({
      listId: newListId,
      updatedAt: new Date(),
    })
    .where('id', 'in', ids)
    .where('organizationId', '=', organizationId)
    .execute()
}

export const bulkAddTags = async (
  ids: string[],
  organizationId: string,
  tags: string[],
): Promise<void> => {
  if (ids.length === 0) return

  // Use raw SQL for array concatenation and deduplication
  await db
    .updateTable('lead')
    .set({
      tags: sql`(SELECT ARRAY(SELECT DISTINCT unnest(tags || ${sql.literal(tags)}::text[])))`,
      updatedAt: new Date(),
    })
    .where('id', 'in', ids)
    .where('organizationId', '=', organizationId)
    .execute()
}

export const getAllTags = async (organizationId: string): Promise<string[]> => {
  const result = await db
    .selectFrom('lead')
    .where('organizationId', '=', organizationId)
    .select(sql<string[]>`ARRAY_AGG(DISTINCT unnest(tags))`.as('tags'))
    .executeTakeFirst()

  return result?.tags?.filter(Boolean) || []
}

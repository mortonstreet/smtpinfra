import { db } from '@/lib/db'
import {
  DBList,
  InsertDBList,
  UpdateDBList,
  DBPagination,
} from '@shared/db/src/types'
import { withIdAndTimestamps, withTimestamps, withPagination } from './utils'

export const findAll = async (
  organizationId: string,
  pagination?: DBPagination,
) => {
  let query = db
    .selectFrom('list')
    .where('organizationId', '=', organizationId)
    .selectAll()
    .orderBy('createdAt', 'desc')

  if (pagination) {
    query = withPagination(pagination, query)
  }

  return await query.execute()
}

export const count = async (organizationId: string) => {
  const result = await db
    .selectFrom('list')
    .where('organizationId', '=', organizationId)
    .select(db.fn.count('id').as('count'))
    .executeTakeFirstOrThrow()

  return Number(result.count)
}

export const findById = async (
  id: string,
  organizationId: string,
): Promise<DBList | undefined> => {
  return await db
    .selectFrom('list')
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .selectAll()
    .executeTakeFirst()
}

export const findByIdOrThrow = async (
  id: string,
  organizationId: string,
): Promise<DBList> => {
  return await db
    .selectFrom('list')
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .selectAll()
    .executeTakeFirstOrThrow()
}

export const create = async (
  data: Omit<InsertDBList, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<DBList> => {
  const insertData = withIdAndTimestamps(data, true)
  return await db
    .insertInto('list')
    .values(insertData)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const update = async (
  id: string,
  organizationId: string,
  data: Partial<Omit<UpdateDBList, 'id' | 'createdAt' | 'updatedAt'>>,
): Promise<DBList> => {
  const updateData = withTimestamps(data)
  return await db
    .updateTable('list')
    .set(updateData)
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const updateLeadCount = async (
  id: string,
  organizationId: string,
): Promise<DBList> => {
  // Count leads in the list
  const countResult = await db
    .selectFrom('lead')
    .where('listId', '=', id)
    .where('organizationId', '=', organizationId)
    .select(db.fn.count('id').as('count'))
    .executeTakeFirstOrThrow()

  return await db
    .updateTable('list')
    .set({
      leadCount: Number(countResult.count),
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
    .deleteFrom('list')
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .execute()
}

export const search = async (
  organizationId: string,
  searchTerm: string,
  pagination?: DBPagination,
) => {
  let query = db
    .selectFrom('list')
    .where('organizationId', '=', organizationId)
    .where('name', 'ilike', `%${searchTerm}%`)
    .selectAll()
    .orderBy('createdAt', 'desc')

  if (pagination) {
    query = withPagination(pagination, query)
  }

  return await query.execute()
}

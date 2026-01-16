import { db } from '@/lib/db'
import {
  DBBlockListEntry,
  InsertDBBlockListEntry,
  DBPagination,
  BlockListEntryType,
} from '@shared/db/src/types'
import { withId, withPagination } from './utils'

export const findAll = async (
  organizationId: string,
  type?: BlockListEntryType,
  pagination?: DBPagination,
) => {
  let query = db
    .selectFrom('block_list_entry')
    .where('organizationId', '=', organizationId)
    .selectAll()
    .orderBy('createdAt', 'desc')

  if (type) {
    query = query.where('type', '=', type)
  }

  if (pagination) {
    query = withPagination(pagination, query)
  }

  return await query.execute()
}

export const count = async (
  organizationId: string,
  type?: BlockListEntryType,
) => {
  let query = db
    .selectFrom('block_list_entry')
    .where('organizationId', '=', organizationId)
    .select(db.fn.count('id').as('count'))

  if (type) {
    query = query.where('type', '=', type)
  }

  const result = await query.executeTakeFirstOrThrow()
  return Number(result.count)
}

export const findById = async (
  id: string,
  organizationId: string,
): Promise<DBBlockListEntry | undefined> => {
  return await db
    .selectFrom('block_list_entry')
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .selectAll()
    .executeTakeFirst()
}

export const findByValue = async (
  value: string,
  organizationId: string,
  type?: BlockListEntryType,
): Promise<DBBlockListEntry | undefined> => {
  let query = db
    .selectFrom('block_list_entry')
    .where('value', '=', value.toLowerCase())
    .where('organizationId', '=', organizationId)

  if (type) {
    query = query.where('type', '=', type)
  }

  return await query.selectAll().executeTakeFirst()
}

export const isBlocked = async (
  email: string,
  organizationId: string,
): Promise<boolean> => {
  const emailLower = email.toLowerCase()
  const domain = emailLower.split('@')[1]

  // Check if email or domain is blocked
  const result = await db
    .selectFrom('block_list_entry')
    .where('organizationId', '=', organizationId)
    .where((eb) =>
      eb.or([
        eb.and([eb('type', '=', 'email'), eb('value', '=', emailLower)]),
        eb.and([eb('type', '=', 'domain'), eb('value', '=', domain)]),
      ]),
    )
    .select('id')
    .executeTakeFirst()

  return !!result
}

export const create = async (
  data: Omit<InsertDBBlockListEntry, 'id' | 'createdAt'>,
): Promise<DBBlockListEntry> => {
  const insertData = {
    ...withId(data),
    value: data.value.toLowerCase(),
    createdAt: new Date(),
  }

  return await db
    .insertInto('block_list_entry')
    .values(insertData)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const createMany = async (
  entries: Omit<InsertDBBlockListEntry, 'id' | 'createdAt'>[],
): Promise<DBBlockListEntry[]> => {
  if (entries.length === 0) return []

  const insertData = entries.map((entry) => ({
    ...withId(entry),
    value: entry.value.toLowerCase(),
    createdAt: new Date(),
  }))

  return await db
    .insertInto('block_list_entry')
    .values(insertData)
    .onConflict((oc) =>
      oc.columns(['organizationId', 'type', 'value']).doNothing(),
    )
    .returningAll()
    .execute()
}

export const deleteById = async (
  id: string,
  organizationId: string,
): Promise<void> => {
  await db
    .deleteFrom('block_list_entry')
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .execute()
}

export const deleteByValue = async (
  value: string,
  organizationId: string,
  type?: BlockListEntryType,
): Promise<void> => {
  let query = db
    .deleteFrom('block_list_entry')
    .where('value', '=', value.toLowerCase())
    .where('organizationId', '=', organizationId)

  if (type) {
    query = query.where('type', '=', type)
  }

  await query.execute()
}

export const search = async (
  organizationId: string,
  searchTerm: string,
  type?: BlockListEntryType,
  pagination?: DBPagination,
) => {
  let query = db
    .selectFrom('block_list_entry')
    .where('organizationId', '=', organizationId)
    .where('value', 'ilike', `%${searchTerm}%`)
    .selectAll()
    .orderBy('createdAt', 'desc')

  if (type) {
    query = query.where('type', '=', type)
  }

  if (pagination) {
    query = withPagination(pagination, query)
  }

  return await query.execute()
}

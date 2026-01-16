import { db } from '@/lib/db'
import {
  DBUnsubscribeEntry,
  InsertDBUnsubscribeEntry,
  DBPagination,
} from '@shared/db/src/types'
import { withId, withPagination } from './utils'

export const findAll = async (
  organizationId: string,
  pagination?: DBPagination,
) => {
  let query = db
    .selectFrom('unsubscribe_entry')
    .where('organizationId', '=', organizationId)
    .selectAll()
    .orderBy('unsubscribedAt', 'desc')

  if (pagination) {
    query = withPagination(pagination, query)
  }

  return await query.execute()
}

export const count = async (organizationId: string) => {
  const result = await db
    .selectFrom('unsubscribe_entry')
    .where('organizationId', '=', organizationId)
    .select(db.fn.count('id').as('count'))
    .executeTakeFirstOrThrow()

  return Number(result.count)
}

export const findById = async (
  id: string,
  organizationId: string,
): Promise<DBUnsubscribeEntry | undefined> => {
  return await db
    .selectFrom('unsubscribe_entry')
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .selectAll()
    .executeTakeFirst()
}

export const findByEmail = async (
  email: string,
  organizationId: string,
): Promise<DBUnsubscribeEntry | undefined> => {
  return await db
    .selectFrom('unsubscribe_entry')
    .where('email', '=', email.toLowerCase())
    .where('organizationId', '=', organizationId)
    .selectAll()
    .executeTakeFirst()
}

export const isUnsubscribed = async (
  email: string,
  organizationId: string,
): Promise<boolean> => {
  const result = await findByEmail(email, organizationId)
  return !!result
}

export const create = async (
  data: Omit<InsertDBUnsubscribeEntry, 'id' | 'unsubscribedAt'>,
): Promise<DBUnsubscribeEntry> => {
  const insertData = {
    ...withId(data),
    email: data.email.toLowerCase(),
    unsubscribedAt: new Date(),
  }

  return await db
    .insertInto('unsubscribe_entry')
    .values(insertData)
    .onConflict((oc) => oc.columns(['organizationId', 'email']).doNothing())
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const createMany = async (
  entries: Omit<InsertDBUnsubscribeEntry, 'id' | 'unsubscribedAt'>[],
): Promise<DBUnsubscribeEntry[]> => {
  if (entries.length === 0) return []

  const insertData = entries.map((entry) => ({
    ...withId(entry),
    email: entry.email.toLowerCase(),
    unsubscribedAt: new Date(),
  }))

  return await db
    .insertInto('unsubscribe_entry')
    .values(insertData)
    .onConflict((oc) => oc.columns(['organizationId', 'email']).doNothing())
    .returningAll()
    .execute()
}

export const deleteById = async (
  id: string,
  organizationId: string,
): Promise<void> => {
  await db
    .deleteFrom('unsubscribe_entry')
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .execute()
}

export const deleteByEmail = async (
  email: string,
  organizationId: string,
): Promise<void> => {
  await db
    .deleteFrom('unsubscribe_entry')
    .where('email', '=', email.toLowerCase())
    .where('organizationId', '=', organizationId)
    .execute()
}

export const search = async (
  organizationId: string,
  searchTerm: string,
  pagination?: DBPagination,
) => {
  let query = db
    .selectFrom('unsubscribe_entry')
    .where('organizationId', '=', organizationId)
    .where('email', 'ilike', `%${searchTerm}%`)
    .selectAll()
    .orderBy('unsubscribedAt', 'desc')

  if (pagination) {
    query = withPagination(pagination, query)
  }

  return await query.execute()
}

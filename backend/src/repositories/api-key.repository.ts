import { db } from '@/lib/db'
import { withId } from './utils'

export const findByOrganizationId = async (organizationId: string) => {
  return await db
    .selectFrom('api_key')
    .where('organizationId', '=', organizationId)
    .select([
      'id',
      'organizationId',
      'name',
      'keyPrefix',
      'lastUsedAt',
      'expiresAt',
      'createdAt',
    ])
    .orderBy('createdAt', 'desc')
    .execute()
}

export const findById = async (id: string) => {
  return await db
    .selectFrom('api_key')
    .where('id', '=', id)
    .selectAll()
    .executeTakeFirst()
}

export const findByKeyPrefix = async (keyPrefix: string) => {
  return await db
    .selectFrom('api_key')
    .where('keyPrefix', '=', keyPrefix)
    .selectAll()
    .execute()
}

export const create = async (data: {
  organizationId: string
  name: string
  keyHash: string
  keyPrefix: string
  expiresAt?: Date
}) => {
  return await db
    .insertInto('api_key')
    .values({
      ...withId(data),
      createdAt: new Date(),
    })
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const updateLastUsed = async (id: string) => {
  return await db
    .updateTable('api_key')
    .set({ lastUsedAt: new Date() })
    .where('id', '=', id)
    .execute()
}

export const deleteById = async (id: string, organizationId: string) => {
  return await db
    .deleteFrom('api_key')
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .execute()
}

import { db } from '@/lib/db'
import { withIdAndTimestamps, withTimestamps } from './utils'
import { DBClient, InsertDBClient, UpdateDBClient } from '@shared/db/src/types'

export const findAll = async (organizationId: string): Promise<DBClient[]> => {
  return await db
    .selectFrom('client')
    .where('organizationId', '=', organizationId)
    .selectAll()
    .orderBy('createdAt', 'desc')
    .execute()
}

export const findById = async (
  organizationId: string,
  clientId: string,
): Promise<DBClient | undefined> => {
  return await db
    .selectFrom('client')
    .where('organizationId', '=', organizationId)
    .where('id', '=', clientId)
    .selectAll()
    .executeTakeFirst()
}

export const findBySlug = async (
  organizationId: string,
  slug: string,
): Promise<DBClient | undefined> => {
  return await db
    .selectFrom('client')
    .where('organizationId', '=', organizationId)
    .where('slug', '=', slug)
    .selectAll()
    .executeTakeFirst()
}

export const create = async (
  data: Omit<InsertDBClient, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<DBClient> => {
  return await db
    .insertInto('client')
    .values(withIdAndTimestamps(data, true))
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const update = async (
  organizationId: string,
  clientId: string,
  data: Omit<UpdateDBClient, 'id' | 'organizationId' | 'createdAt'>,
): Promise<DBClient | undefined> => {
  return await db
    .updateTable('client')
    .set(withTimestamps(data))
    .where('organizationId', '=', organizationId)
    .where('id', '=', clientId)
    .returningAll()
    .executeTakeFirst()
}

export const remove = async (
  organizationId: string,
  clientId: string,
): Promise<boolean> => {
  const result = await db
    .deleteFrom('client')
    .where('organizationId', '=', organizationId)
    .where('id', '=', clientId)
    .executeTakeFirst()
  return result.numDeletedRows > 0n
}

export const getAllWithCounts = async (organizationId: string) => {
  const clients = await findAll(organizationId)

  return await Promise.all(
    clients.map(async (client) => {
      const [serverCount, domainCount, inboxCount] = await Promise.all([
        db
          .selectFrom('server')
          .where('organizationId', '=', organizationId)
          .where('clientId', '=', client.id)
          .select(({ fn }) => fn.count<number>('id').as('count'))
          .executeTakeFirst(),
        db
          .selectFrom('domain')
          .where('organizationId', '=', organizationId)
          .where('clientId', '=', client.id)
          .select(({ fn }) => fn.count<number>('id').as('count'))
          .executeTakeFirst(),
        db
          .selectFrom('inbox')
          .where('organizationId', '=', organizationId)
          .where('clientId', '=', client.id)
          .select(({ fn }) => fn.count<number>('id').as('count'))
          .executeTakeFirst(),
      ])

      return {
        ...client,
        serverCount: serverCount?.count ?? 0,
        domainCount: domainCount?.count ?? 0,
        inboxCount: inboxCount?.count ?? 0,
      }
    }),
  )
}

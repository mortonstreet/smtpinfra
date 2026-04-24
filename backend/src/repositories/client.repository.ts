import { db } from '@/lib/db'
import { sql } from 'kysely'
import { withIdAndTimestamps, withTimestamps } from './utils'
import { DBClient, InsertDBClient, UpdateDBClient } from '@shared/db/src/types'
import { isLegacyClientSchemaError } from './clientSchemaCompat'

export const findAll = async (
  organizationId: string,
  options?: {
    search?: string
    limit?: number
  },
): Promise<DBClient[]> => {
  try {
    let query = db
      .selectFrom('client')
      .where('organizationId', '=', organizationId)

    const search = options?.search?.trim()
    if (search) {
      const term = `%${search}%`
      query = query.where((eb) =>
        eb.or([
          eb('name', 'ilike', term),
          eb('slug', 'ilike', term),
          eb('description', 'ilike', term),
        ]),
      )
    }

    if (options?.limit) {
      query = query.limit(options.limit)
    }

    return await query.selectAll().orderBy('createdAt', 'desc').execute()
  } catch (error) {
    if (isLegacyClientSchemaError(error)) {
      let query = db
        .selectFrom('client')
        .where('organizationId', '=', organizationId)

      const search = options?.search?.trim()
      if (search) {
        const term = `%${search}%`
        query = query.where((eb) =>
          eb.or([
            eb('name', 'ilike', term),
            eb('slug', 'ilike', term),
            eb('description', 'ilike', term),
          ]),
        )
      }

      if (options?.limit) {
        query = query.limit(options.limit)
      }

      return (await query
        .select([
          'id',
          'organizationId',
          'name',
          'slug',
          'description',
          'createdAt',
          'updatedAt',
          sql<string | null>`null`.as('primaryDomain'),
          sql<string | null>`null`.as('privacyPolicyUrl'),
          sql<string>`'unknown'`.as('whoisStatus'),
          sql<string | null>`null`.as('smartleadApiKey'),
          sql<boolean>`true`.as('smartleadIsActive'),
          sql<Date | null>`null`.as('smartleadLastVerifiedAt'),
        ])
        .orderBy('createdAt', 'desc')
        .execute()) as DBClient[]
    }
    throw error
  }
}

export const findById = async (
  organizationId: string,
  clientId: string,
): Promise<DBClient | undefined> => {
  try {
    return await db
      .selectFrom('client')
      .where('organizationId', '=', organizationId)
      .where('id', '=', clientId)
      .selectAll()
      .executeTakeFirst()
  } catch (error) {
    if (isLegacyClientSchemaError(error)) {
      return (await db
        .selectFrom('client')
        .where('organizationId', '=', organizationId)
        .where('id', '=', clientId)
        .select([
          'id',
          'organizationId',
          'name',
          'slug',
          'description',
          'createdAt',
          'updatedAt',
          sql<string | null>`null`.as('primaryDomain'),
          sql<string | null>`null`.as('privacyPolicyUrl'),
          sql<string>`'unknown'`.as('whoisStatus'),
          sql<string | null>`null`.as('smartleadApiKey'),
          sql<boolean>`true`.as('smartleadIsActive'),
          sql<Date | null>`null`.as('smartleadLastVerifiedAt'),
        ])
        .executeTakeFirst()) as DBClient | undefined
    }
    throw error
  }
}

export const findBySlug = async (
  organizationId: string,
  slug: string,
): Promise<DBClient | undefined> => {
  try {
    return await db
      .selectFrom('client')
      .where('organizationId', '=', organizationId)
      .where('slug', '=', slug)
      .selectAll()
      .executeTakeFirst()
  } catch (error) {
    if (isLegacyClientSchemaError(error)) {
      return (await db
        .selectFrom('client')
        .where('organizationId', '=', organizationId)
        .where('slug', '=', slug)
        .select([
          'id',
          'organizationId',
          'name',
          'slug',
          'description',
          'createdAt',
          'updatedAt',
          sql<string | null>`null`.as('primaryDomain'),
          sql<string | null>`null`.as('privacyPolicyUrl'),
          sql<string>`'unknown'`.as('whoisStatus'),
          sql<string | null>`null`.as('smartleadApiKey'),
          sql<boolean>`true`.as('smartleadIsActive'),
          sql<Date | null>`null`.as('smartleadLastVerifiedAt'),
        ])
        .executeTakeFirst()) as DBClient | undefined
    }
    throw error
  }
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

export const getAllWithCounts = async (
  organizationId: string,
  options?: {
    search?: string
    limit?: number
  },
) => {
  const clients = await findAll(organizationId, options)
  if (clients.length === 0) return []

  const clientIds = clients.map((client) => client.id)

  try {
    const serverCounts = await db
      .selectFrom('server')
      .where('organizationId', '=', organizationId)
      .where('clientId', 'in', clientIds)
      .select(['clientId', sql<number>`count(*)::int`.as('count')])
      .groupBy('clientId')
      .execute()

    const domainCounts = await db
      .selectFrom('domain')
      .where('organizationId', '=', organizationId)
      .where('clientId', 'in', clientIds)
      .select(['clientId', sql<number>`count(*)::int`.as('count')])
      .groupBy('clientId')
      .execute()

    const inboxCounts = await db
      .selectFrom('inbox')
      .where('organizationId', '=', organizationId)
      .where('clientId', 'in', clientIds)
      .select(['clientId', sql<number>`count(*)::int`.as('count')])
      .groupBy('clientId')
      .execute()

    const serverCountMap = toClientCountMap(serverCounts)
    const domainCountMap = toClientCountMap(domainCounts)
    const inboxCountMap = toClientCountMap(inboxCounts)

    return clients.map((client) => ({
      ...client,
      serverCount: serverCountMap.get(client.id) ?? 0,
      domainCount: domainCountMap.get(client.id) ?? 0,
      inboxCount: inboxCountMap.get(client.id) ?? 0,
    }))
  } catch (error) {
    if (isLegacyClientSchemaError(error)) {
      return clients.map((client) => ({
        ...client,
        serverCount: 0,
        domainCount: 0,
        inboxCount: 0,
      }))
    }
    throw error
  }
}

type ClientCountRow = {
  clientId: string | null
  count: number
}

const toClientCountMap = (rows: ClientCountRow[]) =>
  new Map(
    rows
      .filter((row): row is ClientCountRow & { clientId: string } =>
        Boolean(row.clientId),
      )
      .map((row) => [row.clientId, row.count]),
  )

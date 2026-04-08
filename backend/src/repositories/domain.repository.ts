import { db } from '@/lib/db'
import { withIdAndTimestamps, withTimestamps } from './utils'
import { DBDomain, InsertDBDomain, UpdateDBDomain } from '@shared/db/src/types'

export const findAll = async (organizationId: string): Promise<DBDomain[]> => {
  return await db
    .selectFrom('domain')
    .where('organizationId', '=', organizationId)
    .selectAll()
    .orderBy('createdAt', 'desc')
    .execute()
}

export const findByServerId = async (
  organizationId: string,
  serverId: string,
): Promise<DBDomain[]> => {
  return await db
    .selectFrom('domain')
    .where('organizationId', '=', organizationId)
    .where('serverId', '=', serverId)
    .selectAll()
    .orderBy('createdAt', 'desc')
    .execute()
}

export const findById = async (
  organizationId: string,
  id: string,
): Promise<DBDomain | undefined> => {
  return await db
    .selectFrom('domain')
    .where('organizationId', '=', organizationId)
    .where('id', '=', id)
    .selectAll()
    .executeTakeFirst()
}

export const findByName = async (
  organizationId: string,
  name: string,
): Promise<DBDomain | undefined> => {
  return await db
    .selectFrom('domain')
    .where('organizationId', '=', organizationId)
    .where('name', '=', name.toLowerCase())
    .selectAll()
    .executeTakeFirst()
}

export const create = async (
  data: Omit<InsertDBDomain, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<DBDomain> => {
  const domain = await db
    .insertInto('domain')
    .values(
      withIdAndTimestamps({ ...data, name: data.name.toLowerCase() }, true),
    )
    .returningAll()
    .executeTakeFirstOrThrow()
  return domain
}

export const update = async (
  organizationId: string,
  id: string,
  data: Omit<UpdateDBDomain, 'id' | 'organizationId' | 'createdAt'>,
): Promise<DBDomain | undefined> => {
  return await db
    .updateTable('domain')
    .set(withTimestamps(data))
    .where('organizationId', '=', organizationId)
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()
}

export const remove = async (
  organizationId: string,
  id: string,
): Promise<boolean> => {
  const result = await db
    .deleteFrom('domain')
    .where('organizationId', '=', organizationId)
    .where('id', '=', id)
    .executeTakeFirst()
  return result.numDeletedRows > 0n
}

export const updateDnsStatus = async (
  organizationId: string,
  id: string,
  dnsStatus: Record<string, unknown>,
  verifiedAt?: Date | null,
): Promise<DBDomain | undefined> => {
  return await db
    .updateTable('domain')
    .set({
      dnsStatus: JSON.stringify(dnsStatus),
      verifiedAt,
      updatedAt: new Date(),
    })
    .where('organizationId', '=', organizationId)
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()
}

export const getDomainsWithInboxCount = async (
  organizationId: string,
  serverId?: string,
  clientId?: string,
) => {
  let query = db
    .selectFrom('domain')
    .where('domain.organizationId', '=', organizationId)

  if (serverId) {
    query = query.where('domain.serverId', '=', serverId)
  }

  if (clientId) {
    query = query.where('domain.clientId', '=', clientId)
  }

  const domains = await query.selectAll().orderBy('createdAt', 'desc').execute()

  const domainsWithCounts = await Promise.all(
    domains.map(async (domain) => {
      const inboxCount = await db
        .selectFrom('inbox')
        .where('domainId', '=', domain.id)
        .select(({ fn }) => fn.count<number>('id').as('count'))
        .executeTakeFirst()

      return {
        ...domain,
        inboxCount: inboxCount?.count ?? 0,
      }
    }),
  )

  return domainsWithCounts
}

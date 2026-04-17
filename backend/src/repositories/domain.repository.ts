import { db } from '@/lib/db'
import { sql } from 'kysely'
import { withIdAndTimestamps, withTimestamps } from './utils'
import { DBDomain, InsertDBDomain, UpdateDBDomain } from '@shared/db/src/types'
import {
  isLegacyClientSchemaError,
  omitClientId,
  omitNullClientId,
} from './clientSchemaCompat'

export type DomainWithInfrastructure = DBDomain & {
  inboxCount: number
  serverName: string | null
  serverHostname: string | null
  serverSshConfig: unknown | null
  clientName: string | null
  clientPrimaryDomain: string | null
  clientPrivacyPolicyUrl: string | null
  clientWhoisStatus: string | null
}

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
  const insertData = withIdAndTimestamps(
    omitNullClientId({ ...data, name: data.name.toLowerCase() }),
    true,
  )

  try {
    const domain = await db
      .insertInto('domain')
      .values(insertData)
      .returningAll()
      .executeTakeFirstOrThrow()
    return domain
  } catch (error) {
    if (isLegacyClientSchemaError(error)) {
      const domain = await db
        .insertInto('domain')
        .values(
          withIdAndTimestamps(
            omitClientId({ ...data, name: data.name.toLowerCase() }),
            true,
          ),
        )
        .returningAll()
        .executeTakeFirstOrThrow()
      return domain
    }
    throw error
  }
}

export const update = async (
  organizationId: string,
  id: string,
  data: Omit<UpdateDBDomain, 'id' | 'organizationId' | 'createdAt'>,
): Promise<DBDomain | undefined> => {
  const updateData = withTimestamps(omitNullClientId(data))

  try {
    return await db
      .updateTable('domain')
      .set(updateData)
      .where('organizationId', '=', organizationId)
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirst()
  } catch (error) {
    if (isLegacyClientSchemaError(error)) {
      return await db
        .updateTable('domain')
        .set(withTimestamps(omitClientId(data)))
        .where('organizationId', '=', organizationId)
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirst()
    }
    throw error
  }
}

export const updateClientByIds = async (
  organizationId: string,
  ids: string[],
  clientId: string | null,
): Promise<DBDomain[]> => {
  if (ids.length === 0) return []

  try {
    return await db
      .updateTable('domain')
      .set(withTimestamps({ clientId }))
      .where('organizationId', '=', organizationId)
      .where('id', 'in', ids)
      .returningAll()
      .execute()
  } catch (error) {
    if (isLegacyClientSchemaError(error)) {
      return []
    }
    throw error
  }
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
  options?: {
    search?: string
    limit?: number
  },
): Promise<DomainWithInfrastructure[]> => {
  const inboxCounts = db
    .selectFrom('inbox')
    .where('inbox.organizationId', '=', organizationId)
    .select(['inbox.domainId', sql<number>`count(*)::int`.as('inbox_count')])
    .groupBy('inbox.domainId')
    .as('inbox_counts')

  const buildQuery = (
    includeClientFields: boolean,
    includeClientFilter: boolean,
  ) => {
    let query: any = db
      .selectFrom('domain')
      .innerJoin('server', 'domain.serverId', 'server.id')
      .leftJoin(inboxCounts, 'inbox_counts.domainId', 'domain.id')
      .where('domain.organizationId', '=', organizationId)

    if (includeClientFields) {
      query = query.leftJoin('client', 'domain.clientId', 'client.id')
    }

    if (serverId) {
      query = query.where('domain.serverId', '=', serverId)
    }

    if (clientId && includeClientFilter) {
      query = query.where('domain.clientId', '=', clientId)
    }

    const search = options?.search?.trim()
    if (search) {
      const term = `%${search}%`
      query = query.where((eb: any) =>
        eb.or([
          eb('domain.name', 'ilike', term),
          eb('server.name', 'ilike', term),
          eb('server.hostname', 'ilike', term),
          eb('server.ipAddress', 'ilike', term),
          ...(includeClientFields ? [eb('client.name', 'ilike', term)] : []),
        ]),
      )
    }

    if (options?.limit) {
      query = query.limit(options.limit)
    }

    return query
  }

  let domains: DomainWithInfrastructure[]

  try {
    domains = await buildQuery(true, true)
      .selectAll('domain')
      .select([
        'server.name as serverName',
        'server.hostname as serverHostname',
        'server.sshConfig as serverSshConfig',
        'client.name as clientName',
        'client.primaryDomain as clientPrimaryDomain',
        'client.privacyPolicyUrl as clientPrivacyPolicyUrl',
        'client.whoisStatus as clientWhoisStatus',
        sql<number>`coalesce(${sql.ref('inbox_counts.inbox_count')}, 0)`.as(
          'inboxCount',
        ),
      ])
      .orderBy('domain.createdAt', 'desc')
      .execute()
  } catch (error) {
    if (isLegacyClientSchemaError(error)) {
      domains = await buildQuery(false, false)
        .selectAll('domain')
        .select([
          'server.name as serverName',
          'server.hostname as serverHostname',
          'server.sshConfig as serverSshConfig',
          sql<string | null>`null`.as('clientName'),
          sql<string | null>`null`.as('clientPrimaryDomain'),
          sql<string | null>`null`.as('clientPrivacyPolicyUrl'),
          sql<string | null>`null`.as('clientWhoisStatus'),
          sql<number>`coalesce(${sql.ref('inbox_counts.inbox_count')}, 0)`.as(
            'inboxCount',
          ),
        ])
        .orderBy('domain.createdAt', 'desc')
        .execute()
    } else {
      throw error
    }
  }

  return domains
}

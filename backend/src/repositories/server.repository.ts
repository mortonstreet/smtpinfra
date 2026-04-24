import { db } from '@/lib/db'
import { sql, type SqlBool } from 'kysely'
import { asJsonb, withIdAndTimestamps, withTimestamps } from './utils'
import { DBServer, InsertDBServer, UpdateDBServer } from '@shared/db/src/types'
import {
  isLegacyClientSchemaError,
  omitClientId,
  omitNullClientId,
} from './clientSchemaCompat'

export const findAll = async (
  organizationId: string,
  clientId?: string,
  options?: {
    search?: string
    limit?: number
  },
): Promise<DBServer[]> => {
  try {
    let query = db
      .selectFrom('server')
      .where('organizationId', '=', organizationId)

    if (clientId) {
      query = query.where('clientId', '=', clientId)
    }

    const search = options?.search?.trim()
    if (search) {
      const term = `%${search}%`
      query = query.where((eb) =>
        eb.or([
          eb('name', 'ilike', term),
          eb('hostname', 'ilike', term),
          eb('ipAddress', 'ilike', term),
          eb('provider', 'ilike', term),
        ]),
      )
    }

    if (options?.limit) {
      query = query.limit(options.limit)
    }

    return await query.selectAll().orderBy('createdAt', 'desc').execute()
  } catch (error) {
    if (clientId && isLegacyClientSchemaError(error)) {
      let query = db
        .selectFrom('server')
        .where('organizationId', '=', organizationId)

      const search = options?.search?.trim()
      if (search) {
        const term = `%${search}%`
        query = query.where((eb) =>
          eb.or([
            eb('name', 'ilike', term),
            eb('hostname', 'ilike', term),
            eb('ipAddress', 'ilike', term),
            eb('provider', 'ilike', term),
          ]),
        )
      }

      if (options?.limit) {
        query = query.limit(options.limit)
      }

      return await query.selectAll().orderBy('createdAt', 'desc').execute()
    }
    throw error
  }
}

export const findById = async (
  organizationId: string,
  id: string,
): Promise<DBServer | undefined> => {
  return await db
    .selectFrom('server')
    .where('organizationId', '=', organizationId)
    .where('id', '=', id)
    .selectAll()
    .executeTakeFirst()
}

export const findByHostname = async (
  organizationId: string,
  hostname: string,
  excludeId?: string,
): Promise<DBServer | undefined> => {
  let query = db
    .selectFrom('server')
    .where('organizationId', '=', organizationId)
    .where(
      sql<SqlBool>`lower(trim(trailing '.' from btrim("hostname"))) = ${hostname}`,
    )

  if (excludeId) {
    query = query.where('id', '!=', excludeId)
  }

  return await query.selectAll().orderBy('createdAt', 'asc').executeTakeFirst()
}

export const findByHostnameGlobal = async (
  hostname: string,
  excludeId?: string,
): Promise<DBServer | undefined> => {
  let query = db
    .selectFrom('server')
    .where(
      sql<SqlBool>`lower(trim(trailing '.' from btrim("hostname"))) = ${hostname}`,
    )

  if (excludeId) {
    query = query.where('id', '!=', excludeId)
  }

  return await query.selectAll().orderBy('createdAt', 'asc').executeTakeFirst()
}

export const findByIpAddress = async (
  organizationId: string,
  ipAddress: string,
  excludeId?: string,
): Promise<DBServer | undefined> => {
  let query = db
    .selectFrom('server')
    .where('organizationId', '=', organizationId)
    .where(sql<SqlBool>`btrim("ipAddress") = ${ipAddress}`)

  if (excludeId) {
    query = query.where('id', '!=', excludeId)
  }

  return await query.selectAll().orderBy('createdAt', 'asc').executeTakeFirst()
}

export const findByIpAddressGlobal = async (
  ipAddress: string,
  excludeId?: string,
): Promise<DBServer | undefined> => {
  let query = db
    .selectFrom('server')
    .where(sql<SqlBool>`btrim("ipAddress") = ${ipAddress}`)

  if (excludeId) {
    query = query.where('id', '!=', excludeId)
  }

  return await query.selectAll().orderBy('createdAt', 'asc').executeTakeFirst()
}

export const create = async (
  data: Omit<InsertDBServer, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<DBServer> => {
  const insertData = withIdAndTimestamps(omitNullClientId(data), true)
  const insertPayload = {
    ...insertData,
    smtpConfig: asJsonb(insertData.smtpConfig),
    imapConfig: asJsonb(insertData.imapConfig),
    sshConfig: asJsonb(insertData.sshConfig),
  }

  try {
    const server = await db
      .insertInto('server')
      .values(insertPayload)
      .returningAll()
      .executeTakeFirstOrThrow()
    return server
  } catch (error) {
    if (isLegacyClientSchemaError(error)) {
      const legacyInsertData = withIdAndTimestamps(omitClientId(data), true)
      const server = await db
        .insertInto('server')
        .values({
          ...legacyInsertData,
          smtpConfig: asJsonb(legacyInsertData.smtpConfig),
          imapConfig: asJsonb(legacyInsertData.imapConfig),
          sshConfig: asJsonb(legacyInsertData.sshConfig),
        })
        .returningAll()
        .executeTakeFirstOrThrow()
      return server
    }
    throw error
  }
}

export const update = async (
  organizationId: string,
  id: string,
  data: Omit<UpdateDBServer, 'id' | 'organizationId' | 'createdAt'>,
): Promise<DBServer | undefined> => {
  const updateData = withTimestamps(omitNullClientId(data))
  const updatePayload = {
    ...updateData,
    ...(updateData.smtpConfig !== undefined
      ? { smtpConfig: asJsonb(updateData.smtpConfig) }
      : {}),
    ...(updateData.imapConfig !== undefined
      ? { imapConfig: asJsonb(updateData.imapConfig) }
      : {}),
    ...(updateData.sshConfig !== undefined
      ? { sshConfig: asJsonb(updateData.sshConfig) }
      : {}),
  }

  try {
    return await db
      .updateTable('server')
      .set(updatePayload)
      .where('organizationId', '=', organizationId)
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirst()
  } catch (error) {
    if (isLegacyClientSchemaError(error)) {
      const legacyUpdateData = withTimestamps(omitClientId(data))
      return await db
        .updateTable('server')
        .set({
          ...legacyUpdateData,
          ...(legacyUpdateData.smtpConfig !== undefined
            ? { smtpConfig: asJsonb(legacyUpdateData.smtpConfig) }
            : {}),
          ...(legacyUpdateData.imapConfig !== undefined
            ? { imapConfig: asJsonb(legacyUpdateData.imapConfig) }
            : {}),
          ...(legacyUpdateData.sshConfig !== undefined
            ? { sshConfig: asJsonb(legacyUpdateData.sshConfig) }
            : {}),
        })
        .where('organizationId', '=', organizationId)
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirst()
    }
    throw error
  }
}

export const remove = async (
  organizationId: string,
  id: string,
): Promise<boolean> => {
  const result = await db
    .deleteFrom('server')
    .where('organizationId', '=', organizationId)
    .where('id', '=', id)
    .executeTakeFirst()
  return result.numDeletedRows > 0n
}

export const updateStatus = async (
  organizationId: string,
  id: string,
  status: string,
  errorMessage?: string | null,
): Promise<DBServer | undefined> => {
  return await db
    .updateTable('server')
    .set({
      status,
      errorMessage,
      lastCheckedAt: new Date(),
      updatedAt: new Date(),
    })
    .where('organizationId', '=', organizationId)
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()
}

export const getServerWithCounts = async (
  organizationId: string,
  id: string,
) => {
  const server = await findById(organizationId, id)
  if (!server) return undefined

  const [serverWithCounts] = await addServerCounts(organizationId, [server])
  return serverWithCounts
}

export const getAllServersWithCounts = async (
  organizationId: string,
  clientId?: string,
  options?: {
    search?: string
    limit?: number
  },
) => {
  const servers = await findAll(organizationId, clientId, options)

  return addServerCounts(organizationId, servers)
}

type ServerCountRow = {
  serverId: string
  count: number
}

const toCountMap = (rows: ServerCountRow[]) =>
  new Map(rows.map((row) => [row.serverId, row.count]))

const addServerCounts = async <T extends DBServer>(
  organizationId: string,
  servers: T[],
) => {
  if (servers.length === 0) return []

  const serverIds = servers.map((server) => server.id)

  const ipCounts = await db
    .selectFrom('ip_address')
    .where('organizationId', '=', organizationId)
    .where('serverId', 'in', serverIds)
    .select(['serverId', sql<number>`count(*)::int`.as('count')])
    .groupBy('serverId')
    .execute()

  const domainCounts = await db
    .selectFrom('domain')
    .where('organizationId', '=', organizationId)
    .where('serverId', 'in', serverIds)
    .select(['serverId', sql<number>`count(*)::int`.as('count')])
    .groupBy('serverId')
    .execute()

  const inboxCounts = await db
    .selectFrom('inbox')
    .where('organizationId', '=', organizationId)
    .where('serverId', 'in', serverIds)
    .select(['serverId', sql<number>`count(*)::int`.as('count')])
    .groupBy('serverId')
    .execute()

  const ipCountMap = toCountMap(ipCounts)
  const domainCountMap = toCountMap(domainCounts)
  const inboxCountMap = toCountMap(inboxCounts)

  return servers.map((server) => ({
    ...server,
    ipCount: ipCountMap.get(server.id) ?? 0,
    domainCount: domainCountMap.get(server.id) ?? 0,
    inboxCount: inboxCountMap.get(server.id) ?? 0,
  }))
}

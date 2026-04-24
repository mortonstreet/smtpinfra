import { db } from '@/lib/db'
import { sql } from 'kysely'
import { asJsonb, withId, withIdAndTimestamps, withTimestamps } from './utils'
import type {
  DBDnsTarget,
  DBInfrastructureProvider,
  DBClientDnsNamespace,
  DBProvisioningJob,
  DBDeliverabilitySignal,
  InsertDBDnsTarget,
  InsertDBInfrastructureProvider,
  InsertDBClientDnsNamespace,
  InsertDBProvisioningJob,
  InsertDBDeliverabilitySignal,
  UpdateDBProvisioningJob,
} from '@shared/db/src/types'

export const listProviders = async (
  organizationId: string,
): Promise<DBInfrastructureProvider[]> => {
  return await db
    .selectFrom('infrastructure_provider')
    .where('organizationId', '=', organizationId)
    .selectAll()
    .orderBy('createdAt', 'desc')
    .execute()
}

export const findProviderById = async (
  organizationId: string,
  id: string,
): Promise<DBInfrastructureProvider | undefined> => {
  return await db
    .selectFrom('infrastructure_provider')
    .where('organizationId', '=', organizationId)
    .where('id', '=', id)
    .selectAll()
    .executeTakeFirst()
}

export const findActiveProvider = async (
  organizationId: string,
  provider: string,
): Promise<DBInfrastructureProvider | undefined> => {
  return await db
    .selectFrom('infrastructure_provider')
    .where('organizationId', '=', organizationId)
    .where('provider', '=', provider)
    .where('isActive', '=', true)
    .selectAll()
    .orderBy('createdAt', 'desc')
    .executeTakeFirst()
}

export const upsertProvider = async (
  data: Omit<InsertDBInfrastructureProvider, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<DBInfrastructureProvider> => {
  const insertData = withIdAndTimestamps(data, true)
  return await db
    .insertInto('infrastructure_provider')
    .values({
      ...insertData,
      config: asJsonb(insertData.config),
    })
    .onConflict((oc) =>
      oc.columns(['organizationId', 'provider', 'name']).doUpdateSet({
        encryptedApiKey: insertData.encryptedApiKey,
        config: asJsonb(insertData.config),
        isActive: insertData.isActive,
        lastVerifiedAt: insertData.lastVerifiedAt,
        updatedAt: insertData.updatedAt,
      }),
    )
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const markProviderVerified = async (
  organizationId: string,
  id: string,
): Promise<DBInfrastructureProvider | undefined> => {
  return await db
    .updateTable('infrastructure_provider')
    .set({ lastVerifiedAt: new Date(), isActive: true, updatedAt: new Date() })
    .where('organizationId', '=', organizationId)
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()
}

export const listDnsTargets = async (
  organizationId: string,
): Promise<DBDnsTarget[]> => {
  return await db
    .selectFrom('dns_target')
    .where('organizationId', '=', organizationId)
    .selectAll()
    .orderBy('isDefault', 'desc')
    .orderBy('createdAt', 'asc')
    .execute()
}

export const listActiveDnsTargets = async (
  organizationId: string,
): Promise<DBDnsTarget[]> => {
  return await db
    .selectFrom('dns_target')
    .where('organizationId', '=', organizationId)
    .where('isActive', '=', true)
    .selectAll()
    .orderBy('isDefault', 'desc')
    .orderBy('createdAt', 'asc')
    .execute()
}

export const upsertDnsTarget = async (
  data: Omit<InsertDBDnsTarget, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<DBDnsTarget> => {
  const insertData = withIdAndTimestamps(data, true)
  return await db
    .insertInto('dns_target')
    .values({
      ...insertData,
      metadata: asJsonb(insertData.metadata),
    })
    .onConflict((oc) =>
      oc.columns(['organizationId', 'name']).doUpdateSet({
        host: insertData.host,
        port: insertData.port,
        publicIp: insertData.publicIp,
        encryptedApiKey: insertData.encryptedApiKey,
        nameserverHost: insertData.nameserverHost,
        isActive: insertData.isActive,
        isDefault: insertData.isDefault,
        metadata: asJsonb(insertData.metadata),
        updatedAt: insertData.updatedAt,
      }),
    )
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const findClientDnsNamespace = async (
  organizationId: string,
  clientId: string,
): Promise<DBClientDnsNamespace | undefined> => {
  return await db
    .selectFrom('client_dns_namespace')
    .where('organizationId', '=', organizationId)
    .where('clientId', '=', clientId)
    .selectAll()
    .executeTakeFirst()
}

export const createClientDnsNamespace = async (
  data: Omit<InsertDBClientDnsNamespace, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<DBClientDnsNamespace> => {
  const insertData = withIdAndTimestamps(data, true)
  return await db
    .insertInto('client_dns_namespace')
    .values({
      ...insertData,
      nameservers: asJsonb(insertData.nameservers),
      metadata: asJsonb(insertData.metadata),
    })
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const updateClientDnsNamespace = async (
  organizationId: string,
  clientId: string,
  data: Partial<
    Omit<InsertDBClientDnsNamespace, 'id' | 'organizationId' | 'clientId'>
  >,
): Promise<DBClientDnsNamespace | undefined> => {
  const patch = withTimestamps({
    ...data,
    ...(data.nameservers !== undefined
      ? { nameservers: asJsonb(data.nameservers) }
      : {}),
    ...(data.metadata !== undefined
      ? { metadata: asJsonb(data.metadata) }
      : {}),
  })

  return await db
    .updateTable('client_dns_namespace')
    .set(patch)
    .where('organizationId', '=', organizationId)
    .where('clientId', '=', clientId)
    .returningAll()
    .executeTakeFirst()
}

export const reserveClientServerIteration = async (
  organizationId: string,
  clientId: string,
  label: string,
  minimumIteration: number,
): Promise<number> => {
  const now = new Date()
  const reservation = withId({
    organizationId,
    clientId,
    label,
    nextIteration: minimumIteration + 1,
    createdAt: now,
    updatedAt: now,
  })

  const result = await sql<{ nextIteration: number }>`
    insert into client_server_sequence (
      id,
      "organizationId",
      "clientId",
      label,
      "nextIteration",
      "createdAt",
      "updatedAt"
    )
    values (
      ${reservation.id},
      ${reservation.organizationId},
      ${reservation.clientId},
      ${reservation.label},
      ${reservation.nextIteration},
      ${reservation.createdAt},
      ${reservation.updatedAt}
    )
    on conflict ("organizationId", "clientId", label)
    do update set
      "nextIteration" = greatest(
        client_server_sequence."nextIteration",
        ${minimumIteration}
      ) + 1,
      "updatedAt" = ${now}
    returning "nextIteration"
  `.execute(db)

  const nextIteration = result.rows[0]?.nextIteration
  if (!nextIteration) {
    throw new Error('Failed to reserve client server hostname iteration')
  }

  return Number(nextIteration) - 1
}

export const createProvisioningJob = async (
  data: Omit<InsertDBProvisioningJob, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<DBProvisioningJob> => {
  const insertData = withIdAndTimestamps(data, true)
  return await db
    .insertInto('provisioning_job')
    .values({
      ...insertData,
      input: asJsonb(insertData.input),
      result: asJsonb(insertData.result),
    })
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const updateProvisioningJob = async (
  organizationId: string,
  id: string,
  data: Omit<
    UpdateDBProvisioningJob,
    'id' | 'organizationId' | 'createdAt' | 'updatedAt'
  >,
): Promise<DBProvisioningJob | undefined> => {
  const patch = withTimestamps({
    ...data,
    ...(data.input !== undefined ? { input: asJsonb(data.input) } : {}),
    ...(data.result !== undefined ? { result: asJsonb(data.result) } : {}),
  })

  return await db
    .updateTable('provisioning_job')
    .set(patch)
    .where('organizationId', '=', organizationId)
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()
}

export const findProvisioningJob = async (
  organizationId: string,
  id: string,
): Promise<DBProvisioningJob | undefined> => {
  return await db
    .selectFrom('provisioning_job')
    .where('organizationId', '=', organizationId)
    .where('id', '=', id)
    .selectAll()
    .executeTakeFirst()
}

export const listProvisioningJobs = async (
  organizationId: string,
  filters?: {
    clientId?: string
    serverId?: string
    status?: string
    limit?: number
  },
): Promise<DBProvisioningJob[]> => {
  let query = db
    .selectFrom('provisioning_job')
    .where('organizationId', '=', organizationId)

  if (filters?.clientId) query = query.where('clientId', '=', filters.clientId)
  if (filters?.serverId) query = query.where('serverId', '=', filters.serverId)
  if (filters?.status) query = query.where('status', '=', filters.status)

  return await query
    .selectAll()
    .orderBy('createdAt', 'desc')
    .limit(filters?.limit ?? 50)
    .execute()
}

export const createDeliverabilitySignal = async (
  data: Omit<InsertDBDeliverabilitySignal, 'id' | 'createdAt'>,
): Promise<DBDeliverabilitySignal> => {
  return await db
    .insertInto('deliverability_signal')
    .values({
      ...withId(data),
      dimensions: asJsonb(data.dimensions),
      createdAt: new Date(),
    })
    .returningAll()
    .executeTakeFirstOrThrow()
}

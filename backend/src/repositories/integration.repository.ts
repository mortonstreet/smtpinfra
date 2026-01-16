import { db } from '@/lib/db'
import { withId, withTimestamps } from './utils'
import { IntegrationProvider } from '@shared/types/src'

export const findByOrganizationId = async (organizationId: string) => {
  return await db
    .selectFrom('integration')
    .where('organizationId', '=', organizationId)
    .selectAll()
    .execute()
}

export const findByOrganizationAndProvider = async (
  organizationId: string,
  provider: IntegrationProvider,
) => {
  return await db
    .selectFrom('integration')
    .where('organizationId', '=', organizationId)
    .where('provider', '=', provider)
    .selectAll()
    .executeTakeFirst()
}

export const create = async (data: {
  organizationId: string
  provider: IntegrationProvider
  apiKey: string
}) => {
  return await db
    .insertInto('integration')
    .values({
      ...withId(data),
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const update = async (
  organizationId: string,
  provider: IntegrationProvider,
  data: Partial<{ apiKey: string; isActive: boolean; lastVerifiedAt: Date }>,
) => {
  return await db
    .updateTable('integration')
    .set(withTimestamps(data))
    .where('organizationId', '=', organizationId)
    .where('provider', '=', provider)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const deleteByOrganizationAndProvider = async (
  organizationId: string,
  provider: IntegrationProvider,
) => {
  return await db
    .deleteFrom('integration')
    .where('organizationId', '=', organizationId)
    .where('provider', '=', provider)
    .execute()
}

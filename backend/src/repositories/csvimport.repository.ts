import { db } from '@/lib/db'
import {
  DBCsvImport,
  InsertDBCsvImport,
  UpdateDBCsvImport,
  DBPagination,
  CsvImportStatus,
} from '@shared/db/src/types'
import { withId, withPagination } from './utils'

export const findAll = async (
  organizationId: string,
  listId?: string,
  pagination?: DBPagination,
) => {
  let query = db
    .selectFrom('csv_import')
    .where('organizationId', '=', organizationId)
    .selectAll()
    .orderBy('createdAt', 'desc')

  if (listId) {
    query = query.where('listId', '=', listId)
  }

  if (pagination) {
    query = withPagination(pagination, query)
  }

  return await query.execute()
}

export const findById = async (
  id: string,
  organizationId: string,
): Promise<DBCsvImport | undefined> => {
  return await db
    .selectFrom('csv_import')
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .selectAll()
    .executeTakeFirst()
}

export const findByIdOrThrow = async (
  id: string,
  organizationId: string,
): Promise<DBCsvImport> => {
  return await db
    .selectFrom('csv_import')
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .selectAll()
    .executeTakeFirstOrThrow()
}

export const create = async (
  data: Omit<InsertDBCsvImport, 'id' | 'createdAt'>,
): Promise<DBCsvImport> => {
  const insertData = {
    ...withId(data),
    createdAt: new Date(),
  }

  return await db
    .insertInto('csv_import')
    .values(insertData)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const update = async (
  id: string,
  organizationId: string,
  data: Partial<Omit<UpdateDBCsvImport, 'id' | 'createdAt'>>,
): Promise<DBCsvImport> => {
  return await db
    .updateTable('csv_import')
    .set(data)
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const updateStatus = async (
  id: string,
  organizationId: string,
  status: CsvImportStatus,
): Promise<DBCsvImport> => {
  const updateData: Partial<UpdateDBCsvImport> = { status }

  if (status === 'completed' || status === 'failed') {
    updateData.completedAt = new Date()
  }

  return await db
    .updateTable('csv_import')
    .set(updateData)
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const updateProgress = async (
  id: string,
  organizationId: string,
  progress: {
    processedRows?: number
    importedCount?: number
    skippedCount?: number
    duplicateCount?: number
    errorCount?: number
    errors?: object[]
  },
): Promise<DBCsvImport> => {
  return await db
    .updateTable('csv_import')
    .set(progress)
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const deleteById = async (
  id: string,
  organizationId: string,
): Promise<void> => {
  await db
    .deleteFrom('csv_import')
    .where('id', '=', id)
    .where('organizationId', '=', organizationId)
    .execute()
}

export const findPending = async (
  organizationId: string,
): Promise<DBCsvImport[]> => {
  return await db
    .selectFrom('csv_import')
    .where('organizationId', '=', organizationId)
    .where('status', '=', 'pending')
    .selectAll()
    .orderBy('createdAt', 'asc')
    .execute()
}

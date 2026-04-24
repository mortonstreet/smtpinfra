import { DBPagination } from '@shared/db/src/types'
import { v4 as uuidv4 } from 'uuid'
import { SelectQueryBuilder, sql } from 'kysely'

export const withId = <T extends object>(data: T): T & { id: string } => {
  return {
    ...data,
    id: uuidv4(),
  }
}

export function withTimestamps<T extends object>(
  data: T,
  isNew = false,
): T & { updatedAt: Date; createdAt?: Date } {
  return {
    ...data,
    ...(isNew && { createdAt: new Date() }),
    updatedAt: new Date(),
  }
}

export const withIdAndTimestamps = <T extends object>(
  data: T,
  isNew = false,
): T & { id: string; updatedAt: Date; createdAt?: Date } => {
  return withId(withTimestamps(data, isNew))
}

export const asJsonb = <T>(value: T) =>
  sql<T>`${JSON.stringify(value ?? null)}::jsonb`

export const withPagination = <T>(
  pagination: DBPagination,
  query: SelectQueryBuilder<any, any, T>,
) => {
  return query
    .limit(pagination.limit)
    .offset((pagination.page - 1) * pagination.limit)
}

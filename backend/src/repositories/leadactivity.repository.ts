import { db } from '@/lib/db'
import {
  DBLeadActivity,
  InsertDBLeadActivity,
  DBPagination,
  LeadActivityType,
} from '@shared/db/src/types'
import { withId, withPagination } from './utils'

export const findByLeadId = async (
  leadId: string,
  pagination?: DBPagination,
) => {
  let query = db
    .selectFrom('lead_activity')
    .where('leadId', '=', leadId)
    .selectAll()
    .orderBy('createdAt', 'desc')

  if (pagination) {
    query = withPagination(pagination, query)
  }

  return await query.execute()
}

export const countByLeadId = async (leadId: string) => {
  const result = await db
    .selectFrom('lead_activity')
    .where('leadId', '=', leadId)
    .select(db.fn.count('id').as('count'))
    .executeTakeFirstOrThrow()

  return Number(result.count)
}

export const create = async (
  data: Omit<InsertDBLeadActivity, 'id' | 'createdAt'>,
): Promise<DBLeadActivity> => {
  const insertData = {
    ...withId(data),
    createdAt: new Date(),
  }

  return await db
    .insertInto('lead_activity')
    .values(insertData)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const createMany = async (
  activities: Omit<InsertDBLeadActivity, 'id' | 'createdAt'>[],
): Promise<DBLeadActivity[]> => {
  if (activities.length === 0) return []

  const insertData = activities.map((activity) => ({
    ...withId(activity),
    createdAt: new Date(),
  }))

  return await db
    .insertInto('lead_activity')
    .values(insertData)
    .returningAll()
    .execute()
}

export const logImported = async (
  leadId: string,
  source?: string,
): Promise<DBLeadActivity> => {
  return await create({
    leadId,
    type: 'imported',
    metadata: source ? { source } : {},
  })
}

export const logStatusChanged = async (
  leadId: string,
  oldStatus: string,
  newStatus: string,
): Promise<DBLeadActivity> => {
  return await create({
    leadId,
    type: 'status_changed',
    metadata: { oldStatus, newStatus },
  })
}

export const logEmailed = async (
  leadId: string,
  campaignId: string,
): Promise<DBLeadActivity> => {
  return await create({
    leadId,
    type: 'emailed',
    campaignId,
    metadata: {},
  })
}

export const logOpened = async (
  leadId: string,
  campaignId?: string,
): Promise<DBLeadActivity> => {
  return await create({
    leadId,
    type: 'opened',
    campaignId,
    metadata: {},
  })
}

export const logClicked = async (
  leadId: string,
  campaignId?: string,
  url?: string,
): Promise<DBLeadActivity> => {
  return await create({
    leadId,
    type: 'clicked',
    campaignId,
    metadata: url ? { url } : {},
  })
}

export const logReplied = async (
  leadId: string,
  campaignId?: string,
): Promise<DBLeadActivity> => {
  return await create({
    leadId,
    type: 'replied',
    campaignId,
    metadata: {},
  })
}

export const logBounced = async (
  leadId: string,
  campaignId?: string,
  bounceType?: string,
): Promise<DBLeadActivity> => {
  return await create({
    leadId,
    type: 'bounced',
    campaignId,
    metadata: bounceType ? { bounceType } : {},
  })
}

export const logUnsubscribed = async (
  leadId: string,
  campaignId?: string,
  reason?: string,
): Promise<DBLeadActivity> => {
  return await create({
    leadId,
    type: 'unsubscribed',
    campaignId,
    metadata: reason ? { reason } : {},
  })
}

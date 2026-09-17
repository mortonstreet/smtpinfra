import { db } from '@/lib/db'
import { sql } from 'kysely'
import { withIdAndTimestamps, withTimestamps, withId } from './utils'
import {
  DBCampaign,
  DBSequence,
  DBSequenceVariant,
  DBCampaignInbox,
  DBCampaignLead,
  DBEmail,
  InsertDBCampaign,
  InsertDBSequence,
  InsertDBSequenceVariant,
  InsertDBCampaignInbox,
  InsertDBCampaignLead,
  InsertDBEmail,
  UpdateDBCampaign,
  UpdateDBSequence,
  UpdateDBSequenceVariant,
  UpdateDBCampaignLead,
  UpdateDBEmail,
  CampaignStatus,
  CampaignLeadStatus,
  CampaignStats,
  SequenceStats,
  ExtendedCampaignStats,
  ReplyClassification,
} from '@shared/db/src/types'
import {
  PaginationRequest,
  PaginatedResponse,
  CampaignWithRelations,
  SequenceWithVariants,
  CampaignLeadWithData,
} from '@shared/types/src'

// =====================
// Campaign CRUD
// =====================

export const findByOrganizationId = async (
  organizationId: string,
  options: PaginationRequest & { status?: CampaignStatus; search?: string },
): Promise<PaginatedResponse<CampaignWithRelations>> => {
  let query = db
    .selectFrom('campaign')
    .where('organizationId', '=', organizationId)

  if (options.status) {
    query = query.where('status', '=', options.status)
  }

  if (options.search) {
    query = query.where('name', 'ilike', `%${options.search}%`)
  }

  // Get total count
  const countResult = await query
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()
  const total = countResult?.count ?? 0

  // Get paginated results
  const campaigns = await query
    .selectAll()
    .orderBy('createdAt', 'desc')
    .limit(options.limit)
    .offset((options.page - 1) * options.limit)
    .execute()

  // Get additional data for each campaign
  const campaignsWithRelations: CampaignWithRelations[] = await Promise.all(
    campaigns.map(async (campaign) => {
      const [inboxCount, leadCount, list] = await Promise.all([
        db
          .selectFrom('campaign_inbox')
          .where('campaignId', '=', campaign.id)
          .select(sql<number>`count(*)::int`.as('count'))
          .executeTakeFirst()
          .then((r) => r?.count ?? 0),
        db
          .selectFrom('campaign_lead')
          .where('campaignId', '=', campaign.id)
          .select(sql<number>`count(*)::int`.as('count'))
          .executeTakeFirst()
          .then((r) => r?.count ?? 0),
        campaign.listId
          ? db
              .selectFrom('list')
              .where('id', '=', campaign.listId)
              .select(['id', 'name', 'leadCount'])
              .executeTakeFirst()
          : null,
      ])

      return {
        ...campaign,
        inboxCount,
        leadCount,
        list,
      }
    }),
  )

  const totalPages = Math.ceil(total / options.limit)
  return {
    data: campaignsWithRelations,
    pagination: {
      page: options.page,
      limit: options.limit,
      total,
      totalPages,
      hasNextPage: options.page < totalPages,
      hasPrevPage: options.page > 1,
    },
  }
}

export const findById = async (
  id: string,
): Promise<CampaignWithRelations | undefined> => {
  const campaign = await db
    .selectFrom('campaign')
    .where('id', '=', id)
    .selectAll()
    .executeTakeFirst()

  if (!campaign) return undefined

  const [sequences, inboxCount, leadCount, list] = await Promise.all([
    findSequencesByCampaignId(id),
    db
      .selectFrom('campaign_inbox')
      .where('campaignId', '=', id)
      .select(sql<number>`count(*)::int`.as('count'))
      .executeTakeFirst()
      .then((r) => r?.count ?? 0),
    db
      .selectFrom('campaign_lead')
      .where('campaignId', '=', id)
      .select(sql<number>`count(*)::int`.as('count'))
      .executeTakeFirst()
      .then((r) => r?.count ?? 0),
    campaign.listId
      ? db
          .selectFrom('list')
          .where('id', '=', campaign.listId)
          .select(['id', 'name', 'leadCount'])
          .executeTakeFirst()
      : null,
  ])

  return {
    ...campaign,
    sequences,
    inboxCount,
    leadCount,
    list,
  }
}

export const create = async (
  data: Omit<InsertDBCampaign, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<DBCampaign> => {
  const result = await db
    .insertInto('campaign')
    .values(withIdAndTimestamps(data, true))
    .returningAll()
    .executeTakeFirstOrThrow()

  return result
}

export const update = async (
  id: string,
  data: UpdateDBCampaign,
): Promise<DBCampaign | undefined> => {
  return db
    .updateTable('campaign')
    .set({ ...data, updatedAt: new Date() })
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()
}

export const deleteById = async (id: string): Promise<void> => {
  await db.deleteFrom('campaign').where('id', '=', id).execute()
}

export const updateStatus = async (
  id: string,
  status: CampaignStatus,
  additionalFields?: Partial<
    Pick<DBCampaign, 'startedAt' | 'pausedAt' | 'completedAt'>
  >,
): Promise<DBCampaign | undefined> => {
  return db
    .updateTable('campaign')
    .set({
      status,
      ...additionalFields,
      updatedAt: new Date(),
    })
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()
}

export const updateStats = async (
  id: string,
  stats: CampaignStats,
): Promise<DBCampaign | undefined> => {
  return db
    .updateTable('campaign')
    .set({
      stats: JSON.stringify(stats),
      updatedAt: new Date(),
    })
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()
}

// =====================
// Sequences
// =====================

export const findSequencesByCampaignId = async (
  campaignId: string,
): Promise<SequenceWithVariants[]> => {
  const sequences = await db
    .selectFrom('sequence')
    .where('campaignId', '=', campaignId)
    .orderBy('stepNumber', 'asc')
    .selectAll()
    .execute()

  const sequencesWithVariants: SequenceWithVariants[] = await Promise.all(
    sequences.map(async (sequence) => {
      const variants = await db
        .selectFrom('sequence_variant')
        .where('sequenceId', '=', sequence.id)
        .orderBy('label', 'asc')
        .selectAll()
        .execute()

      return {
        ...sequence,
        variants,
      }
    }),
  )

  return sequencesWithVariants
}

export const findSequenceById = async (
  id: string,
): Promise<DBSequence | undefined> => {
  return db
    .selectFrom('sequence')
    .where('id', '=', id)
    .selectAll()
    .executeTakeFirst()
}

export const createSequence = async (
  data: Omit<InsertDBSequence, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<DBSequence> => {
  return db
    .insertInto('sequence')
    .values(withIdAndTimestamps(data, true))
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const updateSequence = async (
  id: string,
  data: UpdateDBSequence,
): Promise<DBSequence | undefined> => {
  return db
    .updateTable('sequence')
    .set({ ...data, updatedAt: new Date() })
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()
}

export const deleteSequence = async (id: string): Promise<void> => {
  await db.deleteFrom('sequence').where('id', '=', id).execute()
}

export const deleteSequencesByCampaignId = async (
  campaignId: string,
): Promise<void> => {
  await db.deleteFrom('sequence').where('campaignId', '=', campaignId).execute()
}

export const updateSequenceStats = async (
  id: string,
  stats: SequenceStats,
): Promise<DBSequence | undefined> => {
  return db
    .updateTable('sequence')
    .set({
      stats: JSON.stringify(stats),
      updatedAt: new Date(),
    })
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()
}

// =====================
// Variants
// =====================

export const findVariantById = async (
  id: string,
): Promise<DBSequenceVariant | undefined> => {
  return db
    .selectFrom('sequence_variant')
    .where('id', '=', id)
    .selectAll()
    .executeTakeFirst()
}

export const findVariantsBySequenceId = async (
  sequenceId: string,
): Promise<DBSequenceVariant[]> => {
  return db
    .selectFrom('sequence_variant')
    .where('sequenceId', '=', sequenceId)
    .orderBy('label', 'asc')
    .selectAll()
    .execute()
}

export const createVariant = async (
  data: Omit<InsertDBSequenceVariant, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<DBSequenceVariant> => {
  return db
    .insertInto('sequence_variant')
    .values(withIdAndTimestamps(data, true))
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const updateVariant = async (
  id: string,
  data: UpdateDBSequenceVariant,
): Promise<DBSequenceVariant | undefined> => {
  return db
    .updateTable('sequence_variant')
    .set({ ...data, updatedAt: new Date() })
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()
}

export const deleteVariant = async (id: string): Promise<void> => {
  await db.deleteFrom('sequence_variant').where('id', '=', id).execute()
}

export const deleteVariantsBySequenceId = async (
  sequenceId: string,
): Promise<void> => {
  await db
    .deleteFrom('sequence_variant')
    .where('sequenceId', '=', sequenceId)
    .execute()
}

// =====================
// Campaign Inboxes
// =====================

export const findCampaignInboxes = async (
  campaignId: string,
): Promise<DBCampaignInbox[]> => {
  return db
    .selectFrom('campaign_inbox')
    .where('campaignId', '=', campaignId)
    .selectAll()
    .execute()
}

export const findCampaignInboxById = async (
  campaignId: string,
  inboxId: string,
): Promise<DBCampaignInbox | undefined> => {
  return db
    .selectFrom('campaign_inbox')
    .where('campaignId', '=', campaignId)
    .where('inboxId', '=', inboxId)
    .selectAll()
    .executeTakeFirst()
}

export const createCampaignInbox = async (
  data: Omit<InsertDBCampaignInbox, 'id' | 'createdAt'>,
): Promise<DBCampaignInbox> => {
  return db
    .insertInto('campaign_inbox')
    .values({
      ...withId(data),
      createdAt: new Date(),
    })
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const createCampaignInboxes = async (
  campaignId: string,
  inboxIds: string[],
): Promise<DBCampaignInbox[]> => {
  const values = inboxIds.map((inboxId) => ({
    ...withId({ campaignId, inboxId, isActive: true }),
    createdAt: new Date(),
  }))

  return db
    .insertInto('campaign_inbox')
    .values(values)
    .onConflict((oc) => oc.columns(['campaignId', 'inboxId']).doNothing())
    .returningAll()
    .execute()
}

export const deleteCampaignInbox = async (
  campaignId: string,
  inboxId: string,
): Promise<void> => {
  await db
    .deleteFrom('campaign_inbox')
    .where('campaignId', '=', campaignId)
    .where('inboxId', '=', inboxId)
    .execute()
}

export const deleteCampaignInboxesByCampaignId = async (
  campaignId: string,
): Promise<void> => {
  await db
    .deleteFrom('campaign_inbox')
    .where('campaignId', '=', campaignId)
    .execute()
}

// =====================
// Campaign Leads
// =====================

export const findCampaignLeads = async (
  campaignId: string,
  options: PaginationRequest & { status?: CampaignLeadStatus },
): Promise<PaginatedResponse<CampaignLeadWithData>> => {
  let query = db
    .selectFrom('campaign_lead')
    .innerJoin('lead', 'lead.id', 'campaign_lead.leadId')
    .where('campaign_lead.campaignId', '=', campaignId)
    .orderBy('campaign_lead.createdAt', 'desc')

  if (options.status) {
    query = query.where('campaign_lead.status', '=', options.status)
  }

  const countResult = await db
    .selectFrom('campaign_lead')
    .where('campaignId', '=', campaignId)
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()
  const total = countResult?.count ?? 0

  const results = await query
    .select([
      'campaign_lead.id',
      'campaign_lead.campaignId',
      'campaign_lead.leadId',
      'campaign_lead.status',
      'campaign_lead.currentStep',
      'campaign_lead.nextSendAt',
      'campaign_lead.completedAt',
      'campaign_lead.createdAt',
      'campaign_lead.updatedAt',
      'lead.email',
      'lead.firstName',
      'lead.lastName',
      'lead.company',
    ])
    .limit(options.limit)
    .offset((options.page - 1) * options.limit)
    .execute()

  const data: CampaignLeadWithData[] = results.map((r) => ({
    id: r.id,
    campaignId: r.campaignId,
    leadId: r.leadId,
    status: r.status,
    currentStep: r.currentStep,
    nextSendAt: r.nextSendAt,
    completedAt: r.completedAt,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    lead: {
      id: r.leadId,
      email: r.email,
      firstName: r.firstName,
      lastName: r.lastName,
      company: r.company,
    },
  }))

  const totalPages = Math.ceil(total / options.limit)
  return {
    data,
    pagination: {
      page: options.page,
      limit: options.limit,
      total,
      totalPages,
      hasNextPage: options.page < totalPages,
      hasPrevPage: options.page > 1,
    },
  }
}

export const findCampaignLeadById = async (
  campaignId: string,
  leadId: string,
): Promise<DBCampaignLead | undefined> => {
  return db
    .selectFrom('campaign_lead')
    .where('campaignId', '=', campaignId)
    .where('leadId', '=', leadId)
    .selectAll()
    .executeTakeFirst()
}

export const findLeadsToSend = async (
  campaignId: string,
  limit: number,
): Promise<DBCampaignLead[]> => {
  return db
    .selectFrom('campaign_lead')
    .where('campaignId', '=', campaignId)
    .where('status', 'in', ['queued', 'in_progress'])
    .where((eb) =>
      eb.or([eb('nextSendAt', 'is', null), eb('nextSendAt', '<=', new Date())]),
    )
    .orderBy('nextSendAt', 'asc')
    .limit(limit)
    .selectAll()
    .execute()
}

export const createCampaignLead = async (
  data: Omit<InsertDBCampaignLead, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<DBCampaignLead> => {
  return db
    .insertInto('campaign_lead')
    .values(withIdAndTimestamps(data, true))
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const createCampaignLeadsFromList = async (
  campaignId: string,
  listId: string,
): Promise<number> => {
  // Get all leads from the list that aren't already in the campaign
  const result = await db
    .insertInto('campaign_lead')
    .columns([
      'id',
      'campaignId',
      'leadId',
      'status',
      'currentStep',
      'createdAt',
      'updatedAt',
    ])
    .expression(
      db
        .selectFrom('lead')
        .leftJoin('campaign_lead', (join) =>
          join
            .onRef('campaign_lead.leadId', '=', 'lead.id')
            .on('campaign_lead.campaignId', '=', campaignId),
        )
        .where('lead.listId', '=', listId)
        .where('campaign_lead.id', 'is', null)
        .select([
          sql`gen_random_uuid()`.as('id'),
          sql`${campaignId}`.as('campaignId'),
          'lead.id as leadId',
          sql`'queued'`.as('status'),
          sql`0`.as('currentStep'),
          sql`now()`.as('createdAt'),
          sql`now()`.as('updatedAt'),
        ]),
    )
    .onConflict((oc) => oc.columns(['campaignId', 'leadId']).doNothing())
    .execute()

  return Number(result[0]?.numInsertedOrUpdatedRows ?? 0)
}

export const updateCampaignLead = async (
  id: string,
  data: UpdateDBCampaignLead,
): Promise<DBCampaignLead | undefined> => {
  return db
    .updateTable('campaign_lead')
    .set({ ...data, updatedAt: new Date() })
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()
}

export const updateCampaignLeadStatus = async (
  campaignId: string,
  leadId: string,
  status: CampaignLeadStatus,
): Promise<DBCampaignLead | undefined> => {
  return db
    .updateTable('campaign_lead')
    .set({ status, updatedAt: new Date() })
    .where('campaignId', '=', campaignId)
    .where('leadId', '=', leadId)
    .returningAll()
    .executeTakeFirst()
}

export const deleteCampaignLeadsByCampaignId = async (
  campaignId: string,
): Promise<void> => {
  await db
    .deleteFrom('campaign_lead')
    .where('campaignId', '=', campaignId)
    .execute()
}

// =====================
// Emails
// =====================

export const findEmailById = async (
  id: string,
): Promise<DBEmail | undefined> => {
  return db
    .selectFrom('email')
    .where('id', '=', id)
    .selectAll()
    .executeTakeFirst()
}

export const findEmailsByCampaignId = async (
  campaignId: string,
  options: PaginationRequest,
): Promise<PaginatedResponse<DBEmail>> => {
  const countResult = await db
    .selectFrom('email')
    .where('campaignId', '=', campaignId)
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()
  const total = countResult?.count ?? 0

  const data = await db
    .selectFrom('email')
    .where('campaignId', '=', campaignId)
    .orderBy('createdAt', 'desc')
    .limit(options.limit)
    .offset((options.page - 1) * options.limit)
    .selectAll()
    .execute()

  const totalPages = Math.ceil(total / options.limit)
  return {
    data,
    pagination: {
      page: options.page,
      limit: options.limit,
      total,
      totalPages,
      hasNextPage: options.page < totalPages,
      hasPrevPage: options.page > 1,
    },
  }
}

export const createEmail = async (
  data: Omit<InsertDBEmail, 'id' | 'createdAt'>,
): Promise<DBEmail> => {
  return db
    .insertInto('email')
    .values({
      ...withId(data),
      createdAt: new Date(),
    })
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const updateEmail = async (
  id: string,
  data: UpdateDBEmail,
): Promise<DBEmail | undefined> => {
  return db
    .updateTable('email')
    .set(data)
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()
}

/**
 * Resolve the campaign send that a bounce refers to.
 *
 * Bounces almost never echo the original Message-ID (measured: 2 of 300 on
 * this infrastructure), so match on the recipient the DSN reported plus the
 * mailbox that received the bounce, taking the most recent send at or before
 * the bounce arrived.
 */
export const findSentEmailForBounce = async (
  organizationId: string,
  recipientEmail: string,
  inboxId: string,
  bouncedAt: Date,
): Promise<DBEmail | undefined> => {
  return db
    .selectFrom('email')
    .where('organizationId', '=', organizationId)
    .where('inboxId', '=', inboxId)
    .where(sql<boolean>`lower("toAddress") = ${recipientEmail.toLowerCase()}`)
    .where('sentAt', 'is not', null)
    .where('sentAt', '<=', bouncedAt)
    .orderBy('sentAt', 'desc')
    .selectAll()
    .executeTakeFirst()
}

// =====================
// Statistics
// =====================

export const getCampaignStats = async (
  campaignId: string,
): Promise<CampaignStats> => {
  const [leadStats, emailStats] = await Promise.all([
    // Lead stats
    db
      .selectFrom('campaign_lead')
      .where('campaignId', '=', campaignId)
      .select([
        sql<number>`count(*)::int`.as('total'),
        sql<number>`count(*) filter (where status = 'queued')::int`.as(
          'queued',
        ),
        sql<number>`count(*) filter (where status = 'completed')::int`.as(
          'completed',
        ),
        sql<number>`count(*) filter (where status = 'replied')::int`.as(
          'replied',
        ),
        sql<number>`count(*) filter (where status = 'bounced')::int`.as(
          'bounced',
        ),
        sql<number>`count(*) filter (where status = 'unsubscribed')::int`.as(
          'unsubscribed',
        ),
      ])
      .executeTakeFirst(),
    // Email stats
    db
      .selectFrom('email')
      .where('campaignId', '=', campaignId)
      .select([
        sql<number>`count(*) filter (where status in ('sent', 'delivered', 'opened', 'clicked', 'replied'))::int`.as(
          'sent',
        ),
        sql<number>`count(*) filter (where status in ('delivered', 'opened', 'clicked', 'replied'))::int`.as(
          'delivered',
        ),
        sql<number>`count(*) filter (where "openedAt" is not null)::int`.as(
          'opened',
        ),
        sql<number>`count(*) filter (where "clickedAt" is not null)::int`.as(
          'clicked',
        ),
        sql<number>`count(*) filter (where "repliedAt" is not null)::int`.as(
          'replied',
        ),
        sql<number>`count(*) filter (where status = 'bounced')::int`.as(
          'bounced',
        ),
      ])
      .executeTakeFirst(),
  ])

  const totalLeads = leadStats?.total ?? 0
  const sent = emailStats?.sent ?? 0
  const delivered = emailStats?.delivered ?? 0
  const opened = emailStats?.opened ?? 0
  const clicked = emailStats?.clicked ?? 0
  const replied = emailStats?.replied ?? 0
  const bounced = emailStats?.bounced ?? 0

  return {
    totalLeads,
    queued: leadStats?.queued ?? 0,
    sent,
    delivered,
    opened,
    clicked,
    replied,
    bounced,
    unsubscribed: leadStats?.unsubscribed ?? 0,
    openRate: delivered > 0 ? (opened / delivered) * 100 : 0,
    clickRate: delivered > 0 ? (clicked / delivered) * 100 : 0,
    replyRate: delivered > 0 ? (replied / delivered) * 100 : 0,
    bounceRate: sent > 0 ? (bounced / sent) * 100 : 0,
  }
}

export const getSequenceStats = async (
  campaignId: string,
): Promise<
  { sequenceId: string; stepNumber: number; stats: SequenceStats }[]
> => {
  const sequences = await db
    .selectFrom('sequence')
    .where('campaignId', '=', campaignId)
    .select(['id', 'stepNumber'])
    .execute()

  return Promise.all(
    sequences.map(async (seq) => {
      const stats = await db
        .selectFrom('email')
        .where('sequenceId', '=', seq.id)
        .select([
          sql<number>`count(*) filter (where status in ('sent', 'delivered', 'opened', 'clicked', 'replied'))::int`.as(
            'sent',
          ),
          sql<number>`count(*) filter (where status in ('delivered', 'opened', 'clicked', 'replied'))::int`.as(
            'delivered',
          ),
          sql<number>`count(*) filter (where "openedAt" is not null)::int`.as(
            'opened',
          ),
          sql<number>`count(*) filter (where "clickedAt" is not null)::int`.as(
            'clicked',
          ),
          sql<number>`count(*) filter (where "repliedAt" is not null)::int`.as(
            'replied',
          ),
          sql<number>`count(*) filter (where status = 'bounced')::int`.as(
            'bounced',
          ),
        ])
        .executeTakeFirst()

      return {
        sequenceId: seq.id,
        stepNumber: seq.stepNumber,
        stats: {
          sent: stats?.sent ?? 0,
          delivered: stats?.delivered ?? 0,
          opened: stats?.opened ?? 0,
          clicked: stats?.clicked ?? 0,
          replied: stats?.replied ?? 0,
          bounced: stats?.bounced ?? 0,
        },
      }
    }),
  )
}

export const getVariantStats = async (
  campaignId: string,
): Promise<
  {
    variantId: string
    sequenceId: string
    label: string
    stats: SequenceStats
  }[]
> => {
  const variants = await db
    .selectFrom('sequence_variant')
    .innerJoin('sequence', 'sequence.id', 'sequence_variant.sequenceId')
    .where('sequence.campaignId', '=', campaignId)
    .select([
      'sequence_variant.id',
      'sequence_variant.sequenceId',
      'sequence_variant.label',
    ])
    .execute()

  return Promise.all(
    variants.map(async (variant) => {
      const stats = await db
        .selectFrom('email')
        .where('variantId', '=', variant.id)
        .select([
          sql<number>`count(*) filter (where status in ('sent', 'delivered', 'opened', 'clicked', 'replied'))::int`.as(
            'sent',
          ),
          sql<number>`count(*) filter (where status in ('delivered', 'opened', 'clicked', 'replied'))::int`.as(
            'delivered',
          ),
          sql<number>`count(*) filter (where "openedAt" is not null)::int`.as(
            'opened',
          ),
          sql<number>`count(*) filter (where "clickedAt" is not null)::int`.as(
            'clicked',
          ),
          sql<number>`count(*) filter (where "repliedAt" is not null)::int`.as(
            'replied',
          ),
          sql<number>`count(*) filter (where status = 'bounced')::int`.as(
            'bounced',
          ),
        ])
        .executeTakeFirst()

      return {
        variantId: variant.id,
        sequenceId: variant.sequenceId,
        label: variant.label,
        stats: {
          sent: stats?.sent ?? 0,
          delivered: stats?.delivered ?? 0,
          opened: stats?.opened ?? 0,
          clicked: stats?.clicked ?? 0,
          replied: stats?.replied ?? 0,
          bounced: stats?.bounced ?? 0,
        },
      }
    }),
  )
}

export const getTimelineStats = async (
  campaignId: string,
  startDate: Date,
  endDate: Date,
  interval: 'hour' | 'day' | 'week',
): Promise<
  {
    timestamp: string
    sent: number
    delivered: number
    opened: number
    clicked: number
    replied: number
    bounced: number
  }[]
> => {
  const truncFn =
    interval === 'hour' ? 'hour' : interval === 'day' ? 'day' : 'week'

  const results = await db
    .selectFrom('email')
    .where('campaignId', '=', campaignId)
    .where('createdAt', '>=', startDate)
    .where('createdAt', '<=', endDate)
    .select([
      sql<string>`date_trunc(${sql.raw(`'${truncFn}'`)}, "createdAt")::text`.as(
        'timestamp',
      ),
      sql<number>`count(*) filter (where status in ('sent', 'delivered', 'opened', 'clicked', 'replied'))::int`.as(
        'sent',
      ),
      sql<number>`count(*) filter (where status in ('delivered', 'opened', 'clicked', 'replied'))::int`.as(
        'delivered',
      ),
      sql<number>`count(*) filter (where "openedAt" is not null)::int`.as(
        'opened',
      ),
      sql<number>`count(*) filter (where "clickedAt" is not null)::int`.as(
        'clicked',
      ),
      sql<number>`count(*) filter (where "repliedAt" is not null)::int`.as(
        'replied',
      ),
      sql<number>`count(*) filter (where status = 'bounced')::int`.as(
        'bounced',
      ),
    ])
    .groupBy(sql`date_trunc(${sql.raw(`'${truncFn}'`)}, "createdAt")`)
    .orderBy('timestamp', 'asc')
    .execute()

  return results.map((r) => ({
    timestamp: r.timestamp,
    sent: r.sent,
    delivered: r.delivered,
    opened: r.opened,
    clicked: r.clicked,
    replied: r.replied,
    bounced: r.bounced,
  }))
}

// =====================
// Inbox Selection for Sending
// =====================

export const getAvailableInboxesForCampaign = async (
  campaignId: string,
): Promise<string[]> => {
  const inboxes = await db
    .selectFrom('campaign_inbox')
    .innerJoin('inbox', 'inbox.id', 'campaign_inbox.inboxId')
    .where('campaign_inbox.campaignId', '=', campaignId)
    .where('campaign_inbox.isActive', '=', true)
    .where('inbox.status', '=', 'active')
    .select('inbox.id')
    .execute()

  return inboxes.map((i) => i.id)
}

export const getInboxSendCountToday = async (
  inboxId: string,
): Promise<number> => {
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const result = await db
    .selectFrom('email')
    .where('inboxId', '=', inboxId)
    .where('sentAt', '>=', today)
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()

  return result?.count ?? 0
}

export const getInboxSendCountLastHour = async (
  inboxId: string,
): Promise<number> => {
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000)

  const result = await db
    .selectFrom('email')
    .where('inboxId', '=', inboxId)
    .where('sentAt', '>=', oneHourAgo)
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()

  return result?.count ?? 0
}

// =====================
// Extended Statistics (with unique counts and reply classification)
// =====================

export const getExtendedCampaignStats = async (
  campaignId: string,
): Promise<ExtendedCampaignStats> => {
  const [baseStats, uniqueStats, classificationStats, dealValueStats] =
    await Promise.all([
      // Base campaign stats
      getCampaignStats(campaignId),
      // Unique counts using DISTINCT on leadId
      db
        .selectFrom('email')
        .where('campaignId', '=', campaignId)
        .select([
          sql<number>`count(distinct "leadId") filter (where status in ('sent', 'delivered', 'opened', 'clicked', 'replied'))::int`.as(
            'uniqueContacted',
          ),
          sql<number>`count(distinct "leadId") filter (where "repliedAt" is not null)::int`.as(
            'uniqueReplied',
          ),
          sql<number>`count(distinct "leadId") filter (where "repliedAt" is not null and "replyClassification" = 'ooo')::int`.as(
            'uniqueRepliedWithOOO',
          ),
          sql<number>`count(distinct "leadId") filter (where "repliedAt" is not null and "replyClassification" = 'positive')::int`.as(
            'uniquePositiveReplies',
          ),
        ])
        .executeTakeFirst(),
      // Classification counts
      db
        .selectFrom('email')
        .where('campaignId', '=', campaignId)
        .where('repliedAt', 'is not', null)
        .select([
          sql<number>`count(*) filter (where "replyClassification" = 'ooo')::int`.as(
            'oooCount',
          ),
          sql<number>`count(*) filter (where "replyClassification" = 'positive')::int`.as(
            'positiveCount',
          ),
          sql<number>`count(*) filter (where "replyClassification" = 'negative')::int`.as(
            'negativeCount',
          ),
          sql<number>`count(*) filter (where "replyClassification" = 'neutral')::int`.as(
            'neutralCount',
          ),
        ])
        .executeTakeFirst(),
      // Total deal value from leads that replied positively
      db
        .selectFrom('email')
        .innerJoin('lead', 'lead.id', 'email.leadId')
        .where('email.campaignId', '=', campaignId)
        .where('email.repliedAt', 'is not', null)
        .where('email.replyClassification', '=', 'positive')
        .select(
          sql<number>`coalesce(sum(lead."dealValue"), 0)::float`.as(
            'totalDealValue',
          ),
        )
        .executeTakeFirst(),
    ])

  return {
    ...baseStats,
    uniqueContacted: uniqueStats?.uniqueContacted ?? 0,
    uniqueReplied: uniqueStats?.uniqueReplied ?? 0,
    uniqueRepliedWithOOO: uniqueStats?.uniqueRepliedWithOOO ?? 0,
    uniquePositiveReplies: uniqueStats?.uniquePositiveReplies ?? 0,
    oooCount: classificationStats?.oooCount ?? 0,
    totalDealValue: dealValueStats?.totalDealValue ?? 0,
  }
}

export const getEmailsByClassification = async (
  campaignId: string,
  classification: ReplyClassification,
  options: PaginationRequest,
): Promise<PaginatedResponse<DBEmail>> => {
  const countResult = await db
    .selectFrom('email')
    .where('campaignId', '=', campaignId)
    .where('replyClassification', '=', classification)
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirst()
  const total = countResult?.count ?? 0

  const data = await db
    .selectFrom('email')
    .where('campaignId', '=', campaignId)
    .where('replyClassification', '=', classification)
    .orderBy('repliedAt', 'desc')
    .limit(options.limit)
    .offset((options.page - 1) * options.limit)
    .selectAll()
    .execute()

  const totalPages = Math.ceil(total / options.limit)
  return {
    data,
    pagination: {
      page: options.page,
      limit: options.limit,
      total,
      totalPages,
      hasNextPage: options.page < totalPages,
      hasPrevPage: options.page > 1,
    },
  }
}

export const updateEmailClassification = async (
  id: string,
  classification: ReplyClassification,
): Promise<DBEmail | undefined> => {
  return db
    .updateTable('email')
    .set({ replyClassification: classification })
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()
}

export const getReachMetrics = async (
  campaignId: string,
  startDate: Date,
  endDate: Date,
): Promise<{
  dailyReach: {
    date: string
    contacted: number
    replied: number
    positiveReplies: number
  }[]
  totalReach: number
  replyReach: number
}> => {
  const dailyReach = await db
    .selectFrom('email')
    .where('campaignId', '=', campaignId)
    .where('sentAt', '>=', startDate)
    .where('sentAt', '<=', endDate)
    .select([
      sql<string>`date_trunc('day', "sentAt")::date::text`.as('date'),
      sql<number>`count(distinct "leadId")::int`.as('contacted'),
      sql<number>`count(distinct "leadId") filter (where "repliedAt" is not null)::int`.as(
        'replied',
      ),
      sql<number>`count(distinct "leadId") filter (where "replyClassification" = 'positive')::int`.as(
        'positiveReplies',
      ),
    ])
    .groupBy(sql`date_trunc('day', "sentAt")`)
    .orderBy('date', 'asc')
    .execute()

  const totals = await db
    .selectFrom('email')
    .where('campaignId', '=', campaignId)
    .where('sentAt', '>=', startDate)
    .where('sentAt', '<=', endDate)
    .select([
      sql<number>`count(distinct "leadId")::int`.as('totalReach'),
      sql<number>`count(distinct "leadId") filter (where "repliedAt" is not null)::int`.as(
        'replyReach',
      ),
    ])
    .executeTakeFirst()

  return {
    dailyReach: dailyReach.map((r) => ({
      date: r.date,
      contacted: r.contacted,
      replied: r.replied,
      positiveReplies: r.positiveReplies,
    })),
    totalReach: totals?.totalReach ?? 0,
    replyReach: totals?.replyReach ?? 0,
  }
}

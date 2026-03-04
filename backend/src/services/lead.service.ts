import * as leadRepository from '@/repositories/lead.repository'
import * as listRepository from '@/repositories/list.repository'
import * as blocklistRepository from '@/repositories/blocklist.repository'
import * as unsubscribeRepository from '@/repositories/unsubscribe.repository'
import * as leadActivityRepository from '@/repositories/leadactivity.repository'
import { DBLead, DBPagination, LeadStatus } from '@shared/db/src/types'

export interface CreateLeadInput {
  organizationId: string
  listId: string
  email: string
  firstName?: string
  lastName?: string
  company?: string
  phone?: string
  website?: string
  location?: string
  customFields?: Record<string, string>
  tags?: string[]
  source?: string
}

export interface UpdateLeadInput {
  firstName?: string
  lastName?: string
  company?: string
  phone?: string
  website?: string
  location?: string
  customFields?: Record<string, string>
  tags?: string[]
  status?: LeadStatus
}

export interface LeadFilter {
  listId?: string
  status?: LeadStatus[]
  tags?: string[]
  search?: string
  createdAfter?: Date
  createdBefore?: Date
}

export interface BulkOperationResult {
  success: number
  failed: number
  errors: { id: string; error: string }[]
}

export const getAll = async (
  organizationId: string,
  filter?: LeadFilter,
  pagination?: DBPagination,
): Promise<{ leads: DBLead[]; total: number }> => {
  const [leads, total] = await Promise.all([
    leadRepository.findAll(organizationId, filter, pagination),
    leadRepository.count(organizationId, filter),
  ])

  return { leads, total }
}

export const getById = async (
  id: string,
  organizationId: string,
): Promise<DBLead | undefined> => {
  return await leadRepository.findById(id, organizationId)
}

export const getByIdOrThrow = async (
  id: string,
  organizationId: string,
): Promise<DBLead> => {
  return await leadRepository.findByIdOrThrow(id, organizationId)
}

export const getByEmail = async (
  email: string,
  organizationId: string,
  listId?: string,
): Promise<DBLead | undefined> => {
  return await leadRepository.findByEmail(email, organizationId, listId)
}

export const searchByEmail = async (
  email: string,
  organizationId: string,
): Promise<DBLead[]> => {
  return await leadRepository.findByEmailGlobal(email, organizationId)
}

export const create = async (input: CreateLeadInput): Promise<DBLead> => {
  // Check if blocked
  const isBlocked = await blocklistRepository.isBlocked(
    input.email,
    input.organizationId,
  )
  if (isBlocked) {
    throw new Error('Email is on the block list')
  }

  // Check if unsubscribed
  const isUnsubscribed = await unsubscribeRepository.isUnsubscribed(
    input.email,
    input.organizationId,
  )
  if (isUnsubscribed) {
    throw new Error('Email is unsubscribed')
  }

  // Check for duplicate in list
  const existing = await leadRepository.findByEmail(
    input.email,
    input.organizationId,
    input.listId,
  )
  if (existing) {
    throw new Error('Lead already exists in this list')
  }

  const lead = await leadRepository.create({
    organizationId: input.organizationId,
    listId: input.listId,
    email: input.email,
    firstName: input.firstName,
    lastName: input.lastName,
    company: input.company,
    phone: input.phone,
    website: input.website,
    location: input.location,
    customFields: input.customFields || {},
    tags: input.tags || [],
    status: 'new',
    source: input.source,
  })

  // Log activity
  await leadActivityRepository.logImported(lead.id, input.source)

  // Update list lead count
  await listRepository.updateLeadCount(input.listId, input.organizationId)

  return lead
}

export const update = async (
  id: string,
  organizationId: string,
  input: UpdateLeadInput,
): Promise<DBLead> => {
  const existingLead = await leadRepository.findByIdOrThrow(id, organizationId)

  // Log status change if status is being updated
  if (input.status && input.status !== existingLead.status) {
    await leadActivityRepository.logStatusChanged(
      id,
      existingLead.status,
      input.status,
    )
  }

  return await leadRepository.update(id, organizationId, input)
}

export const updateStatus = async (
  id: string,
  organizationId: string,
  status: LeadStatus,
): Promise<DBLead> => {
  const existingLead = await leadRepository.findByIdOrThrow(id, organizationId)

  if (existingLead.status !== status) {
    await leadActivityRepository.logStatusChanged(
      id,
      existingLead.status,
      status,
    )
  }

  return await leadRepository.updateStatus(id, organizationId, status)
}

export const addTags = async (
  id: string,
  organizationId: string,
  tags: string[],
): Promise<DBLead> => {
  return await leadRepository.addTags(id, organizationId, tags)
}

export const removeTags = async (
  id: string,
  organizationId: string,
  tags: string[],
): Promise<DBLead> => {
  return await leadRepository.removeTags(id, organizationId, tags)
}

export const deleteLead = async (
  id: string,
  organizationId: string,
): Promise<void> => {
  const lead = await leadRepository.findByIdOrThrow(id, organizationId)
  await leadRepository.deleteById(id, organizationId)
  await listRepository.updateLeadCount(lead.listId, organizationId)
}

export const bulkDelete = async (
  ids: string[],
  organizationId: string,
): Promise<BulkOperationResult> => {
  const result: BulkOperationResult = { success: 0, failed: 0, errors: [] }

  // Get all leads to find affected lists
  const affectedListIds = new Set<string>()
  for (const id of ids) {
    try {
      const lead = await leadRepository.findById(id, organizationId)
      if (lead) {
        affectedListIds.add(lead.listId)
      }
    } catch (e) {
      // Ignore
    }
  }

  try {
    await leadRepository.deleteByIds(ids, organizationId)
    result.success = ids.length
  } catch (e) {
    result.failed = ids.length
    result.errors.push({ id: 'bulk', error: String(e) })
  }

  // Update list lead counts
  for (const listId of affectedListIds) {
    await listRepository.updateLeadCount(listId, organizationId)
  }

  return result
}

export const bulkMove = async (
  ids: string[],
  organizationId: string,
  newListId: string,
): Promise<BulkOperationResult> => {
  const result: BulkOperationResult = { success: 0, failed: 0, errors: [] }

  // Verify target list exists
  await listRepository.findByIdOrThrow(newListId, organizationId)

  // Get affected source lists
  const affectedListIds = new Set<string>()
  for (const id of ids) {
    try {
      const lead = await leadRepository.findById(id, organizationId)
      if (lead) {
        affectedListIds.add(lead.listId)
      }
    } catch (e) {
      // Ignore
    }
  }
  affectedListIds.add(newListId)

  try {
    await leadRepository.moveToList(ids, organizationId, newListId)
    result.success = ids.length
  } catch (e) {
    result.failed = ids.length
    result.errors.push({ id: 'bulk', error: String(e) })
  }

  // Update list lead counts
  for (const listId of affectedListIds) {
    await listRepository.updateLeadCount(listId, organizationId)
  }

  return result
}

export const bulkAddTags = async (
  ids: string[],
  organizationId: string,
  tags: string[],
): Promise<BulkOperationResult> => {
  const result: BulkOperationResult = { success: 0, failed: 0, errors: [] }

  try {
    await leadRepository.bulkAddTags(ids, organizationId, tags)
    result.success = ids.length
  } catch (e) {
    result.failed = ids.length
    result.errors.push({ id: 'bulk', error: String(e) })
  }

  return result
}

export const getAllTags = async (organizationId: string): Promise<string[]> => {
  return await leadRepository.getAllTags(organizationId)
}

export const getLeadWithActivity = async (
  id: string,
  organizationId: string,
): Promise<{
  lead: DBLead
  activities: Awaited<ReturnType<typeof leadActivityRepository.findByLeadId>>
}> => {
  const [lead, activities] = await Promise.all([
    leadRepository.findByIdOrThrow(id, organizationId),
    leadActivityRepository.findByLeadId(id),
  ])

  return { lead, activities }
}

export const blockLead = async (
  id: string,
  organizationId: string,
  reason?: string,
): Promise<void> => {
  const lead = await leadRepository.findByIdOrThrow(id, organizationId)

  // Add to block list
  await blocklistRepository.create({
    organizationId,
    type: 'email',
    value: lead.email,
    reason,
  })

  // Update lead status
  await leadRepository.updateStatus(id, organizationId, 'blocked')
}

export const unsubscribeLead = async (
  id: string,
  organizationId: string,
  reason?: string,
): Promise<void> => {
  const lead = await leadRepository.findByIdOrThrow(id, organizationId)

  // Add to unsubscribe list
  await unsubscribeRepository.create({
    organizationId,
    email: lead.email,
    reason,
  })

  // Update lead status and log activity
  await leadRepository.updateStatus(id, organizationId, 'unsubscribed')
  await leadActivityRepository.logUnsubscribed(id, undefined, reason)
}

export const exportLeads = async (
  listId: string,
  organizationId: string,
): Promise<DBLead[]> => {
  const { leads } = await getAll(
    organizationId,
    { listId },
    { page: 1, limit: 1_000_000, offset: 0 },
  )
  return leads
}

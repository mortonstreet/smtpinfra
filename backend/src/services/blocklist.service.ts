import * as blocklistRepository from '@/repositories/blocklist.repository'
import * as unsubscribeRepository from '@/repositories/unsubscribe.repository'
import {
  DBBlockListEntry,
  DBUnsubscribeEntry,
  DBPagination,
  BlockListEntryType,
} from '@shared/db/src/types'

// Block List Service

export interface CreateBlockListEntryInput {
  organizationId: string
  type: BlockListEntryType
  value: string
  reason?: string
  addedBy?: string
}

export const getBlockList = async (
  organizationId: string,
  type?: BlockListEntryType,
  pagination?: DBPagination,
): Promise<{ entries: DBBlockListEntry[]; total: number }> => {
  const [entries, total] = await Promise.all([
    blocklistRepository.findAll(organizationId, type, pagination),
    blocklistRepository.count(organizationId, type),
  ])

  return { entries, total }
}

export const addToBlockList = async (
  input: CreateBlockListEntryInput,
): Promise<DBBlockListEntry> => {
  // Check if already exists
  const existing = await blocklistRepository.findByValue(
    input.value,
    input.organizationId,
    input.type,
  )

  if (existing) {
    throw new Error('Entry already exists in block list')
  }

  return await blocklistRepository.create(input)
}

export const addManyToBlockList = async (
  entries: CreateBlockListEntryInput[],
): Promise<DBBlockListEntry[]> => {
  return await blocklistRepository.createMany(entries)
}

export const removeFromBlockList = async (
  id: string,
  organizationId: string,
): Promise<void> => {
  await blocklistRepository.deleteById(id, organizationId)
}

export const isBlocked = async (
  email: string,
  organizationId: string,
): Promise<boolean> => {
  return await blocklistRepository.isBlocked(email, organizationId)
}

export const searchBlockList = async (
  organizationId: string,
  searchTerm: string,
  type?: BlockListEntryType,
  pagination?: DBPagination,
): Promise<DBBlockListEntry[]> => {
  return await blocklistRepository.search(
    organizationId,
    searchTerm,
    type,
    pagination,
  )
}

// Unsubscribe Service

export interface CreateUnsubscribeInput {
  organizationId: string
  email: string
  campaignId?: string
  reason?: string
}

export const getUnsubscribeList = async (
  organizationId: string,
  pagination?: DBPagination,
): Promise<{ entries: DBUnsubscribeEntry[]; total: number }> => {
  const [entries, total] = await Promise.all([
    unsubscribeRepository.findAll(organizationId, pagination),
    unsubscribeRepository.count(organizationId),
  ])

  return { entries, total }
}

export const addToUnsubscribeList = async (
  input: CreateUnsubscribeInput,
): Promise<DBUnsubscribeEntry> => {
  // Check if already exists
  const existing = await unsubscribeRepository.findByEmail(
    input.email,
    input.organizationId,
  )

  if (existing) {
    throw new Error('Email already unsubscribed')
  }

  return await unsubscribeRepository.create(input)
}

export const addManyToUnsubscribeList = async (
  entries: CreateUnsubscribeInput[],
): Promise<DBUnsubscribeEntry[]> => {
  return await unsubscribeRepository.createMany(entries)
}

export const removeFromUnsubscribeList = async (
  id: string,
  organizationId: string,
): Promise<void> => {
  await unsubscribeRepository.deleteById(id, organizationId)
}

export const isUnsubscribed = async (
  email: string,
  organizationId: string,
): Promise<boolean> => {
  return await unsubscribeRepository.isUnsubscribed(email, organizationId)
}

export const searchUnsubscribeList = async (
  organizationId: string,
  searchTerm: string,
  pagination?: DBPagination,
): Promise<DBUnsubscribeEntry[]> => {
  return await unsubscribeRepository.search(
    organizationId,
    searchTerm,
    pagination,
  )
}

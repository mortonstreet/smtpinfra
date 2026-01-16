import * as csvImportRepository from '@/repositories/csvimport.repository'
import * as leadRepository from '@/repositories/lead.repository'
import * as listRepository from '@/repositories/list.repository'
import * as blocklistRepository from '@/repositories/blocklist.repository'
import * as unsubscribeRepository from '@/repositories/unsubscribe.repository'
import * as leadActivityRepository from '@/repositories/leadactivity.repository'
import { DBCsvImport, DBLead, InsertDBLead } from '@shared/db/src/types'
import { parse } from 'csv-parse/sync'

export interface ColumnMapping {
  [csvColumn: string]: string // Maps CSV column name to lead field
}

export interface DeduplicationOptions {
  skipDuplicatesWithinList: boolean
  skipDuplicatesGlobally: boolean
  skipBlockedEmails: boolean
  skipUnsubscribedEmails: boolean
}

export interface CsvImportOptions {
  organizationId: string
  listId: string
  fileName: string
  fileContent: string
  columnMapping: ColumnMapping
  deduplicationOptions: DeduplicationOptions
}

export interface ParseResult {
  totalRows: number
  headers: string[]
  sampleRows: Record<string, string>[]
  errors: { row: number; error: string }[]
}

export interface ImportPreview {
  totalRows: number
  toImport: number
  duplicates: number
  blocked: number
  unsubscribed: number
  errors: { row: number; error: string }[]
}

const STANDARD_FIELDS = [
  'email',
  'firstName',
  'lastName',
  'company',
  'phone',
  'website',
  'location',
]

export const parseCsv = (content: string): ParseResult => {
  try {
    const records = parse(content, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    }) as Record<string, string>[]

    if (records.length === 0) {
      return {
        totalRows: 0,
        headers: [],
        sampleRows: [],
        errors: [],
      }
    }

    const headers = Object.keys(records[0])
    const sampleRows = records.slice(0, 5)

    return {
      totalRows: records.length,
      headers,
      sampleRows,
      errors: [],
    }
  } catch (e) {
    return {
      totalRows: 0,
      headers: [],
      sampleRows: [],
      errors: [{ row: 0, error: `Failed to parse CSV: ${e}` }],
    }
  }
}

export const previewImport = async (
  options: CsvImportOptions,
): Promise<ImportPreview> => {
  const {
    organizationId,
    listId,
    fileContent,
    columnMapping,
    deduplicationOptions,
  } = options

  const parseResult = parseCsv(fileContent)
  if (parseResult.errors.length > 0) {
    return {
      totalRows: 0,
      toImport: 0,
      duplicates: 0,
      blocked: 0,
      unsubscribed: 0,
      errors: parseResult.errors,
    }
  }

  const records = parse(fileContent, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  }) as Record<string, string>[]

  let toImport = 0
  let duplicates = 0
  let blocked = 0
  let unsubscribed = 0
  const errors: { row: number; error: string }[] = []

  // Get email column
  const emailColumn = Object.entries(columnMapping).find(
    ([_, field]) => field === 'email',
  )?.[0]

  if (!emailColumn) {
    return {
      totalRows: records.length,
      toImport: 0,
      duplicates: 0,
      blocked: 0,
      unsubscribed: 0,
      errors: [{ row: 0, error: 'Email column mapping is required' }],
    }
  }

  const seenEmails = new Set<string>()

  for (let i = 0; i < records.length; i++) {
    const record = records[i]
    const email = record[emailColumn]?.toLowerCase()?.trim()

    if (!email || !isValidEmail(email)) {
      errors.push({ row: i + 1, error: `Invalid email: ${email}` })
      continue
    }

    // Check for duplicates within file
    if (seenEmails.has(email)) {
      duplicates++
      continue
    }
    seenEmails.add(email)

    // Check block list
    if (deduplicationOptions.skipBlockedEmails) {
      const isBlocked = await blocklistRepository.isBlocked(
        email,
        organizationId,
      )
      if (isBlocked) {
        blocked++
        continue
      }
    }

    // Check unsubscribe list
    if (deduplicationOptions.skipUnsubscribedEmails) {
      const isUnsubscribed = await unsubscribeRepository.isUnsubscribed(
        email,
        organizationId,
      )
      if (isUnsubscribed) {
        unsubscribed++
        continue
      }
    }

    // Check duplicates within list
    if (deduplicationOptions.skipDuplicatesWithinList) {
      const existingInList = await leadRepository.findByEmail(
        email,
        organizationId,
        listId,
      )
      if (existingInList) {
        duplicates++
        continue
      }
    }

    // Check global duplicates
    if (deduplicationOptions.skipDuplicatesGlobally) {
      const existingGlobally = await leadRepository.findByEmailGlobal(
        email,
        organizationId,
      )
      if (existingGlobally.length > 0) {
        duplicates++
        continue
      }
    }

    toImport++
  }

  return {
    totalRows: records.length,
    toImport,
    duplicates,
    blocked,
    unsubscribed,
    errors,
  }
}

export const createImportJob = async (
  options: Omit<CsvImportOptions, 'fileContent'> & { totalRows: number },
): Promise<DBCsvImport> => {
  return await csvImportRepository.create({
    organizationId: options.organizationId,
    listId: options.listId,
    fileName: options.fileName,
    totalRows: options.totalRows,
    columnMapping: options.columnMapping,
    status: 'pending',
  })
}

export const executeImport = async (
  importId: string,
  organizationId: string,
  fileContent: string,
  deduplicationOptions: DeduplicationOptions,
): Promise<DBCsvImport> => {
  const importJob = await csvImportRepository.findByIdOrThrow(
    importId,
    organizationId,
  )
  const columnMapping = importJob.columnMapping as ColumnMapping

  // Update status to processing
  await csvImportRepository.updateStatus(importId, organizationId, 'processing')

  const records = parse(fileContent, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  }) as Record<string, string>[]

  // Get email column
  const emailColumn = Object.entries(columnMapping).find(
    ([_, field]) => field === 'email',
  )?.[0]

  if (!emailColumn) {
    await csvImportRepository.updateStatus(importId, organizationId, 'failed')
    throw new Error('Email column mapping is required')
  }

  let importedCount = 0
  let skippedCount = 0
  let duplicateCount = 0
  let errorCount = 0
  const errors: { row: number; error: string; data?: Record<string, any> }[] =
    []
  const seenEmails = new Set<string>()
  const leadsToInsert: Omit<InsertDBLead, 'id' | 'createdAt' | 'updatedAt'>[] =
    []

  for (let i = 0; i < records.length; i++) {
    const record = records[i]
    const email = record[emailColumn]?.toLowerCase()?.trim()

    if (!email || !isValidEmail(email)) {
      errorCount++
      errors.push({
        row: i + 1,
        error: `Invalid email: ${email}`,
        data: record,
      })
      continue
    }

    // Check for duplicates within file
    if (seenEmails.has(email)) {
      duplicateCount++
      continue
    }
    seenEmails.add(email)

    // Check block list
    if (deduplicationOptions.skipBlockedEmails) {
      const isBlocked = await blocklistRepository.isBlocked(
        email,
        organizationId,
      )
      if (isBlocked) {
        skippedCount++
        continue
      }
    }

    // Check unsubscribe list
    if (deduplicationOptions.skipUnsubscribedEmails) {
      const isUnsubscribed = await unsubscribeRepository.isUnsubscribed(
        email,
        organizationId,
      )
      if (isUnsubscribed) {
        skippedCount++
        continue
      }
    }

    // Check duplicates within list
    if (deduplicationOptions.skipDuplicatesWithinList) {
      const existingInList = await leadRepository.findByEmail(
        email,
        organizationId,
        importJob.listId,
      )
      if (existingInList) {
        duplicateCount++
        continue
      }
    }

    // Check global duplicates
    if (deduplicationOptions.skipDuplicatesGlobally) {
      const existingGlobally = await leadRepository.findByEmailGlobal(
        email,
        organizationId,
      )
      if (existingGlobally.length > 0) {
        duplicateCount++
        continue
      }
    }

    // Build lead data
    const leadData: Omit<InsertDBLead, 'id' | 'createdAt' | 'updatedAt'> = {
      organizationId,
      listId: importJob.listId,
      email,
      status: 'new',
      source: importJob.fileName,
      customFields: {},
      tags: [],
    }

    // Map columns to fields
    for (const [csvColumn, field] of Object.entries(columnMapping)) {
      if (field === 'skip' || !record[csvColumn]) continue

      const value = record[csvColumn].trim()

      if (STANDARD_FIELDS.includes(field)) {
        ;(leadData as any)[field] = value
      } else if (field.startsWith('custom:')) {
        const customFieldName = field.replace('custom:', '')
        ;(leadData.customFields as Record<string, string>)[customFieldName] =
          value
      }
    }

    leadsToInsert.push(leadData)

    // Batch insert every 100 leads
    if (leadsToInsert.length >= 100) {
      try {
        const inserted = await leadRepository.createMany(leadsToInsert)
        importedCount += inserted.length

        // Log activities
        await leadActivityRepository.createMany(
          inserted.map((lead) => ({
            leadId: lead.id,
            type: 'imported' as const,
            metadata: { source: importJob.fileName },
          })),
        )
      } catch (e) {
        errorCount += leadsToInsert.length
      }
      leadsToInsert.length = 0

      // Update progress
      await csvImportRepository.updateProgress(importId, organizationId, {
        processedRows: i + 1,
        importedCount,
        skippedCount,
        duplicateCount,
        errorCount,
      })
    }
  }

  // Insert remaining leads
  if (leadsToInsert.length > 0) {
    try {
      const inserted = await leadRepository.createMany(leadsToInsert)
      importedCount += inserted.length

      await leadActivityRepository.createMany(
        inserted.map((lead) => ({
          leadId: lead.id,
          type: 'imported' as const,
          metadata: { source: importJob.fileName },
        })),
      )
    } catch (e) {
      errorCount += leadsToInsert.length
    }
  }

  // Update list lead count
  await listRepository.updateLeadCount(importJob.listId, organizationId)

  // Update list importedAt
  await listRepository.update(importJob.listId, organizationId, {
    importedAt: new Date(),
  })

  // Final update
  const finalImport = await csvImportRepository.update(
    importId,
    organizationId,
    {
      processedRows: records.length,
      importedCount,
      skippedCount,
      duplicateCount,
      errorCount,
      errors: errors.slice(0, 100), // Keep first 100 errors
      status: 'completed',
      completedAt: new Date(),
    },
  )

  return finalImport
}

export const getImportStatus = async (
  importId: string,
  organizationId: string,
): Promise<DBCsvImport> => {
  return await csvImportRepository.findByIdOrThrow(importId, organizationId)
}

export const cancelImport = async (
  importId: string,
  organizationId: string,
): Promise<void> => {
  const importJob = await csvImportRepository.findByIdOrThrow(
    importId,
    organizationId,
  )

  if (importJob.status !== 'pending') {
    throw new Error('Can only cancel pending imports')
  }

  await csvImportRepository.deleteById(importId, organizationId)
}

function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  return emailRegex.test(email)
}

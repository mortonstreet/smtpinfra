'use client'

export type StoredInboxImportJob = {
  organizationId: string
  jobId: string
}

export const ACTIVE_INBOX_IMPORT_JOB_KEY = 'smtpinfra:active-inbox-import-job'
export const ACTIVE_INBOX_IMPORT_JOB_EVENT = 'smtpinfra:inbox-import-job'

export function readActiveInboxImportJob(): StoredInboxImportJob | null {
  if (typeof window === 'undefined') return null

  try {
    const raw = window.localStorage.getItem(ACTIVE_INBOX_IMPORT_JOB_KEY)
    if (!raw) return null

    const parsed = JSON.parse(raw) as Partial<StoredInboxImportJob>
    if (!parsed.organizationId || !parsed.jobId) return null

    return {
      organizationId: parsed.organizationId,
      jobId: parsed.jobId,
    }
  } catch {
    return null
  }
}

export function saveActiveInboxImportJob(job: StoredInboxImportJob) {
  if (typeof window === 'undefined') return

  window.localStorage.setItem(ACTIVE_INBOX_IMPORT_JOB_KEY, JSON.stringify(job))
  window.dispatchEvent(new Event(ACTIVE_INBOX_IMPORT_JOB_EVENT))
}

export function clearActiveInboxImportJob(jobId?: string) {
  if (typeof window === 'undefined') return

  const current = readActiveInboxImportJob()
  if (jobId && current?.jobId !== jobId) return

  window.localStorage.removeItem(ACTIVE_INBOX_IMPORT_JOB_KEY)
  window.dispatchEvent(new Event(ACTIVE_INBOX_IMPORT_JOB_EVENT))
}

export function subscribeActiveInboxImportJob(callback: () => void) {
  if (typeof window === 'undefined') return () => undefined

  const handleStorage = (event: StorageEvent) => {
    if (event.key === ACTIVE_INBOX_IMPORT_JOB_KEY) callback()
  }

  window.addEventListener(ACTIVE_INBOX_IMPORT_JOB_EVENT, callback)
  window.addEventListener('storage', handleStorage)

  return () => {
    window.removeEventListener(ACTIVE_INBOX_IMPORT_JOB_EVENT, callback)
    window.removeEventListener('storage', handleStorage)
  }
}

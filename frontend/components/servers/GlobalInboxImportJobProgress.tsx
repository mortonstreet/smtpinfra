'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Mail } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Modal } from '@/components/ui/modal'
import {
  DomainResultCard,
  InboxGenerationProgressPanel,
} from '@/components/servers/BulkImportInboxesModal'
import {
  type BulkInboxImportJob,
  useBulkImportInboxesJob,
} from '@/hooks/api/useServers'
import { useActiveOrganization } from '@/lib/auth-client'
import { QUERY_KEYS } from '@/lib/config'
import {
  clearActiveInboxImportJob,
  readActiveInboxImportJob,
  subscribeActiveInboxImportJob,
  type StoredInboxImportJob,
} from '@/lib/inbox-import-job-tracker'

function progressFromJob(job: BulkInboxImportJob | undefined) {
  if (!job) return null

  return {
    totalBatches: job.totalDomains,
    totalDomains: job.totalDomains,
    plannedInboxes: job.plannedInboxes,
    completedBatches: job.completedDomains,
    activeBatches: job.activeDomains.map((domain, index) => ({
      batchNumber: index + 1,
      domains: [domain],
      attempt: 1,
    })),
  }
}

function invalidateInboxImportQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  job: BulkInboxImportJob,
) {
  queryClient.invalidateQueries({
    queryKey: QUERY_KEYS.inboxes(job.organizationId, job.serverId),
  })
  queryClient.invalidateQueries({
    queryKey: QUERY_KEYS.domains(job.organizationId, job.serverId),
  })
  queryClient.invalidateQueries({
    queryKey: QUERY_KEYS.servers(job.organizationId),
  })
  queryClient.invalidateQueries({
    queryKey: QUERY_KEYS.server(job.organizationId, job.serverId),
  })
  queryClient.invalidateQueries({
    queryKey: QUERY_KEYS.dashboardInfrastructure(job.organizationId),
  })
}

export default function GlobalInboxImportJobProgress() {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization.data?.id
  const [storedJob, setStoredJob] = useState<StoredInboxImportJob | null>(() =>
    readActiveInboxImportJob(),
  )
  const [isModalOpen, setIsModalOpen] = useState(false)
  const notifiedJobIds = useRef(new Set<string>())

  useEffect(() => {
    return subscribeActiveInboxImportJob(() => {
      setStoredJob(readActiveInboxImportJob())
    })
  }, [])

  const jobId =
    storedJob && orgId === storedJob.organizationId
      ? storedJob.jobId
      : undefined
  const { data: job, error } = useBulkImportInboxesJob(jobId)
  const progress = useMemo(() => progressFromJob(job), [job])
  const isRunning = job?.status === 'queued' || job?.status === 'running'
  const hasStoredJob = Boolean(storedJob)
  const canPollStoredJob = Boolean(jobId)

  useEffect(() => {
    if (!job || isRunning || notifiedJobIds.current.has(job.id)) return

    notifiedJobIds.current.add(job.id)
    invalidateInboxImportQueries(queryClient, job)

    const failed = job.summary.domains.failed + job.summary.inboxes.failed
    if (job.status === 'failed') {
      toast.error(job.error ?? 'Inbox generation failed')
      return
    }

    const message = `Inbox generation finished: ${job.summary.inboxes.created} created, ${job.summary.inboxes.skipped} skipped${failed > 0 ? `, ${failed} failed` : ''}.`
    if (failed > 0) {
      toast.warning(message)
    } else {
      toast.success(message)
    }
  }, [isRunning, job, queryClient])

  if (!hasStoredJob) return null

  if (!canPollStoredJob) {
    return (
      <div className="fixed bottom-4 right-4 z-50 w-[min(24rem,calc(100vw-2rem))] rounded-lg border border-border bg-background p-3 shadow-sm">
        <div className="flex items-start gap-2">
          <Mail className="mt-0.5 h-4 w-4 text-primary" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-foreground">
              Inbox generation status
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Sign in to the same workspace to resume live progress.
            </p>
          </div>
        </div>
      </div>
    )
  }

  if (error && !job) {
    return (
      <div className="fixed bottom-4 right-4 z-50 w-[min(24rem,calc(100vw-2rem))] rounded-lg border border-border bg-background p-3 shadow-sm">
        <div className="flex items-start gap-2">
          <Mail className="mt-0.5 h-4 w-4 text-red-500" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-foreground">
              Inbox generation status unavailable
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {error instanceof Error
                ? error.message
                : 'The generation job could not be loaded.'}
            </p>
            <button
              type="button"
              onClick={() => clearActiveInboxImportJob(storedJob?.jobId)}
              className="mt-2 rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            >
              Dismiss
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (!job || !progress) return null

  return (
    <>
      <div className="fixed bottom-4 right-4 z-50 w-[min(24rem,calc(100vw-2rem))]">
        <InboxGenerationProgressPanel
          summary={job.summary}
          progress={progress}
          isSubmitting={isRunning}
          compact
          onOpen={() => setIsModalOpen(true)}
          onDismiss={() => clearActiveInboxImportJob(job.id)}
        />
      </div>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Inbox Generation Progress"
        subtitle="Live background generation continues across refreshes and pages."
        className="max-w-2xl"
      >
        <div className="flex max-h-[calc(100vh-12rem)] flex-col gap-4">
          <div className="shrink-0">
            <InboxGenerationProgressPanel
              summary={job.summary}
              progress={progress}
              isSubmitting={isRunning}
            />
          </div>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
            {job.summary.results.length > 0 ? (
              job.summary.results.map((result) => (
                <DomainResultCard key={result.domain} result={result} />
              ))
            ) : (
              <div className="rounded-lg border border-border bg-muted/20 px-3 py-3 text-sm text-muted-foreground">
                Waiting for the first domain result.
              </div>
            )}
          </div>

          {!isRunning && (
            <div className="flex shrink-0 items-center justify-end border-t border-border pt-3">
              <button
                type="button"
                onClick={() => {
                  clearActiveInboxImportJob(job.id)
                  setIsModalOpen(false)
                }}
                className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground transition-colors hover:bg-primary/90"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>
      </Modal>
    </>
  )
}

'use client'

import { useState } from 'react'
import { Modal } from '@/components/ui/modal'
import { useBulkRegisterSmartlead } from '@/hooks/api/useMailboxes'
import { toast } from 'sonner'

interface BulkRegisterSmartleadModalProps {
  isOpen: boolean
  onClose: () => void
  selectedIds: string[]
}

const SMARTLEAD_BATCH_SIZE = 5

export function BulkRegisterSmartleadModal({
  isOpen,
  onClose,
  selectedIds,
}: BulkRegisterSmartleadModalProps) {
  const [totalWarmupPerDay, setTotalWarmupPerDay] = useState(15)
  const [dailyRampUp, setDailyRampUp] = useState(5)
  const [replyRatePercent, setReplyRatePercent] = useState(30)
  const [result, setResult] = useState<{
    affected: number
    failed: number
    results: Array<{
      inboxId: string
      email?: string
      status: 'registered' | 'failed'
      detail: string
      smartleadAccountId?: number
    }>
  } | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [batchProgress, setBatchProgress] = useState<{
    current: number
    total: number
  } | null>(null)

  const registerSmartlead = useBulkRegisterSmartlead()

  const handleClose = () => {
    if (isSubmitting) return
    setResult(null)
    setBatchProgress(null)
    onClose()
  }

  const handleSubmit = async () => {
    const inboxBatches: string[][] = []
    for (
      let index = 0;
      index < selectedIds.length;
      index += SMARTLEAD_BATCH_SIZE
    ) {
      inboxBatches.push(
        selectedIds.slice(index, index + SMARTLEAD_BATCH_SIZE),
      )
    }

    const aggregate = {
      affected: 0,
      failed: 0,
      results: [] as Array<{
        inboxId: string
        email?: string
        status: 'registered' | 'failed'
        detail: string
        smartleadAccountId?: number
      }>,
    }

    setIsSubmitting(true)
    setBatchProgress({
      current: 0,
      total: inboxBatches.length,
    })
    let currentBatchNumber = 0

    try {
      setResult(null)
      for (const [index, inboxIds] of inboxBatches.entries()) {
        currentBatchNumber = index + 1
        setBatchProgress({
          current: currentBatchNumber,
          total: inboxBatches.length,
        })

        const response = await registerSmartlead.mutateAsync({
          inboxIds,
          totalWarmupPerDay,
          dailyRampUp,
          replyRatePercent,
        })

        aggregate.affected += response.affected
        aggregate.failed += response.failed
        aggregate.results.push(...response.results)
      }

      setResult(aggregate)
      if (aggregate.failed > 0 && aggregate.affected > 0) {
        toast.warning(
          `Registered ${aggregate.affected} inbox${aggregate.affected === 1 ? '' : 'es'}; ${aggregate.failed} failed`,
        )
      } else if (aggregate.failed > 0) {
        toast.error(
          `Smartlead registration failed for ${aggregate.failed} inbox${aggregate.failed === 1 ? '' : 'es'}`,
        )
      } else {
        toast.success(
          `Registered ${aggregate.affected} inbox${aggregate.affected === 1 ? '' : 'es'} in Smartlead`,
        )
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message === 'Validation failed' && currentBatchNumber > 0
            ? `Smartlead registration failed during batch ${currentBatchNumber} of ${inboxBatches.length}.`
            : error.message
          : 'Smartlead registration failed',
      )
    } finally {
      setIsSubmitting(false)
      setBatchProgress(null)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Push Inboxes to Smartlead"
      subtitle="Upload inbox SMTP and IMAP credentials, then enable Smartlead warmup."
      className="max-w-2xl"
    >
      <div className="space-y-5">
        <div className="rounded-lg border border-border bg-muted/30 p-4">
          <p className="text-sm font-medium text-foreground">
            {selectedIds.length} inbox{selectedIds.length === 1 ? '' : 'es'}{' '}
            selected
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Uses each inbox client Smartlead key when configured, then falls
            back to the workspace Smartlead integration.
          </p>
          {selectedIds.length > SMARTLEAD_BATCH_SIZE && (
            <p className="mt-2 text-xs text-muted-foreground">
              Large runs are sent in batches of {SMARTLEAD_BATCH_SIZE} inboxes
              so Smartlead registration stays within the API request budget and
              avoids upstream request timeouts.
            </p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <label className="space-y-2 text-sm">
            <span className="font-medium text-foreground">Warmup per day</span>
            <input
              type="number"
              min={1}
              max={50}
              value={totalWarmupPerDay}
              onChange={(event) =>
                setTotalWarmupPerDay(
                  Math.min(50, Math.max(1, Number(event.target.value) || 15)),
                )
              }
              className="w-full rounded-lg border border-border bg-background px-3 py-2"
            />
          </label>

          <label className="space-y-2 text-sm">
            <span className="font-medium text-foreground">Daily ramp up</span>
            <input
              type="number"
              min={5}
              max={20}
              value={dailyRampUp}
              onChange={(event) =>
                setDailyRampUp(
                  Math.min(20, Math.max(5, Number(event.target.value) || 5)),
                )
              }
              className="w-full rounded-lg border border-border bg-background px-3 py-2"
            />
          </label>

          <label className="space-y-2 text-sm">
            <span className="font-medium text-foreground">Reply rate %</span>
            <input
              type="number"
              min={20}
              max={100}
              value={replyRatePercent}
              onChange={(event) =>
                setReplyRatePercent(
                  Math.min(100, Math.max(20, Number(event.target.value) || 30)),
                )
              }
              className="w-full rounded-lg border border-border bg-background px-3 py-2"
            />
          </label>
        </div>

        {result && (
          <div className="space-y-3 rounded-xl border border-border bg-card p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg bg-muted/40 p-3">
                <p className="text-xs uppercase text-muted-foreground">
                  Registered
                </p>
                <p className="text-2xl font-semibold text-foreground">
                  {result.affected}
                </p>
              </div>
              <div className="rounded-lg bg-muted/40 p-3">
                <p className="text-xs uppercase text-muted-foreground">
                  Failed
                </p>
                <p className="text-2xl font-semibold text-foreground">
                  {result.failed}
                </p>
              </div>
            </div>

            <div className="max-h-56 space-y-2 overflow-y-auto rounded-lg border border-border p-3">
              {result.results.map((row) => (
                <div
                  key={row.inboxId}
                  className="flex items-start justify-between gap-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">
                      {row.email ?? row.inboxId}
                    </p>
                    <p className="text-muted-foreground">{row.detail}</p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      row.status === 'registered'
                        ? 'bg-green-100 text-green-700'
                        : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {row.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={handleClose}
            disabled={isSubmitting}
            className="px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={selectedIds.length === 0 || isSubmitting}
            className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting
              ? batchProgress
                ? `Pushing ${batchProgress.current}/${batchProgress.total}...`
                : 'Pushing...'
              : 'Push to Smartlead'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

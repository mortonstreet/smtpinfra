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

export function BulkRegisterSmartleadModal({
  isOpen,
  onClose,
  selectedIds,
}: BulkRegisterSmartleadModalProps) {
  const [totalWarmupPerDay, setTotalWarmupPerDay] = useState(15)
  const [dailyRampUp, setDailyRampUp] = useState(5)
  const [replyRatePercent, setReplyRatePercent] = useState(30)
  const [result, setResult] = useState<{
    queuedCount: number
    failedCount: number
    results: Array<{
      inboxId: string
      email?: string
      status: 'queued' | 'failed'
      detail: string
    }>
  } | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const registerSmartlead = useBulkRegisterSmartlead()

  const handleClose = () => {
    if (isSubmitting) return
    setResult(null)
    onClose()
  }

  const handleSubmit = async () => {
    setIsSubmitting(true)

    try {
      setResult(null)
      const response = await registerSmartlead.mutateAsync({
        inboxIds: selectedIds,
        totalWarmupPerDay,
        dailyRampUp,
        replyRatePercent,
      })

      setResult({
        queuedCount: response.queuedCount,
        failedCount: response.failedCount,
        results: response.results,
      })

      if (response.failedCount > 0 && response.queuedCount > 0) {
        toast.warning(
          `Queued ${response.queuedCount} inbox${response.queuedCount === 1 ? '' : 'es'}; ${response.failedCount} failed immediately`,
        )
      } else if (response.failedCount > 0) {
        toast.error(
          `Smartlead queueing failed for ${response.failedCount} inbox${response.failedCount === 1 ? '' : 'es'}`,
        )
      } else {
        toast.success(
          `Queued ${response.queuedCount} inbox${response.queuedCount === 1 ? '' : 'es'} for Smartlead`,
        )
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Smartlead registration failed',
      )
    } finally {
      setIsSubmitting(false)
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
          <p className="mt-2 text-xs text-muted-foreground">
            Registration now runs in the background. Mailbox rows will update
            automatically as each inbox moves from queued to synced or failed.
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            Large selections are split into Smartlead-safe batches
            automatically.
          </p>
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
                  Queued
                </p>
                <p className="text-2xl font-semibold text-foreground">
                  {result.queuedCount}
                </p>
              </div>
              <div className="rounded-lg bg-muted/40 p-3">
                <p className="text-xs uppercase text-muted-foreground">
                  Failed
                </p>
                <p className="text-2xl font-semibold text-foreground">
                  {result.failedCount}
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
                      row.status === 'queued'
                        ? 'bg-blue-100 text-blue-700'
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
            {isSubmitting ? 'Queueing...' : 'Push to Smartlead'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

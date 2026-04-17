'use client'

import {
  Activity,
  CheckCircle2,
  Clock3,
  RefreshCw,
  XCircle,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { MailboxWithStats } from '@/hooks/api/useMailboxes'

interface SmartleadSyncPanelProps {
  mailboxes: MailboxWithStats[]
  isRefreshing: boolean
  onRefresh: () => void
}

function formatTime(value?: string) {
  if (!value) return 'Never'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Never'
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    month: 'short',
    day: 'numeric',
  }).format(date)
}

function getNewestSync(mailboxes: MailboxWithStats[]) {
  return mailboxes.reduce<string | undefined>((latest, mailbox) => {
    const value = mailbox.smartleadLastSyncedAt
    if (!value) return latest
    if (!latest) return value
    return new Date(value) > new Date(latest) ? value : latest
  }, undefined)
}

export function SmartleadSyncPanel({
  mailboxes,
  isRefreshing,
  onRefresh,
}: SmartleadSyncPanelProps) {
  const queued = mailboxes.filter((m) => m.smartleadSyncStatus === 'queued')
  const syncing = mailboxes.filter((m) => m.smartleadSyncStatus === 'syncing')
  const failed = mailboxes.filter((m) =>
    ['failed', 'not_found'].includes(m.smartleadSyncStatus ?? ''),
  )
  const synced = mailboxes.filter((m) => m.smartleadSyncStatus === 'synced')
  const active = [...syncing, ...queued]
  const completedCount = synced.length + failed.length
  const totalWithState = mailboxes.filter((m) => m.smartleadSyncStatus).length
  const progress =
    totalWithState > 0
      ? Math.round((completedCount / totalWithState) * 100)
      : mailboxes.length > 0
        ? 100
        : 0
  const newestSync = getNewestSync(mailboxes)

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold text-foreground">
              Smartlead inbox data
            </h2>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Last updated {formatTime(newestSync)}. Manual refresh pauses the
            next automatic Smartlead sync window.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onRefresh}
          disabled={isRefreshing || syncing.length > 0 || queued.length > 0}
          className="shrink-0"
        >
          <RefreshCw
            className={`mr-2 h-4 w-4 ${
              isRefreshing || syncing.length > 0 ? 'animate-spin' : ''
            }`}
          />
          Refresh inbox data
        </Button>
      </div>

      <div className="border-t border-border px-4 py-3">
        <div className="mb-3 h-2 overflow-hidden rounded bg-muted">
          <div
            className="h-full rounded bg-primary transition-all duration-500"
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
          <div className="flex items-center gap-2 text-muted-foreground">
            <Clock3 className="h-3.5 w-3.5" />
            {queued.length} queued
          </div>
          <div className="flex items-center gap-2 text-muted-foreground">
            <RefreshCw
              className={`h-3.5 w-3.5 ${
                syncing.length > 0 ? 'animate-spin text-primary' : ''
              }`}
            />
            {syncing.length} syncing
          </div>
          <div className="flex items-center gap-2 text-muted-foreground">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            {synced.length} updated
          </div>
          <div className="flex items-center gap-2 text-muted-foreground">
            <XCircle className="h-3.5 w-3.5 text-destructive" />
            {failed.length} needs review
          </div>
        </div>
      </div>

      {active.length > 0 && (
        <div className="border-t border-border bg-muted/30 px-4 py-3">
          <div className="flex flex-wrap gap-2">
            {active.slice(0, 6).map((mailbox) => (
              <span
                key={mailbox.id}
                className="inline-flex max-w-full items-center gap-2 rounded border border-border bg-background px-2 py-1 text-xs text-muted-foreground"
              >
                <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-primary" />
                <span className="truncate">{mailbox.email}</span>
              </span>
            ))}
            {active.length > 6 && (
              <span className="rounded border border-border bg-background px-2 py-1 text-xs text-muted-foreground">
                +{active.length - 6} more
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

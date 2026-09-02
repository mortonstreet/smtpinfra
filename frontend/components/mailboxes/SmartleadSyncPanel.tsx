'use client'

import {
  Activity,
  CheckCircle2,
  Clock3,
  RefreshCw,
  XCircle,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import type {
  MailboxesOverviewStats,
  MailboxWithStats,
} from '@/hooks/api/useMailboxes'

interface SmartleadSyncPanelProps {
  mailboxes: MailboxWithStats[]
  stats?: MailboxesOverviewStats
  isRefreshing: boolean
  onRefresh: () => void
}

function formatTime(value?: string | null) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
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

function Metric({
  label,
  value,
  tone = 'default',
  hint,
}: {
  label: string
  value: string | number
  tone?: 'default' | 'good' | 'bad' | 'warn'
  hint?: string
}) {
  const toneClass = {
    default: 'text-foreground',
    good: 'text-emerald-600',
    bad: 'text-destructive',
    warn: 'text-amber-600',
  }[tone]

  return (
    <div>
      <p className="text-muted-foreground">{label}</p>
      <p className={`text-base font-semibold ${toneClass}`}>{value}</p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function SmartleadSyncPanel({
  mailboxes,
  stats,
  isRefreshing,
  onRefresh,
}: SmartleadSyncPanelProps) {
  // Live progress of the current run comes from the loaded rows so it moves
  // as the table polls. Scope-level reconciliation comes from stats.
  const queued = mailboxes.filter((m) => m.smartleadSyncStatus === 'queued')
  const syncing = mailboxes.filter((m) => m.smartleadSyncStatus === 'syncing')
  const failed = mailboxes.filter((m) => m.smartleadSyncStatus === 'failed')
  const synced = mailboxes.filter((m) => m.smartleadSyncStatus === 'synced')
  const notFound = mailboxes.filter(
    (m) => m.smartleadSyncStatus === 'not_found',
  )
  const active = [...syncing, ...queued]
  const isRunActive = active.length > 0
  const runTotal = active.length + synced.length + failed.length
  const progress =
    runTotal > 0
      ? Math.round(((synced.length + failed.length) / runTotal) * 100)
      : 0

  const localTotal = stats?.totalMailboxes ?? mailboxes.length
  const hasLiveCheck = Boolean(stats?.smartleadLastCheckedAt)
  const liveTotal = stats?.smartleadLiveTotal
  const matched = stats?.smartleadMatched ?? null
  const missing = stats?.smartleadMissing ?? notFound.length
  const externalOnly = stats?.smartleadExternalOnly
  const failedCount = stats?.smartleadFailed ?? failed.length
  const lastChecked = formatTime(
    stats?.smartleadLastCheckedAt ?? getNewestSync(mailboxes),
  )

  const statusLine = isRunActive
    ? `Refreshing ${active.length} inbox${active.length === 1 ? '' : 'es'} from Smartlead.`
    : lastChecked
      ? `Last checked against Smartlead ${lastChecked}.`
      : 'Not yet checked against Smartlead.'

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold text-foreground">
              Smartlead reconciliation
            </h2>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {statusLine} Refresh compares every local inbox with the live
            Smartlead account list, then pulls stats for the ones that exist.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onRefresh}
          disabled={isRefreshing || isRunActive}
          className="shrink-0"
        >
          <RefreshCw
            className={`mr-2 h-4 w-4 ${
              isRefreshing || syncing.length > 0 ? 'animate-spin' : ''
            }`}
          />
          {hasLiveCheck ? 'Recheck Smartlead' : 'Check Smartlead'}
        </Button>
      </div>

      <div className="border-t border-border px-4 py-3">
        <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
          <Metric label="Local inboxes" value={localTotal} hint="SMTP INFRA" />
          <Metric
            label="Smartlead live"
            value={liveTotal ?? '-'}
            hint="Accounts in Smartlead"
          />
          <Metric
            label="Matched"
            value={hasLiveCheck && matched != null ? matched : '-'}
            tone={hasLiveCheck && matched != null ? 'good' : 'default'}
            hint="In both"
          />
          <Metric
            label="Missing"
            value={hasLiveCheck ? missing : '-'}
            tone={hasLiveCheck && missing > 0 ? 'bad' : 'default'}
            hint="Local, not in Smartlead"
          />
          <Metric
            label="Smartlead-only"
            value={externalOnly ?? '-'}
            tone={(externalOnly ?? 0) > 0 ? 'warn' : 'default'}
            hint="Live, not local"
          />
        </div>
      </div>

      {(isRunActive || failedCount > 0) && (
        <div className="border-t border-border px-4 py-3">
          {isRunActive && (
            <div className="mb-3 h-2 overflow-hidden rounded bg-muted">
              <div
                className="h-full rounded bg-primary transition-all duration-500"
                style={{ width: `${progress}%` }}
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            {isRunActive && (
              <>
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
              </>
            )}
            {failedCount > 0 && (
              <div className="flex items-center gap-2 text-muted-foreground">
                <XCircle className="h-3.5 w-3.5 text-destructive" />
                {failedCount} failed to sync
              </div>
            )}
          </div>
        </div>
      )}

      {isRunActive && (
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

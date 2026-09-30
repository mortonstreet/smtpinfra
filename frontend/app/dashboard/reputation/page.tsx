'use client'

import { Fragment, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  FileSearch,
  Info,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { BaseInput } from '@/components/ui/input'
import {
  useRblEvents,
  useRblStatus,
  useRblTargetStatus,
  useRunRblCheck,
} from '@/hooks/api/useReputation'
import { cn } from '@/lib/utils'
import {
  RblCheckSummary,
  RblListing,
  RblTargetRblStatus,
  RblTargetSummary,
} from '@shared/types/src'
import { toast } from 'sonner'
import { ProviderBounceRateChart } from '@/components/dashboard/charts/ProviderBounceRateChart'
import { useActiveOrganization } from '@/hooks/useActiveOrganization'

const CACHE_WINDOW_MS = 24 * 60 * 60 * 1000

// ------------------------------------------------------------------
// formatting helpers
// ------------------------------------------------------------------

function safeDate(value?: string | null) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function absoluteDate(value?: string | null) {
  const date = safeDate(value)
  if (!date) return 'Never'
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function relativeTime(value?: string | null, now?: number) {
  const date = safeDate(value)
  if (!date) return '—'
  const diff = (now ?? Date.now()) - date.getTime()
  if (diff < 30_000) return 'just now'
  return `${formatDistanceToNow(date)} ago`
}

function countdown(ms: number) {
  if (ms <= 0) return 'due now'
  const h = Math.floor(ms / 3_600_000)
  const m = Math.floor((ms % 3_600_000) / 60_000)
  if (h > 0) return `${h}h ${m}m`
  return `${m}m`
}

function formatMs(value?: number | null) {
  return typeof value === 'number' ? `${value}ms` : '—'
}

function isValidIpv4(value: string) {
  const parts = value.trim().split('.')
  return (
    parts.length === 4 &&
    parts.every((part) => {
      if (!/^\d{1,3}$/.test(part)) return false
      const n = Number(part)
      return n >= 0 && n <= 255
    })
  )
}

// ------------------------------------------------------------------
// atoms
// ------------------------------------------------------------------

function Rule({ className }: { className?: string }) {
  return <div className={cn('h-px w-full bg-border', className)} />
}

function MonoLabel({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <span
      className={cn(
        'font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground',
        className,
      )}
    >
      {children}
    </span>
  )
}

function StatusDot({
  tone,
  pulse = false,
}: {
  tone: 'ok' | 'listed' | 'error' | 'pending'
  pulse?: boolean
}) {
  const base = 'inline-block size-2 rounded-full'
  const toneClass = {
    ok: 'bg-emerald-500',
    listed: 'bg-red-600',
    error: 'bg-amber-500',
    pending: 'bg-neutral-300',
  }[tone]

  return (
    <span className="relative inline-flex items-center justify-center">
      {pulse && tone === 'listed' && (
        <span className="absolute inline-block size-3.5 animate-ping rounded-full bg-red-500/40" />
      )}
      <span className={cn(base, toneClass)} />
    </span>
  )
}

function ResultPill({ target }: { target: RblTargetSummary }) {
  const signal = targetSignal(target)
  const advisoryListed = targetAdvisoryCount(target)
  const actionableListed = targetActionableListingCount(target)

  if (!target.last_checked) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-sm border border-dashed border-border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
        <StatusDot tone="pending" />
        pending
      </span>
    )
  }

  if (signal === 'listed') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-sm bg-red-600 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-white">
        <StatusDot tone="listed" pulse />
        {actionableListed} listed
      </span>
    )
  }

  if (signal === 'advisory') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-sm border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-900">
        <Info className="size-3" />
        {advisoryListed} advisory
      </span>
    )
  }

  if (signal === 'error') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-sm border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-900">
        <StatusDot tone="error" />
        {target.error_count} err
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-sm border border-border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-foreground">
      <StatusDot tone="ok" />
      clean
    </span>
  )
}

function SourceRowDot({ source }: { source: RblTargetRblStatus }) {
  if (source.listed && isAdvisoryDomainRbl(source.rbl)) {
    return <Info className="size-3 text-amber-600" />
  }
  if (source.listed) return <StatusDot tone="listed" />
  if (source.status === 'error' || source.error)
    return <StatusDot tone="error" />
  if (source.status === 'unknown') return <StatusDot tone="pending" />
  return <StatusDot tone="ok" />
}

function SourceLabel({ source }: { source: RblTargetRblStatus }) {
  if (source.listed) return 'LISTED'
  if (source.status === 'error' || source.error) return 'ERROR'
  if (source.status === 'unknown') return 'PENDING'
  return 'OK'
}

function sourceReason(source: RblTargetRblStatus) {
  if (source.listed) return source.response ?? 'Listed on DNSBL'
  if (source.error) return source.error
  if (source.status === 'unknown') return 'No result yet'
  return 'No issues detected'
}

const ADVISORY_DOMAIN_RBLS = [/uribl/i, /surbl/i]

function isAdvisoryDomainRbl(name: string) {
  return ADVISORY_DOMAIN_RBLS.some((pattern) => pattern.test(name))
}

function targetSignal(target: RblTargetSummary) {
  const listedNames = target.listed_on ?? []
  const advisoryListed = listedNames.filter(isAdvisoryDomainRbl).length
  const actionableListed =
    listedNames.length > 0
      ? listedNames.length - advisoryListed
      : target.listed_count

  if (actionableListed > 0) return 'listed'
  if (advisoryListed > 0) return 'advisory'
  if (target.error_count > 0) return 'error'
  if (!target.last_checked) return 'pending'
  return 'clean'
}

function targetAdvisoryCount(target: RblTargetSummary) {
  return (target.listed_on ?? []).filter(isAdvisoryDomainRbl).length
}

function targetActionableListingCount(target: RblTargetSummary) {
  const listedNames = target.listed_on ?? []
  if (listedNames.length === 0) return target.listed_count
  return listedNames.filter((name) => !isAdvisoryDomainRbl(name)).length
}

// ------------------------------------------------------------------
// header: freshness rail
// ------------------------------------------------------------------

function FreshnessRail({
  lastChecked,
  monitorDown,
  sourcesTotal,
  fullSourcesTotal,
  domainSourcesTotal,
  abusixEnabled,
  ipsListed,
  ipsTotal,
  domainsListed,
  domainsTotal,
  activeListings,
  isLoading,
}: {
  lastChecked?: string | null
  monitorDown: boolean
  sourcesTotal: number
  fullSourcesTotal: number
  domainSourcesTotal: number
  abusixEnabled: boolean
  ipsListed: number
  ipsTotal: number
  domainsListed: number
  domainsTotal: number
  activeListings: number
  isLoading: boolean
}) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])

  const last = safeDate(lastChecked)
  const elapsed = last ? now - last.getTime() : null
  const pct =
    elapsed !== null
      ? Math.min(100, Math.max(0, (elapsed / CACHE_WINDOW_MS) * 100))
      : 0
  const remaining = elapsed !== null ? CACHE_WINDOW_MS - elapsed : null
  const stale = elapsed !== null && elapsed > CACHE_WINDOW_MS

  const globalTone: 'ok' | 'listed' | 'error' | 'pending' = monitorDown
    ? 'error'
    : ipsListed > 0 || domainsListed > 0 || activeListings > 0
      ? 'listed'
      : ipsTotal + domainsTotal === 0
        ? 'pending'
        : 'ok'

  const globalLabel = monitorDown
    ? 'monitor degraded'
    : ipsListed > 0 || domainsListed > 0 || activeListings > 0
      ? 'action required'
      : ipsTotal + domainsTotal === 0
        ? 'awaiting first scan'
        : 'all clear'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <MonoLabel>REPUTATION · RBL MONITOR</MonoLabel>
            <span className="inline-flex h-px w-8 bg-border" />
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              v1 · 24h cache
            </span>
          </div>
          <h1 className="font-mono text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Sender&nbsp;infrastructure
            <span className="text-muted-foreground/40">.</span>
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Every active server IP is continuously evaluated against{' '}
            {sourcesTotal > 0 ? (
              <>
                <span className="font-mono text-foreground">
                  {sourcesTotal}
                </span>{' '}
                IP DNSBL reputation sources
              </>
            ) : (
              'the configured IP DNSBL reputation sources'
            )}
            .{' '}
            {fullSourcesTotal > 0 ? (
              <>
                The full monitor catalog covers{' '}
                <span className="font-mono text-foreground">
                  {fullSourcesTotal}
                </span>{' '}
                total sources, including {domainSourcesTotal} domain/URI
                sources.
              </>
            ) : (
              'Source coverage loads after the RBL monitor responds.'
            )}{' '}
            Results are cached for 24 hours; row-level re-scans are available
            per monitored target.
          </p>
        </div>
        <div className="flex flex-col items-start gap-1.5 sm:items-end">
          <div className="inline-flex items-center gap-2 rounded-sm border border-border bg-background px-2.5 py-1">
            <StatusDot tone={globalTone} pulse={globalTone === 'listed'} />
            <span className="font-mono text-[11px] uppercase tracking-wider text-foreground">
              {globalLabel}
            </span>
          </div>
          <MonoLabel className="normal-case tracking-normal">
            {abusixEnabled
              ? 'Abusix premium feed enabled'
              : 'Community sources only'}
          </MonoLabel>
        </div>
      </div>

      <div className="space-y-2">
        <Rule />
        <div className="flex items-end justify-between gap-4">
          <div className="flex items-baseline gap-3">
            <MonoLabel>LAST SCAN</MonoLabel>
            <span
              className="font-mono text-sm text-foreground"
              title={absoluteDate(lastChecked)}
            >
              {isLoading ? '—' : relativeTime(lastChecked, now)}
            </span>
          </div>
          <div className="flex items-baseline gap-3">
            <MonoLabel>NEXT AUTO-RECHECK</MonoLabel>
            <span className="font-mono text-sm text-foreground">
              {isLoading
                ? '—'
                : remaining === null
                  ? 'on demand'
                  : stale
                    ? 'due now'
                    : `in ${countdown(remaining)}`}
            </span>
          </div>
        </div>
        <div className="relative h-[3px] w-full overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              'absolute inset-y-0 left-0 transition-[width] duration-700',
              stale ? 'bg-red-500' : 'bg-foreground',
            )}
            style={{ width: `${pct}%` }}
          />
          <div
            className="absolute inset-y-0 right-0 border-l border-border"
            style={{ width: 1 }}
          />
        </div>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------
// metrics
// ------------------------------------------------------------------

function MetricTile({
  label,
  value,
  subtext,
  tone,
  accent,
}: {
  label: string
  value: React.ReactNode
  subtext?: React.ReactNode
  tone?: 'ok' | 'bad' | 'warn' | 'muted'
  accent?: React.ReactNode
}) {
  return (
    <div className="group relative flex h-full flex-col justify-between border-l border-border bg-card/40 px-5 py-5 first:border-l-0">
      <div className="flex items-center justify-between">
        <MonoLabel>{label}</MonoLabel>
        {accent}
      </div>
      <div
        className={cn(
          'mt-6 flex items-baseline gap-2 font-mono text-[32px] font-semibold leading-none tracking-tight',
          tone === 'bad' && 'text-red-600',
          tone === 'warn' && 'text-amber-700',
          tone === 'muted' && 'text-muted-foreground',
        )}
      >
        {value}
      </div>
      {subtext && (
        <div className="mt-2 font-mono text-[11px] text-muted-foreground">
          {subtext}
        </div>
      )}
    </div>
  )
}

function MetricStrip({
  ipsClean,
  ipsTotal,
  ipsListed,
  domainsClean,
  domainsTotal,
  domainsListed,
  activeListings,
  sourcesTotal,
  fullSourcesTotal,
  domainSourcesTotal,
  abusixEnabled,
  isLoading,
}: {
  ipsClean: number
  ipsTotal: number
  ipsListed: number
  domainsClean: number
  domainsTotal: number
  domainsListed: number
  activeListings: number
  sourcesTotal: number
  fullSourcesTotal: number
  domainSourcesTotal: number
  abusixEnabled: boolean
  isLoading: boolean
}) {
  const cleanTargets = ipsClean + domainsClean
  const totalTargets = ipsTotal + domainsTotal
  const listedTargets = ipsListed + domainsListed
  const cleanRatio =
    totalTargets > 0 ? Math.round((cleanTargets / totalTargets) * 100) : 0

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="grid grid-cols-2 md:grid-cols-4">
        <MetricTile
          label="Targets monitored"
          value={
            isLoading ? (
              '—'
            ) : (
              <>
                <span>{ipsTotal}</span>
                <span className="text-base font-normal text-muted-foreground">
                  IP
                </span>
                {domainsTotal > 0 && (
                  <>
                    <span>{domainsTotal}</span>
                    <span className="text-base font-normal text-muted-foreground">
                      domains
                    </span>
                  </>
                )}
              </>
            )
          }
          subtext={
            totalTargets > 0
              ? `${cleanRatio}% clean · ${listedTargets} flagged`
              : 'Connect a server or domain to begin monitoring'
          }
          tone="muted"
        />
        <MetricTile
          label="Clean / Listed"
          value={
            isLoading ? (
              '—'
            ) : (
              <>
                <span
                  className={listedTargets > 0 ? 'text-red-600' : undefined}
                >
                  {cleanTargets}
                </span>
                <span className="text-base font-normal text-muted-foreground">
                  /
                </span>
                <span>{totalTargets}</span>
              </>
            )
          }
          subtext={
            listedTargets > 0
              ? `${listedTargets} require attention`
              : 'No listings detected'
          }
          tone={listedTargets > 0 ? 'bad' : undefined}
        />
        <MetricTile
          label="Active listings"
          value={isLoading ? '—' : activeListings}
          subtext={
            activeListings > 0
              ? 'Aggregate across all targets & sources'
              : 'Zero across all sources'
          }
          tone={activeListings > 0 ? 'bad' : undefined}
          accent={
            activeListings > 0 ? (
              <ShieldAlert className="size-3.5 text-red-600" />
            ) : (
              <ShieldCheck className="size-3.5 text-emerald-600" />
            )
          }
        />
        <MetricTile
          label="IP reputation sources"
          value={isLoading ? '—' : sourcesTotal}
          subtext={
            abusixEnabled
              ? `${fullSourcesTotal} full catalog · ${domainSourcesTotal} domain/URI`
              : `${fullSourcesTotal} full catalog · Abusix skipped`
          }
          tone="muted"
        />
      </div>
    </div>
  )
}

// ------------------------------------------------------------------
// monitor down banner
// ------------------------------------------------------------------

function MonitorBanner({ error }: { error: string }) {
  return (
    <div className="relative overflow-hidden rounded-lg border border-border">
      <div className="absolute inset-y-0 left-0 w-1 bg-red-600" />
      <div className="flex items-start gap-3 bg-red-50/70 py-3.5 pl-5 pr-4">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-700" />
        <div className="flex-1 space-y-1">
          <div className="flex items-center gap-2">
            <MonoLabel className="text-red-700">MONITOR · DEGRADED</MonoLabel>
            <span className="font-mono text-[10px] uppercase tracking-wider text-red-900/60">
              showing last cached data
            </span>
          </div>
          <div className="text-sm text-red-900">
            Server IPs and domains were loaded from the database, but the RBL
            monitor did not respond. Results below may be stale until
            connectivity is restored.
          </div>
          <div className="font-mono text-[11px] text-red-900/70 break-all">
            {error}
          </div>
        </div>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------
// server IP table
// ------------------------------------------------------------------

function SourceBreakdown({
  sources,
  isLoading,
  error,
}: {
  sources: RblTargetRblStatus[] | undefined
  isLoading: boolean
  error?: unknown
}) {
  if (error) {
    return (
      <div className="border-t border-border bg-red-50/40 px-6 py-5 font-mono text-[12px] text-red-800">
        {error instanceof Error
          ? error.message
          : 'Unable to load source breakdown.'}
      </div>
    )
  }

  if (isLoading || !sources) {
    return (
      <div className="border-t border-border bg-muted/30 px-6 py-6">
        <div className="mb-3 h-3 w-40 animate-pulse rounded bg-muted" />
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-7 w-full animate-pulse rounded bg-muted/70"
            />
          ))}
        </div>
      </div>
    )
  }

  const listed = sources.filter((s) => s.listed)
  const advisoryListed = listed.filter((s) => isAdvisoryDomainRbl(s.rbl))
  const actionableListed = listed.filter((s) => !isAdvisoryDomainRbl(s.rbl))
  const errored = sources.filter(
    (s) => !s.listed && (s.error || s.status === 'error'),
  )
  const clean = sources.filter(
    (s) =>
      !s.listed && !s.error && s.status !== 'error' && s.status !== 'unknown',
  )
  const pending = sources.filter(
    (s) => !s.listed && !s.error && s.status === 'unknown',
  )

  const ordered = [
    ...actionableListed,
    ...advisoryListed,
    ...errored,
    ...pending,
    ...clean,
  ]

  return (
    <div className="border-t border-border bg-[linear-gradient(180deg,rgba(0,0,0,0.015),transparent)]">
      <div className="flex items-center justify-between px-6 pt-5">
        <div className="flex items-center gap-3">
          <MonoLabel>SOURCE BREAKDOWN</MonoLabel>
          <span className="font-mono text-[11px] text-muted-foreground">
            {sources.length} sources · {actionableListed.length} actionable ·{' '}
            {advisoryListed.length} advisory · {errored.length} errors
          </span>
        </div>
      </div>
      {advisoryListed.length > 0 && (
        <div className="mx-6 mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          URIBL/SURBL-style domain listings are treated as advisory signals here
          so they do not drown out higher-signal IP or DNSBL issues.
        </div>
      )}
      <div className="mt-3 max-h-[360px] overflow-auto px-3 pb-5">
        <table className="w-full min-w-[720px] border-collapse font-mono text-[12px]">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              <th className="w-32 px-3 py-2 font-medium">status</th>
              <th className="px-3 py-2 font-medium">source</th>
              <th className="px-3 py-2 font-medium">reason</th>
              <th className="w-24 px-3 py-2 text-right font-medium">
                response
              </th>
              <th className="w-24 px-3 py-2 text-right font-medium">action</th>
            </tr>
          </thead>
          <tbody>
            {ordered.map((source) => (
              <tr
                key={source.rbl}
                className={cn(
                  'group/row border-t border-border/60 transition-colors hover:bg-background',
                  source.listed &&
                    !isAdvisoryDomainRbl(source.rbl) &&
                    'bg-red-50/40',
                  source.listed &&
                    isAdvisoryDomainRbl(source.rbl) &&
                    'bg-amber-50/40',
                )}
              >
                <td className="px-3 py-2.5">
                  <span className="inline-flex items-center gap-2">
                    <SourceRowDot source={source} />
                    <span
                      className={cn(
                        'font-semibold tracking-wider',
                        source.listed &&
                          !isAdvisoryDomainRbl(source.rbl) &&
                          'text-red-600',
                        source.listed &&
                          isAdvisoryDomainRbl(source.rbl) &&
                          'text-amber-700',
                        (source.error || source.status === 'error') &&
                          'text-amber-700',
                      )}
                    >
                      {SourceLabel({ source })}
                    </span>
                  </span>
                </td>
                <td className="px-3 py-2.5 text-foreground">{source.rbl}</td>
                <td
                  className="max-w-[340px] truncate px-3 py-2.5 text-muted-foreground"
                  title={sourceReason(source)}
                >
                  {sourceReason(source)}
                </td>
                <td className="px-3 py-2.5 text-right text-muted-foreground">
                  {formatMs(source.response_time_ms)}
                </td>
                <td className="px-3 py-2.5 text-right">
                  {source.listed && source.delist_url ? (
                    <a
                      href={source.delist_url}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(event) => event.stopPropagation()}
                      className="inline-flex items-center gap-1 text-red-700 underline-offset-2 hover:underline"
                    >
                      Delist
                      <ArrowUpRight className="size-3" />
                    </a>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function IpReputationTable({
  targets,
  emptyLabel = 'No active reputation targets yet',
  emptyDescription = 'Once servers and domains are registered, they will appear here and reputation checks will run automatically against every configured source.',
  selectedTarget,
  selectedSources,
  isDetailLoading,
  detailError,
  isChecking,
  checkingTarget,
  isStatusLoading,
  onSelect,
  onCheck,
}: {
  targets: RblTargetSummary[]
  selectedTarget?: string
  selectedSources: RblTargetRblStatus[] | undefined
  isDetailLoading: boolean
  detailError?: unknown
  isChecking: boolean
  checkingTarget?: string
  isStatusLoading: boolean
  onSelect: (target: string) => void
  onCheck: (target: string) => void
  emptyLabel?: string
  emptyDescription?: string
}) {
  if (isStatusLoading) {
    return (
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="grid grid-cols-[3px_minmax(0,1fr)] gap-0">
          <div className="bg-muted" />
          <div className="divide-y divide-border">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center gap-6 px-5 py-5">
                <div className="h-4 w-36 animate-pulse rounded bg-muted" />
                <div className="h-4 w-16 animate-pulse rounded bg-muted/70" />
                <div className="ml-auto h-4 w-24 animate-pulse rounded bg-muted/70" />
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (targets.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 px-8 py-14 text-center">
        <div className="mx-auto flex size-10 items-center justify-center rounded-full border border-border bg-background">
          <ShieldCheck className="size-4 text-muted-foreground" />
        </div>
        <div className="mt-3 font-mono text-[12px] uppercase tracking-wider text-muted-foreground">
          {emptyLabel}
        </div>
        <div className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
          {emptyDescription}
        </div>
      </div>
    )
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="max-h-[680px] overflow-auto">
        <table className="w-full min-w-[960px] border-collapse">
          <thead>
            <tr className="border-b border-border bg-muted/30 text-left">
              <th className="w-1 px-0 py-2" aria-hidden />
              <th className="px-5 py-3 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                target
              </th>
              <th className="w-20 px-3 py-3 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                type
              </th>
              <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                server
              </th>
              <th className="w-32 px-3 py-3 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                result
              </th>
              <th className="w-28 px-3 py-3 text-right font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                sources
              </th>
              <th className="w-40 px-3 py-3 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                checked
              </th>
              <th className="w-28 px-5 py-3 text-right font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                action
              </th>
            </tr>
          </thead>
          <tbody>
            {targets.map((target) => {
              const expanded = selectedTarget === target.value
              const isThisChecking =
                isChecking && checkingTarget === target.value
              const hasIssue = target.listed_count > 0
              const hasError = !hasIssue && target.error_count > 0
              const isPending = !target.last_checked
              const accent = hasIssue
                ? 'bg-red-600'
                : hasError
                  ? 'bg-amber-400'
                  : isPending
                    ? 'bg-neutral-200'
                    : 'bg-transparent'

              return (
                <Fragment key={target.value}>
                  <tr
                    aria-expanded={expanded}
                    className={cn(
                      'group relative cursor-pointer border-b border-border/60 outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/40',
                      expanded && 'bg-muted/30',
                    )}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelect(target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        onSelect(target.value)
                      }
                    }}
                  >
                    <td className={cn('w-1 p-0', accent)} aria-hidden />
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <ChevronDown
                          className={cn(
                            'size-3.5 text-muted-foreground transition-transform duration-200',
                            !expanded && '-rotate-90',
                          )}
                        />
                        <div
                          className={cn(
                            'font-mono text-[13px] font-medium tracking-tight',
                            hasIssue ? 'text-red-700' : 'text-foreground',
                          )}
                        >
                          {target.value}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-4">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        {target.type}
                      </span>
                    </td>
                    <td className="px-3 py-4 text-sm text-muted-foreground">
                      <span className="block max-w-[240px] truncate">
                        {target.label ?? '—'}
                      </span>
                    </td>
                    <td className="px-3 py-4">
                      <ResultPill target={target} />
                    </td>
                    <td className="px-3 py-4 text-right font-mono text-[12px]">
                      <span
                        className={cn(
                          target.listed_count > 0 && 'text-red-600',
                          target.listed_count === 0 && 'text-foreground',
                        )}
                      >
                        {target.listed_count}
                      </span>
                      <span className="text-muted-foreground">
                        {' / '}
                        {target.error_count}
                      </span>
                      <span className="ml-1 text-muted-foreground">err</span>
                    </td>
                    <td className="px-3 py-4 font-mono text-[12px] text-muted-foreground">
                      <span title={absoluteDate(target.last_checked)}>
                        {target.last_checked
                          ? relativeTime(target.last_checked)
                          : 'never'}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={isChecking}
                        onClick={(event) => {
                          event.stopPropagation()
                          onCheck(target.value)
                        }}
                        className="h-7 rounded-sm font-mono text-[11px] uppercase tracking-wider"
                      >
                        {isThisChecking ? (
                          <RefreshCw className="size-3 animate-spin" />
                        ) : (
                          'Rescan'
                        )}
                      </Button>
                    </td>
                  </tr>
                  {expanded && (
                    <tr>
                      <td colSpan={8} className="p-0">
                        <SourceBreakdown
                          sources={selectedSources}
                          isLoading={isDetailLoading}
                          error={detailError}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------
// active listings panel
// ------------------------------------------------------------------

function ActiveListingsPanel({ listings }: { listings: RblListing[] }) {
  const actionableListings = listings.filter(
    (listing) => !isAdvisoryDomainRbl(listing.rbl),
  )
  const advisoryListings = listings.filter((listing) =>
    isAdvisoryDomainRbl(listing.rbl),
  )
  const orderedListings = [...actionableListings, ...advisoryListings]

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
        <div className="flex items-center gap-2">
          <MonoLabel>ACTIVE LISTINGS</MonoLabel>
          {listings.length > 0 && (
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider',
                actionableListings.length > 0
                  ? 'bg-red-600 text-white'
                  : 'border border-amber-300 bg-amber-50 text-amber-900',
              )}
            >
              {actionableListings.length > 0 ? (
                <StatusDot tone="listed" pulse />
              ) : (
                <Info className="size-3" />
              )}
              {actionableListings.length > 0
                ? `${actionableListings.length} action`
                : `${advisoryListings.length} advisory`}
            </span>
          )}
        </div>
        {listings.length > 0 && (
          <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            {actionableListings.length > 0
              ? 'action required'
              : 'domain advisory only'}
          </span>
        )}
      </div>

      {listings.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-12 text-center">
          <ShieldCheck className="size-5 text-emerald-600" />
          <div className="font-mono text-[12px] uppercase tracking-wider text-foreground">
            no active listings
          </div>
          <div className="max-w-xs text-xs text-muted-foreground">
            All monitored targets are passing every configured reputation
            source.
          </div>
        </div>
      ) : (
        <ul className="max-h-[520px] divide-y divide-border overflow-y-auto">
          {orderedListings.map((listing) => {
            const advisory = isAdvisoryDomainRbl(listing.rbl)

            return (
              <li
                key={`${listing.target}-${listing.rbl}`}
                className={cn(
                  'group relative px-5 py-4 transition-colors',
                  advisory ? 'hover:bg-amber-50/40' : 'hover:bg-red-50/40',
                )}
              >
                <div
                  className={cn(
                    'absolute inset-y-2 left-0 w-0.5',
                    advisory ? 'bg-amber-400' : 'bg-red-600',
                  )}
                />
                <div className="flex items-start justify-between gap-3 pl-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono text-[13px] font-semibold text-foreground">
                        {listing.target}
                      </span>
                      <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        {listing.type}
                      </span>
                    </div>
                    <div
                      className={cn(
                        'flex items-center gap-1.5 font-mono text-[11px]',
                        advisory ? 'text-amber-700' : 'text-red-700',
                      )}
                    >
                      {advisory ? (
                        <Info className="size-3" />
                      ) : (
                        <StatusDot tone="listed" />
                      )}
                      <span className="truncate">{listing.rbl}</span>
                      {advisory && (
                        <span className="text-muted-foreground">advisory</span>
                      )}
                    </div>
                    {listing.response && (
                      <div
                        className="truncate font-mono text-[11px] text-muted-foreground"
                        title={listing.response}
                      >
                        {listing.response}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    {listing.delist_url ? (
                      <a
                        href={listing.delist_url}
                        target="_blank"
                        rel="noreferrer"
                        className={cn(
                          'inline-flex items-center gap-1 rounded-sm px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider transition-colors',
                          advisory
                            ? 'border border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'
                            : 'border border-red-200 bg-red-600 text-white hover:bg-red-700',
                        )}
                      >
                        Delist
                        <ArrowUpRight className="size-3" />
                      </a>
                    ) : (
                      <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        manual delist
                      </span>
                    )}
                    <span
                      className="font-mono text-[10px] text-muted-foreground"
                      title={absoluteDate(listing.detected_at)}
                    >
                      {listing.detected_at
                        ? relativeTime(listing.detected_at)
                        : '—'}
                    </span>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

// ------------------------------------------------------------------
// manual scan
// ------------------------------------------------------------------

function ManualScanPanel({
  value,
  result,
  isScanning,
  onValueChange,
  onScan,
}: {
  value: string
  result?: RblCheckSummary
  isScanning: boolean
  onValueChange: (value: string) => void
  onScan: () => void
}) {
  const resultSources = result?.results ?? []

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
        <MonoLabel>MANUAL SCAN</MonoLabel>
        <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
          ad-hoc
        </span>
      </div>
      <div className="flex-1 space-y-4 px-5 py-4">
        <div className="relative flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <BaseInput
              value={value}
              onChange={(event) => onValueChange(event.target.value)}
              placeholder="87.99.137.177"
              className="h-9 rounded-sm pl-8 font-mono text-sm"
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  onScan()
                }
              }}
            />
          </div>
          <Button
            onClick={onScan}
            disabled={isScanning}
            className="h-9 rounded-sm font-mono text-[11px] uppercase tracking-wider"
          >
            {isScanning ? (
              <>
                <RefreshCw className="size-3.5 animate-spin" /> scanning
              </>
            ) : (
              'Run scan'
            )}
          </Button>
        </div>
        <p className="font-mono text-[11px] leading-relaxed text-muted-foreground">
          Paste any IPv4 address to query every configured source on demand.
          Results here bypass the 24&#8209;hour cache but do not affect the
          Server IPs table above.
        </p>

        {result && (
          <div className="space-y-3">
            <Rule />
            <div className="grid grid-cols-4 gap-0 border border-border">
              <ScanStat label="sources" value={result.checked_rbls} />
              <ScanStat
                label="listed"
                value={result.listed}
                tone={result.listed > 0 ? 'bad' : undefined}
              />
              <ScanStat
                label="errors"
                value={result.errors}
                tone={result.errors > 0 ? 'warn' : undefined}
              />
              <ScanStat
                label="new events"
                value={result.new_events}
                tone={result.new_events > 0 ? 'bad' : undefined}
              />
            </div>
            <div className="overflow-hidden rounded-sm border border-border">
              <SourceBreakdown sources={resultSources} isLoading={false} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function ScanStat({
  label,
  value,
  tone,
}: {
  label: string
  value: number
  tone?: 'bad' | 'warn'
}) {
  return (
    <div className="border-l border-border px-3 py-2.5 first:border-l-0">
      <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
        {label}
      </div>
      <div
        className={cn(
          'mt-1 font-mono text-lg font-semibold leading-none',
          tone === 'bad' && 'text-red-600',
          tone === 'warn' && 'text-amber-700',
        )}
      >
        {value}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------
// recent events timeline
// ------------------------------------------------------------------

function EventLog({
  events,
}: {
  events: {
    id: number
    target: string
    rbl: string
    event: string
    response?: string | null
    detected_at: string
  }[]
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
        <div className="flex items-center gap-3">
          <MonoLabel>STATE-CHANGE LOG</MonoLabel>
          <span className="font-mono text-[11px] text-muted-foreground">
            last {events.length}
          </span>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
          monitored targets · most recent first
        </span>
      </div>

      {events.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <div className="font-mono text-[12px] uppercase tracking-wider text-muted-foreground">
            no state changes yet
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            Listing and delisting events will appear here as they are detected.
          </div>
        </div>
      ) : (
        <ol className="max-h-[420px] divide-y divide-border overflow-y-auto">
          {events.map((event) => {
            const isListed = event.event === 'listed'
            return (
              <li
                key={event.id}
                className="grid grid-cols-[auto_1fr_auto] items-baseline gap-4 px-5 py-3"
              >
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-sm px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider',
                    isListed
                      ? 'bg-red-600 text-white'
                      : 'border border-emerald-200 bg-emerald-50 text-emerald-700',
                  )}
                >
                  <StatusDot tone={isListed ? 'listed' : 'ok'} />
                  {event.event}
                </span>
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-baseline gap-2 font-mono text-[13px]">
                    <span className="font-semibold text-foreground">
                      {event.target}
                    </span>
                    <span className="text-muted-foreground">→</span>
                    <span className="truncate text-muted-foreground">
                      {event.rbl}
                    </span>
                  </div>
                  {event.response && (
                    <div
                      className="truncate font-mono text-[11px] text-muted-foreground"
                      title={event.response}
                    >
                      {event.response}
                    </div>
                  )}
                </div>
                <span
                  className="shrink-0 font-mono text-[11px] text-muted-foreground"
                  title={absoluteDate(event.detected_at)}
                >
                  {relativeTime(event.detected_at)}
                </span>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

// ------------------------------------------------------------------
// page
// ------------------------------------------------------------------

export default function ReputationPage() {
  const { activeOrganization } = useActiveOrganization()
  const [selectedTarget, setSelectedTarget] = useState<string>()
  const [manualIp, setManualIp] = useState('')
  const [manualResult, setManualResult] = useState<RblCheckSummary>()
  const [checkingTarget, setCheckingTarget] = useState<string>()
  const [targetFilter, setTargetFilter] = useState<
    'attention' | 'advisory' | 'domains' | 'ips' | 'all'
  >('attention')
  const [targetSearch, setTargetSearch] = useState('')

  const { data: status, isPending: isStatusLoading } = useRblStatus()
  const {
    data: targetDetail,
    isFetching: isDetailFetching,
    error: detailError,
  } = useRblTargetStatus(selectedTarget)
  const { data: events = [] } = useRblEvents({ limit: 20 })
  const runCheck = useRunRblCheck()

  const summary = status?.summary
  const targetRows = useMemo(
    () =>
      [...(status?.targets ?? [])].sort((a, b) => {
        const signalOrder = {
          listed: 0,
          advisory: 1,
          error: 2,
          pending: 3,
          clean: 4,
        }
        const signalDiff =
          signalOrder[targetSignal(a)] - signalOrder[targetSignal(b)]
        if (signalDiff !== 0) return signalDiff

        const aActionable = targetActionableListingCount(a)
        const bActionable = targetActionableListingCount(b)
        if (aActionable !== bActionable) {
          return bActionable - aActionable
        }
        if (a.error_count !== b.error_count) {
          return b.error_count - a.error_count
        }
        return a.value.localeCompare(b.value)
      }),
    [status?.targets],
  )
  const filteredTargetRows = useMemo(() => {
    const query = targetSearch.trim().toLowerCase()

    return targetRows.filter((target) => {
      const signal = targetSignal(target)
      const matchesFilter =
        targetFilter === 'all' ||
        (targetFilter === 'attention' &&
          (signal === 'listed' || signal === 'error')) ||
        (targetFilter === 'advisory' && signal === 'advisory') ||
        (targetFilter === 'domains' && target.type === 'domain') ||
        (targetFilter === 'ips' && target.type === 'ip')

      if (!matchesFilter) return false
      if (!query) return true

      return (
        target.value.toLowerCase().includes(query) ||
        (target.label ?? '').toLowerCase().includes(query) ||
        target.listed_on.some((source) => source.toLowerCase().includes(query))
      )
    })
  }, [targetFilter, targetRows, targetSearch])
  const targetValues = useMemo(
    () => new Set(targetRows.map((target) => target.value)),
    [targetRows],
  )
  const activeListings = status?.listings ?? []
  const targetEvents = useMemo(
    () => events.filter((event) => targetValues.has(event.target)),
    [events, targetValues],
  )
  const selectedSources =
    targetDetail && targetDetail.target === selectedTarget
      ? targetDetail.rbls
      : undefined
  const ipSourcesTotal = summary?.ip_rbls_total ?? summary?.rbls_total ?? 0
  const fullSourcesTotal = summary?.rbls_total ?? ipSourcesTotal
  const domainSourcesTotal =
    summary?.domain_rbls_total ?? Math.max(0, fullSourcesTotal - ipSourcesTotal)

  const toggleTarget = (target: string) => {
    setSelectedTarget((current) => (current === target ? undefined : target))
  }

  const handleCheckTarget = (target: string) => {
    setCheckingTarget(target)
    runCheck.mutate(target, {
      onSuccess: (result) => {
        toast.success(`Checked ${result.checked_rbls} sources for ${target}`)
      },
      onError: (error) => {
        toast.error(error instanceof Error ? error.message : 'Check failed')
      },
      onSettled: () => {
        setCheckingTarget(undefined)
      },
    })
  }

  const handleManualScan = () => {
    const value = manualIp.trim()

    if (!isValidIpv4(value)) {
      toast.error('Enter a valid IPv4 address')
      return
    }

    setCheckingTarget(value)
    runCheck.mutate(value, {
      onSuccess: (result) => {
        setManualResult(result)
        toast.success(`Checked ${result.checked_rbls} sources for ${value}`)
      },
      onError: (error) => {
        toast.error(error instanceof Error ? error.message : 'Check failed')
      },
      onSettled: () => {
        setCheckingTarget(undefined)
      },
    })
  }

  const monitorError = status?.monitor_error ?? undefined

  return (
    <div className="mx-auto w-full max-w-7xl space-y-8 py-4 sm:py-6">
      <FreshnessRail
        lastChecked={summary?.last_checked}
        monitorDown={Boolean(monitorError)}
        sourcesTotal={ipSourcesTotal}
        fullSourcesTotal={fullSourcesTotal}
        domainSourcesTotal={domainSourcesTotal}
        abusixEnabled={Boolean(summary?.abusix_enabled)}
        ipsListed={summary?.ips_listed ?? 0}
        ipsTotal={summary?.ips_total ?? 0}
        domainsListed={summary?.domains_listed ?? 0}
        domainsTotal={summary?.domains_total ?? 0}
        activeListings={summary?.active_listings ?? 0}
        isLoading={isStatusLoading}
      />

      {monitorError && <MonitorBanner error={monitorError} />}

      <Link
        href="/dashboard/reputation/audit"
        className="group flex items-center justify-between gap-4 rounded-lg border border-border bg-card px-4 py-3 transition-colors hover:bg-muted/50"
      >
        <div className="flex items-center gap-3">
          <FileSearch className="size-4 text-muted-foreground" />
          <div>
            <div className="text-sm font-medium">Client domain audit</div>
            <div className="text-xs text-muted-foreground">
              Paste any domains for a full blocklist and authentication audit, downloadable as a branded PDF.
            </div>
          </div>
        </div>
        <ArrowUpRight className="size-4 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      </Link>

      {/* Blocklists tell you who has flagged the IP. This tells you what the
          receiving providers are actually doing with the mail. */}
      {activeOrganization?.id && (
        <ProviderBounceRateChart organizationId={activeOrganization.id} />
      )}

      <MetricStrip
        ipsClean={summary?.ips_clean ?? 0}
        ipsTotal={summary?.ips_total ?? 0}
        ipsListed={summary?.ips_listed ?? 0}
        domainsClean={summary?.domains_clean ?? 0}
        domainsTotal={summary?.domains_total ?? 0}
        domainsListed={summary?.domains_listed ?? 0}
        activeListings={summary?.active_listings ?? 0}
        sourcesTotal={ipSourcesTotal}
        fullSourcesTotal={fullSourcesTotal}
        domainSourcesTotal={domainSourcesTotal}
        abusixEnabled={Boolean(summary?.abusix_enabled)}
        isLoading={isStatusLoading}
      />

      <section className="space-y-3">
        <div className="flex items-end justify-between gap-3">
          <div className="space-y-1">
            <MonoLabel>01 · SERVER IPs &amp; DOMAINS</MonoLabel>
            <h2 className="font-mono text-lg font-semibold tracking-tight text-foreground">
              Active reputation monitoring
            </h2>
            <p className="max-w-2xl text-sm text-muted-foreground">
              Server IPs and sending domains are loaded directly from your
              inventory. Click any row to expand the per-source result table, or
              rescan to bypass the cache.
            </p>
          </div>
          <div className="text-right">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              showing
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold leading-none tracking-tight">
              {filteredTargetRows.length.toString().padStart(2, '0')}
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1">
            {[
              ['attention', 'Attention'],
              ['advisory', 'Advisory'],
              ['domains', 'Domains'],
              ['ips', 'IPs'],
              ['all', 'All'],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() =>
                  setTargetFilter(
                    value as
                      | 'attention'
                      | 'advisory'
                      | 'domains'
                      | 'ips'
                      | 'all',
                  )
                }
                className={cn(
                  'rounded-md px-2.5 py-1.5 font-mono text-[11px] font-medium uppercase tracking-wider transition-colors',
                  targetFilter === value
                    ? 'bg-foreground text-background'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="relative sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <BaseInput
              value={targetSearch}
              onChange={(event) => setTargetSearch(event.target.value)}
              placeholder="Filter target, server, source..."
              className="h-9 rounded-md pl-8 font-mono text-xs"
            />
          </div>
        </div>
        <IpReputationTable
          targets={filteredTargetRows}
          emptyLabel="No targets match this view"
          emptyDescription="Change the filter or search term to inspect the rest of the latest scan."
          selectedTarget={selectedTarget}
          selectedSources={selectedSources}
          isDetailLoading={isDetailFetching}
          detailError={detailError}
          isChecking={runCheck.isPending}
          checkingTarget={checkingTarget}
          isStatusLoading={isStatusLoading}
          onSelect={toggleTarget}
          onCheck={handleCheckTarget}
        />
      </section>

      <section className="space-y-3">
        <div>
          <MonoLabel>02 · ACTIVE LISTINGS &amp; MANUAL TOOLS</MonoLabel>
        </div>
        <div className="grid gap-4 lg:grid-cols-[1fr_440px]">
          <ActiveListingsPanel listings={activeListings} />
          <ManualScanPanel
            value={manualIp}
            result={manualResult}
            isScanning={runCheck.isPending}
            onValueChange={setManualIp}
            onScan={handleManualScan}
          />
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <MonoLabel>03 · STATE CHANGES</MonoLabel>
        </div>
        <EventLog events={targetEvents} />
      </section>
    </div>
  )
}

'use client'

import { Fragment, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle,
  ChevronDown,
  ChevronRight,
  Circle,
  ExternalLink,
  XCircle,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { BaseInput } from '@/components/ui/input'
import {
  useAddRblTarget,
  useDiscoverRblTargets,
  useRblEvents,
  useRblStatus,
  useRblTargetStatus,
  useRunRblCheck,
  useRunRblInfrastructureCheck,
} from '@/hooks/api/useReputation'
import { cn } from '@/lib/utils'
import {
  RblListing,
  RblTargetRblStatus,
  RblTargetSummary,
} from '@shared/types/src'
import { toast } from 'sonner'

function formatDate(value?: string | null) {
  if (!value) return 'Never'

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Never'

  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function formatResponseTime(value?: number | null) {
  return typeof value === 'number' ? String(value) : '-'
}

function targetStatus(target: RblTargetSummary) {
  if (!target.last_checked) {
    return {
      label: 'Not checked',
      variant: 'outline' as const,
      tone: 'text-muted-foreground',
    }
  }

  if (target.listed_count > 0) {
    return {
      label: `${target.listed_count} listed`,
      variant: 'destructive' as const,
      tone: 'text-red-600',
    }
  }

  if (target.error_count > 0) {
    return {
      label: `${target.error_count} errors`,
      variant: 'warning' as const,
      tone: 'text-yellow-700',
    }
  }

  return {
    label: 'Clean',
    variant: 'success' as const,
    tone: 'text-green-600',
  }
}

function sourceStatus(source: RblTargetRblStatus) {
  if (source.listed) {
    return {
      label: 'LISTED',
      variant: 'destructive' as const,
      icon: <XCircle className="size-5 text-red-600" />,
    }
  }

  if (source.status === 'error' || source.error) {
    return {
      label: 'ERROR',
      variant: 'warning' as const,
      icon: <AlertTriangle className="size-5 text-yellow-700" />,
    }
  }

  if (source.status === 'unknown') {
    return {
      label: 'PENDING',
      variant: 'outline' as const,
      icon: <Circle className="size-5 text-muted-foreground" />,
    }
  }

  return {
    label: 'OK',
    variant: 'success' as const,
    icon: <CheckCircle className="size-5 text-green-600" />,
  }
}

function sourceReason(source: RblTargetRblStatus) {
  if (source.listed) return source.response ?? 'Listed'
  if (source.error) return source.error
  if (source.status === 'unknown') return 'No result yet'
  return '-'
}

function MetricCard({
  title,
  value,
  subtitle,
  tone,
}: {
  title: string
  value: string | number
  subtitle?: string
  tone?: 'good' | 'warning' | 'bad'
}) {
  return (
    <div className="rounded-lg border bg-card p-4 shadow-sm">
      <div className="text-sm text-muted-foreground">{title}</div>
      <div
        className={cn(
          'mt-1 text-2xl font-semibold',
          tone === 'good' && 'text-green-600',
          tone === 'warning' && 'text-yellow-700',
          tone === 'bad' && 'text-red-600',
        )}
      >
        {value}
      </div>
      {subtitle && (
        <div className="mt-1 text-xs text-muted-foreground">{subtitle}</div>
      )}
    </div>
  )
}

function TargetBreakdown({
  target,
  sources,
  isLoading,
}: {
  target: string
  sources: RblTargetRblStatus[] | undefined
  isLoading: boolean
}) {
  if (isLoading || !sources) {
    return (
      <div className="px-4 py-6 text-sm text-muted-foreground">
        Loading source breakdown for {target}...
      </div>
    )
  }

  return (
    <div className="bg-muted/20 px-4 py-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <div className="text-sm font-medium">Source Breakdown</div>
          <div className="text-xs text-muted-foreground">
            {sources.length} DNSBL and URI reputation sources
          </div>
        </div>
      </div>
      <div className="overflow-x-auto rounded-lg border bg-background">
        <table className="w-full min-w-[820px] border-collapse text-sm">
          <thead>
            <tr className="border-b bg-muted/70 text-left text-muted-foreground">
              <th className="w-40 px-3 py-3 font-medium">Status</th>
              <th className="px-3 py-3 font-medium">Blacklist</th>
              <th className="px-3 py-3 font-medium">Reason</th>
              <th className="w-24 px-3 py-3 font-medium">TTL</th>
              <th className="w-32 px-3 py-3 text-right font-medium">
                ResponseTime
              </th>
              <th className="w-28 px-3 py-3 text-right font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {sources.map((source) => {
              const status = sourceStatus(source)
              return (
                <tr key={source.rbl} className="border-b last:border-0">
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-2">
                      {status.icon}
                      <span className="font-medium">{status.label}</span>
                    </div>
                  </td>
                  <td className="px-3 py-3 font-medium">{source.rbl}</td>
                  <td className="px-3 py-3 text-muted-foreground">
                    {sourceReason(source)}
                  </td>
                  <td className="px-3 py-3 text-muted-foreground">-</td>
                  <td className="px-3 py-3 text-right font-mono">
                    {formatResponseTime(source.response_time_ms)}
                  </td>
                  <td className="px-3 py-3 text-right">
                    {source.listed && source.delist_url ? (
                      <Button variant="outline" size="sm" asChild>
                        <a
                          href={source.delist_url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(event) => event.stopPropagation()}
                        >
                          Delist
                          <ExternalLink className="size-3" />
                        </a>
                      </Button>
                    ) : (
                      <span className="text-xs text-muted-foreground">-</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function TargetRecordsTable({
  targets,
  selectedTarget,
  selectedSources,
  isDetailLoading,
  isChecking,
  onSelect,
  onCheck,
}: {
  targets: RblTargetSummary[]
  selectedTarget?: string
  selectedSources: RblTargetRblStatus[] | undefined
  isDetailLoading: boolean
  isChecking: boolean
  onSelect: (target: string) => void
  onCheck: (target: string) => void
}) {
  if (targets.length === 0) {
    return (
      <Card className="rounded-lg">
        <CardContent className="py-10">
          <div className="text-center text-sm text-muted-foreground">
            Existing server IPs will appear here automatically.
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="overflow-hidden rounded-lg py-0">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[940px] border-collapse">
          <thead>
            <tr className="border-b bg-muted/60 text-left text-sm text-muted-foreground">
              <th className="w-10 px-4 py-3 font-medium" />
              <th className="px-4 py-3 font-medium">Target</th>
              <th className="w-24 px-4 py-3 font-medium">Type</th>
              <th className="px-4 py-3 font-medium">Record</th>
              <th className="w-32 px-4 py-3 font-medium">Result</th>
              <th className="w-32 px-4 py-3 text-right font-medium">Sources</th>
              <th className="w-40 px-4 py-3 font-medium">Last Checked</th>
              <th className="w-28 px-4 py-3 text-right font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {targets.map((target) => {
              const expanded = selectedTarget === target.value
              const status = targetStatus(target)
              return (
                <Fragment key={target.value}>
                  <tr
                    aria-expanded={expanded}
                    className={cn(
                      'cursor-pointer border-b outline-none transition-colors hover:bg-muted/30 focus-visible:bg-muted/30',
                      expanded && 'bg-muted/20',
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
                    <td className="px-4 py-4">
                      {expanded ? (
                        <ChevronDown className="size-4 text-muted-foreground" />
                      ) : (
                        <ChevronRight className="size-4 text-muted-foreground" />
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <div className="font-mono text-sm font-medium">
                        {target.value}
                      </div>
                      {target.listed_on.length > 0 && (
                        <div className="mt-1 max-w-[420px] truncate text-xs text-red-600">
                          {target.listed_on.join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <Badge variant="outline">
                        {target.type.toUpperCase()}
                      </Badge>
                    </td>
                    <td className="px-4 py-4 text-sm text-muted-foreground">
                      {target.label ?? 'Server target'}
                    </td>
                    <td className="px-4 py-4">
                      <Badge variant={status.variant}>{status.label}</Badge>
                    </td>
                    <td className="px-4 py-4 text-right text-sm">
                      <span className={status.tone}>
                        {target.listed_count} listed
                      </span>
                      <span className="text-muted-foreground">
                        {' '}
                        / {target.error_count} errors
                      </span>
                    </td>
                    <td className="px-4 py-4 text-sm text-muted-foreground">
                      {formatDate(target.last_checked)}
                    </td>
                    <td className="px-4 py-4 text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={isChecking}
                        onClick={(event) => {
                          event.stopPropagation()
                          onCheck(target.value)
                        }}
                      >
                        Check
                      </Button>
                    </td>
                  </tr>
                  {expanded && (
                    <tr className="border-b">
                      <td colSpan={8} className="p-0">
                        <TargetBreakdown
                          target={target.value}
                          sources={selectedSources}
                          isLoading={isDetailLoading}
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
    </Card>
  )
}

function ActiveListings({ listings }: { listings: RblListing[] }) {
  return (
    <Card className="rounded-lg">
      <CardHeader>
        <CardTitle>Active Listings</CardTitle>
      </CardHeader>
      <CardContent>
        {listings.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            No active RBL listings detected.
          </div>
        ) : (
          <div className="space-y-3">
            {listings.map((listing) => (
              <div
                key={`${listing.target}-${listing.rbl}`}
                className="rounded-lg border p-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-mono text-sm font-medium">
                      {listing.target}
                    </div>
                    <div className="mt-1 text-sm text-muted-foreground">
                      {listing.rbl}
                      {listing.response ? ` / ${listing.response}` : ''}
                    </div>
                  </div>
                  <Badge variant="destructive">{listing.type}</Badge>
                </div>
                <div className="mt-3 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                  <span>{formatDate(listing.detected_at)}</span>
                  {listing.delist_url ? (
                    <Button variant="outline" size="sm" asChild>
                      <a
                        href={listing.delist_url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Delist
                      </a>
                    </Button>
                  ) : (
                    <span>Manual delist</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export default function ReputationPage() {
  const [selectedTarget, setSelectedTarget] = useState<string>()
  const [seedDomains, setSeedDomains] = useState('')
  const [newTarget, setNewTarget] = useState({
    value: '',
    type: 'ip' as 'ip' | 'domain',
    label: '',
  })

  const {
    data: status,
    isPending: isStatusLoading,
    isError: isStatusError,
    error: statusError,
  } = useRblStatus()
  const { data: targetDetail, isFetching: isDetailFetching } =
    useRblTargetStatus(selectedTarget)
  const { data: events = [] } = useRblEvents({ limit: 20 })
  const runCheck = useRunRblCheck()
  const runInfrastructureCheck = useRunRblInfrastructureCheck()
  const discoverTargets = useDiscoverRblTargets()
  const addTarget = useAddRblTarget()

  const summary = status?.summary
  const targetRows = useMemo(
    () =>
      [...(status?.targets ?? [])].sort((a, b) => {
        if (a.type !== b.type) return a.type === 'ip' ? -1 : 1
        return a.value.localeCompare(b.value)
      }),
    [status?.targets],
  )
  const activeListings = status?.listings ?? []
  const selectedSources =
    targetDetail && targetDetail.target === selectedTarget
      ? targetDetail.rbls
      : undefined

  const metricTone = useMemo(
    () => ({
      ips:
        (summary?.ips_listed ?? 0) > 0 ? ('bad' as const) : ('good' as const),
      domains:
        (summary?.domains_listed ?? 0) > 0
          ? ('bad' as const)
          : ('good' as const),
      listings:
        (summary?.active_listings ?? 0) > 0
          ? ('bad' as const)
          : ('good' as const),
      lastChecked: summary?.last_checked
        ? ('good' as const)
        : ('warning' as const),
    }),
    [summary],
  )

  const toggleTarget = (target: string) => {
    setSelectedTarget((current) => (current === target ? undefined : target))
  }

  const handleRunFullCheck = () => {
    runInfrastructureCheck.mutate('all', {
      onSuccess: (result) => {
        toast.success(
          `Checked ${result.checked_targets} targets across ${result.checked_rbls} sources`,
        )
      },
      onError: (error) => {
        toast.error(error instanceof Error ? error.message : 'Check failed')
      },
    })
  }

  const handleCheckTarget = (target: string) => {
    runCheck.mutate(target, {
      onSuccess: (result) => {
        toast.success(`Checked ${result.checked_rbls} sources for ${target}`)
      },
      onError: (error) => {
        toast.error(error instanceof Error ? error.message : 'Check failed')
      },
    })
  }

  const handleDiscover = () => {
    const domains = seedDomains
      .split(/[\n,]/)
      .map((domain) => domain.trim())
      .filter(Boolean)

    if (domains.length === 0) {
      toast.error('Enter at least one seed domain')
      return
    }

    discoverTargets.mutate(domains, {
      onSuccess: (result) => {
        toast.success(
          `Discovered ${result.discovered} targets and added ${result.inserted}`,
        )
        setSeedDomains('')
      },
      onError: (error) => {
        toast.error(error instanceof Error ? error.message : 'Discovery failed')
      },
    })
  }

  const handleAddTarget = () => {
    if (!newTarget.value.trim()) {
      toast.error('Target value is required')
      return
    }

    addTarget.mutate(
      {
        value: newTarget.value.trim(),
        type: newTarget.type,
        label: newTarget.label.trim() || undefined,
      },
      {
        onSuccess: () => {
          toast.success('Target added')
          setNewTarget({ value: '', type: 'ip', label: '' })
        },
        onError: (error) => {
          toast.error(error instanceof Error ? error.message : 'Add failed')
        },
      },
    )
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 py-2 sm:py-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Reputation
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Monitor shared sending IPs and domains across RBL sources.
          </p>
        </div>
        <Button
          onClick={handleRunFullCheck}
          disabled={runInfrastructureCheck.isPending || isStatusError}
        >
          {runInfrastructureCheck.isPending ? 'Checking...' : 'Run full check'}
        </Button>
      </div>

      {isStatusError && (
        <Card className="rounded-lg border-red-200 bg-red-50 text-red-950">
          <CardContent className="py-4 text-sm">
            {statusError instanceof Error
              ? statusError.message
              : 'RBL monitor is unavailable.'}
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <MetricCard
          title="IPs Clean"
          value={
            isStatusLoading
              ? '-'
              : `${summary?.ips_clean ?? 0}/${summary?.ips_total ?? 0}`
          }
          tone={metricTone.ips}
        />
        <MetricCard
          title="Domains Clean"
          value={
            isStatusLoading
              ? '-'
              : `${summary?.domains_clean ?? 0}/${summary?.domains_total ?? 0}`
          }
          tone={metricTone.domains}
        />
        <MetricCard
          title="Active Listings"
          value={isStatusLoading ? '-' : (summary?.active_listings ?? 0)}
          subtitle={`${summary?.rbls_total ?? 0} sources configured`}
          tone={metricTone.listings}
        />
        <MetricCard
          title="Last Checked"
          value={formatDate(summary?.last_checked)}
          subtitle={
            summary?.abusix_enabled ? 'Abusix enabled' : 'Abusix skipped'
          }
          tone={metricTone.lastChecked}
        />
      </div>

      <div>
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-medium">Target Records</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Server IPs are loaded automatically; click a row for source-level
              results.
            </p>
          </div>
          <div className="text-sm text-muted-foreground">
            {targetRows.length} records
          </div>
        </div>
        <TargetRecordsTable
          targets={targetRows}
          selectedTarget={selectedTarget}
          selectedSources={selectedSources}
          isDetailLoading={isDetailFetching}
          isChecking={runCheck.isPending}
          onSelect={toggleTarget}
          onCheck={handleCheckTarget}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <ActiveListings listings={activeListings} />

        <div className="space-y-4">
          <Card className="rounded-lg">
            <CardHeader>
              <CardTitle>Add Target</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <BaseInput
                value={newTarget.value}
                onChange={(event) =>
                  setNewTarget((current) => ({
                    ...current,
                    value: event.target.value,
                  }))
                }
                placeholder="87.99.137.177 or mail.example.com"
              />
              <select
                className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                value={newTarget.type}
                onChange={(event) =>
                  setNewTarget((current) => ({
                    ...current,
                    type: event.target.value as 'ip' | 'domain',
                  }))
                }
              >
                <option value="ip">IP</option>
                <option value="domain">Domain</option>
              </select>
              <BaseInput
                value={newTarget.label}
                onChange={(event) =>
                  setNewTarget((current) => ({
                    ...current,
                    label: event.target.value,
                  }))
                }
                placeholder="Label"
              />
              <Button
                className="w-full"
                onClick={handleAddTarget}
                disabled={addTarget.isPending}
              >
                Add target
              </Button>
            </CardContent>
          </Card>

          <Card className="rounded-lg">
            <CardHeader>
              <CardTitle>Discover</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <textarea
                className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm"
                value={seedDomains}
                onChange={(event) => setSeedDomains(event.target.value)}
                placeholder="mortonstreet.com&#10;yoursendingdomain.com"
              />
              <Button
                className="w-full"
                variant="outline"
                onClick={handleDiscover}
                disabled={discoverTargets.isPending}
              >
                Discover DNS targets
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card className="rounded-lg">
        <CardHeader>
          <CardTitle>Recent State Changes</CardTitle>
        </CardHeader>
        <CardContent>
          {events.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No listing or delisting events recorded yet.
            </div>
          ) : (
            <div className="divide-y rounded-lg border">
              {events.map((event) => (
                <div
                  key={event.id}
                  className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={
                          event.event === 'listed' ? 'destructive' : 'success'
                        }
                      >
                        {event.event}
                      </Badge>
                      <span className="font-mono text-sm">{event.target}</span>
                    </div>
                    <div className="mt-1 text-sm text-muted-foreground">
                      {event.rbl}
                      {event.response ? ` / ${event.response}` : ''}
                    </div>
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {formatDate(event.detected_at)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

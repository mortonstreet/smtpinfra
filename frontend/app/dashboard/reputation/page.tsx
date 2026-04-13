'use client'

import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { BaseInput } from '@/components/ui/input'
import {
  useAddRblTarget,
  useDiscoverRblTargets,
  useRemoveRblTarget,
  useRblEvents,
  useRblStatus,
  useRblTargetStatus,
  useRblTargets,
  useRunRblCheck,
  useRunRblInfrastructureCheck,
} from '@/hooks/api/useReputation'
import { cn } from '@/lib/utils'
import { RblListing, RblTargetSummary } from '@shared/types/src'
import { toast } from 'sonner'

function formatDate(value?: string | null) {
  if (!value) return 'Never'
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value))
}

function MetricCard({
  title,
  value,
  subtitle,
  status,
}: {
  title: string
  value: string | number
  subtitle?: string
  status?: 'good' | 'warning' | 'bad'
}) {
  return (
    <Card className="rounded-lg">
      <CardContent className="p-4">
        <div className="text-sm text-muted-foreground">{title}</div>
        <div
          className={cn(
            'mt-1 text-2xl font-semibold',
            status === 'good' && 'text-green-600',
            status === 'warning' && 'text-yellow-600',
            status === 'bad' && 'text-red-600',
          )}
        >
          {value}
        </div>
        {subtitle && (
          <div className="mt-1 text-xs text-muted-foreground">{subtitle}</div>
        )}
      </CardContent>
    </Card>
  )
}

function statusVariant(listedCount: number, errorCount: number) {
  if (listedCount > 0) return 'destructive'
  if (errorCount > 0) return 'warning'
  return 'success'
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
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b text-left text-sm text-muted-foreground">
                  <th className="py-3 pr-4 font-medium">Target</th>
                  <th className="py-3 pr-4 font-medium">Type</th>
                  <th className="py-3 pr-4 font-medium">RBL</th>
                  <th className="py-3 pr-4 font-medium">Response</th>
                  <th className="py-3 pr-4 font-medium">Detected</th>
                  <th className="py-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {listings.map((listing) => (
                  <tr
                    key={`${listing.target}-${listing.rbl}`}
                    className="border-b last:border-0"
                  >
                    <td className="py-3 pr-4 font-mono text-sm">
                      {listing.target}
                    </td>
                    <td className="py-3 pr-4">
                      <Badge variant="outline">{listing.type}</Badge>
                    </td>
                    <td className="py-3 pr-4 text-sm">{listing.rbl}</td>
                    <td className="py-3 pr-4 font-mono text-sm">
                      {listing.response ?? '-'}
                    </td>
                    <td className="py-3 pr-4 text-sm text-muted-foreground">
                      {formatDate(listing.detected_at)}
                    </td>
                    <td className="py-3 text-right">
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
                        <span className="text-sm text-muted-foreground">
                          Manual
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function TargetHealthTable({
  targets,
  selectedTarget,
  onSelect,
  onCheck,
  onRemove,
  isChecking,
}: {
  targets: RblTargetSummary[]
  selectedTarget?: string
  onSelect: (target: string) => void
  onCheck: (target: string) => void
  onRemove: (target: string) => void
  isChecking: boolean
}) {
  return (
    <Card className="rounded-lg">
      <CardHeader>
        <CardTitle>Target Health</CardTitle>
      </CardHeader>
      <CardContent>
        {targets.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            Add a sending IP or seed domain discovery to start monitoring.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b text-left text-sm text-muted-foreground">
                  <th className="py-3 pr-4 font-medium">Target</th>
                  <th className="py-3 pr-4 font-medium">Label</th>
                  <th className="py-3 pr-4 font-medium">Status</th>
                  <th className="py-3 pr-4 font-medium">Last Checked</th>
                  <th className="py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {targets.map((target) => (
                  <tr
                    key={target.value}
                    className={cn(
                      'border-b last:border-0',
                      selectedTarget === target.value && 'bg-muted/40',
                    )}
                  >
                    <td className="py-3 pr-4">
                      <div className="font-mono text-sm">{target.value}</div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {target.type}
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-sm text-muted-foreground">
                      {target.label ?? '-'}
                    </td>
                    <td className="py-3 pr-4">
                      <Badge
                        variant={statusVariant(
                          target.listed_count,
                          target.error_count,
                        )}
                      >
                        {target.listed_count > 0
                          ? `${target.listed_count} listed`
                          : target.error_count > 0
                            ? `${target.error_count} errors`
                            : 'Clean'}
                      </Badge>
                    </td>
                    <td className="py-3 pr-4 text-sm text-muted-foreground">
                      {formatDate(target.last_checked)}
                    </td>
                    <td className="py-3 text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onSelect(target.value)}
                        >
                          View
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={isChecking}
                          onClick={() => onCheck(target.value)}
                        >
                          Check
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onRemove(target.value)}
                        >
                          Remove
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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

  const { data: status, isPending: isStatusLoading } = useRblStatus()
  const { data: events = [] } = useRblEvents({ limit: 25 })
  const { data: targets = [] } = useRblTargets()
  const { data: targetDetail } = useRblTargetStatus(selectedTarget)
  const runCheck = useRunRblCheck()
  const runInfrastructureCheck = useRunRblInfrastructureCheck()
  const discoverTargets = useDiscoverRblTargets()
  const addTarget = useAddRblTarget()
  const removeTarget = useRemoveRblTarget()

  const summary = status?.summary
  const targetRows = status?.targets ?? []
  const activeListings = status?.listings ?? []

  const metricStatuses = useMemo(() => {
    const ipsBad = (summary?.ips_listed ?? 0) > 0
    const domainsBad = (summary?.domains_listed ?? 0) > 0
    return {
      ips: ipsBad ? ('bad' as const) : ('good' as const),
      domains: domainsBad ? ('bad' as const) : ('good' as const),
      listings:
        (summary?.active_listings ?? 0) > 0
          ? ('bad' as const)
          : ('good' as const),
    }
  }, [summary])

  const handleRunFullCheck = () => {
    runInfrastructureCheck.mutate('all', {
      onSuccess: (result) => {
        toast.success(
          `Checked ${result.checked_targets} targets across ${result.checked_rbls} RBLs`,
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
        toast.success(`Checked ${result.checked_rbls} RBLs for ${target}`)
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
          `Discovered ${result.discovered} targets, added ${result.inserted}`,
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

  const handleRemoveTarget = (target: string) => {
    removeTarget.mutate(target, {
      onSuccess: () => {
        toast.success('Target removed')
        if (selectedTarget === target) setSelectedTarget(undefined)
      },
      onError: (error) => {
        toast.error(error instanceof Error ? error.message : 'Remove failed')
      },
    })
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 py-2 sm:py-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Reputation
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Monitor the RBL health of shared sending IPs and domains.
          </p>
        </div>
        <Button
          onClick={handleRunFullCheck}
          disabled={runInfrastructureCheck.isPending}
        >
          {runInfrastructureCheck.isPending ? 'Checking...' : 'Run full check'}
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <MetricCard
          title="IPs Clean"
          value={
            isStatusLoading
              ? '-'
              : `${summary?.ips_clean ?? 0}/${summary?.ips_total ?? 0}`
          }
          status={metricStatuses.ips}
        />
        <MetricCard
          title="Domains Clean"
          value={
            isStatusLoading
              ? '-'
              : `${summary?.domains_clean ?? 0}/${summary?.domains_total ?? 0}`
          }
          status={metricStatuses.domains}
        />
        <MetricCard
          title="Active Listings"
          value={isStatusLoading ? '-' : (summary?.active_listings ?? 0)}
          subtitle={`${summary?.rbls_total ?? 0} RBLs configured`}
          status={metricStatuses.listings}
        />
        <MetricCard
          title="Last Checked"
          value={formatDate(summary?.last_checked)}
          subtitle={
            summary?.abusix_enabled ? 'Abusix enabled' : 'Abusix skipped'
          }
          status={summary?.last_checked ? 'good' : 'warning'}
        />
      </div>

      <ActiveListings listings={activeListings} />

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <TargetHealthTable
          targets={targetRows}
          selectedTarget={selectedTarget}
          onSelect={setSelectedTarget}
          onCheck={handleCheckTarget}
          onRemove={handleRemoveTarget}
          isChecking={runCheck.isPending}
        />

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

      {targetDetail && (
        <Card className="rounded-lg">
          <CardHeader>
            <CardTitle>{targetDetail.target} RBL Breakdown</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b text-left text-sm text-muted-foreground">
                    <th className="py-3 pr-4 font-medium">RBL</th>
                    <th className="py-3 pr-4 font-medium">Status</th>
                    <th className="py-3 pr-4 font-medium">Response</th>
                    <th className="py-3 pr-4 font-medium">Error</th>
                    <th className="py-3 font-medium">Last Checked</th>
                  </tr>
                </thead>
                <tbody>
                  {targetDetail.rbls.map((rbl) => (
                    <tr key={rbl.rbl} className="border-b last:border-0">
                      <td className="py-3 pr-4 text-sm">{rbl.rbl}</td>
                      <td className="py-3 pr-4">
                        <Badge
                          variant={
                            rbl.listed
                              ? 'destructive'
                              : rbl.error
                                ? 'warning'
                                : rbl.status === 'unknown'
                                  ? 'outline'
                                  : 'success'
                          }
                        >
                          {rbl.status}
                        </Badge>
                      </td>
                      <td className="py-3 pr-4 font-mono text-sm">
                        {rbl.response ?? '-'}
                      </td>
                      <td className="py-3 pr-4 text-sm text-muted-foreground">
                        {rbl.error ?? '-'}
                      </td>
                      <td className="py-3 text-sm text-muted-foreground">
                        {formatDate(rbl.last_checked)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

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
            <div className="space-y-3">
              {events.map((event) => (
                <div
                  key={event.id}
                  className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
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
                      {event.response ? ` · ${event.response}` : ''}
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

      {targets.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {targets.length} monitor target records loaded. Browser polling reads
          cached status only.
        </p>
      )}
    </div>
  )
}

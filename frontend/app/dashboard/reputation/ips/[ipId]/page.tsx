'use client'

import type { ReactNode } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  ReputationScoreBadge,
  BlacklistStatusBadge,
} from '@/components/reputation'
import {
  useIpReputation,
  useIpReputationHistory,
  useTriggerBlacklistCheck,
} from '@/hooks/api/useReputation'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { BlacklistStatus, BLACKLIST_PROVIDERS } from '@shared/types/src'
import Link from 'next/link'

const formatDateTime = (value?: Date | string) => {
  if (!value) return 'Not captured'

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not captured'

  return date.toLocaleString()
}

const formatNumber = (value?: number | null) => {
  if (value === undefined || value === null || !Number.isFinite(value)) {
    return 'N/A'
  }

  return value.toLocaleString()
}

const formatPercent = (value?: number | null) => {
  if (value === undefined || value === null || !Number.isFinite(value)) {
    return 'N/A'
  }

  return `${value.toFixed(1)}%`
}

const formatDuration = (value?: number) => {
  if (value === undefined || !Number.isFinite(value)) return 'Not captured'

  return `${Math.round(value)} ms`
}

const getEstimatedCount = (total?: number, rate?: number) => {
  if (!total || rate === undefined || !Number.isFinite(rate)) return null

  return Math.round((total * rate) / 100)
}

const buildDnsblLookupHost = (ipAddress: string, dnsbl: string) => {
  return `${ipAddress.split('.').reverse().join('.')}.${dnsbl}`
}

const hasLookupError = (status?: BlacklistStatus) => {
  return status?.dnsAnswer === 'error' || Boolean(status?.errorCode)
}

const hasCapturedLookupEvidence = (status?: BlacklistStatus) => {
  return Boolean(
    status?.dnsAnswer ||
      status?.lookupHost ||
      status?.responseAddresses ||
      status?.errorCode ||
      status?.queryDurationMs !== undefined,
  )
}

const getResultBasis = (status?: BlacklistStatus) => {
  if (!status) {
    return 'No stored check yet. Run a blacklist check to capture DNSBL evidence.'
  }

  if (hasLookupError(status)) {
    return `The DNSBL lookup did not complete cleanly${
      status.errorCode ? ` (${status.errorCode})` : ''
    }. This is not treated as a clean signal.`
  }

  if (status.listed) {
    const records = status.responseAddresses?.length
      ? status.responseAddresses.join(', ')
      : 'an A record'

    return `The DNSBL returned ${records}, so the IP is listed${
      status.listType ? ` as ${status.listType}` : ''
    }.`
  }

  if (status.dnsAnswer === 'not_listed' || status.responseAddresses) {
    return 'The DNSBL returned NXDOMAIN/no listing records, which is the clean signal.'
  }

  return 'This older check only stored the final clean result. Run a new check to capture the DNS query evidence.'
}

function EvidenceMetric({
  label,
  value,
  subtext,
}: {
  label: string
  value: ReactNode
  subtext?: ReactNode
}) {
  return (
    <div className="px-4 py-3">
      <div className="text-xs font-medium uppercase tracking-normal text-muted-foreground">
        {label}
      </div>
      <div className="mt-1 text-lg font-semibold">{value}</div>
      {subtext && (
        <div className="mt-0.5 text-xs text-muted-foreground">{subtext}</div>
      )}
    </div>
  )
}

function EvidenceField({
  label,
  value,
  mono,
}: {
  label: string
  value: ReactNode
  mono?: boolean
}) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-normal text-muted-foreground">
        {label}
      </dt>
      <dd
        className={cn(
          'mt-1 break-words text-sm text-foreground',
          mono && 'font-mono text-xs',
        )}
      >
        {value || 'Not captured'}
      </dd>
    </div>
  )
}

function BlacklistEvidenceBadge({ status }: { status?: BlacklistStatus }) {
  if (!status) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <span className="h-2 w-2 rounded-full bg-muted-foreground/50" />
        <span>Not checked</span>
      </span>
    )
  }

  if (hasLookupError(status)) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-amber-700">
        <span className="h-2 w-2 rounded-full bg-amber-500" />
        <span>Lookup error</span>
      </span>
    )
  }

  if (!hasCapturedLookupEvidence(status) && !status.listed) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <span className="h-2 w-2 rounded-full bg-green-500" />
        <span>Clean summary</span>
      </span>
    )
  }

  return (
    <BlacklistStatusBadge
      listed={status.listed}
      provider={status.listType}
      errorReason={status.errorMessage ?? status.errorCode}
    />
  )
}

export default function IpDetailPage() {
  const params = useParams()
  const router = useRouter()
  const ipId = params.ipId as string

  const { data: ip, isLoading } = useIpReputation(ipId)
  const { data: history } = useIpReputationHistory(ipId, 30)
  const { mutate: checkBlacklist, isPending: isChecking } =
    useTriggerBlacklistCheck()

  const handleCheckBlacklist = () => {
    checkBlacklist(ipId, {
      onSuccess: () => {
        toast.success('Blacklist check completed')
      },
      onError: () => {
        toast.error('Failed to check blacklist')
      },
    })
  }

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-7xl py-2 sm:py-4 space-y-6">
        <div className="animate-pulse">
          <div className="h-8 bg-muted rounded w-48 mb-2" />
          <div className="h-4 bg-muted rounded w-64" />
        </div>
        <div className="grid grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-24 bg-muted rounded-lg" />
          ))}
        </div>
      </div>
    )
  }

  if (!ip) {
    return (
      <div className="text-center py-12">
        <h2 className="text-xl font-semibold mb-2">IP Not Found</h2>
        <p className="text-muted-foreground mb-4">
          The requested IP address could not be found.
        </p>
        <Link href="/dashboard/reputation">
          <Button>Back to Reputation</Button>
        </Link>
      </div>
    )
  }

  const blacklistStatus = (ip.blacklistStatus || []) as BlacklistStatus[]
  const metrics = ip.metrics
  const statusByProvider = new Map(
    blacklistStatus.map((status) => [status.provider, status]),
  )
  const checkedStatuses = BLACKLIST_PROVIDERS.map((provider) =>
    statusByProvider.get(provider.code),
  ).filter((status): status is BlacklistStatus => Boolean(status))
  const listedCount = checkedStatuses.filter((status) => status.listed).length
  const lookupErrorCount = checkedStatuses.filter(hasLookupError).length
  const capturedLookupDurations = checkedStatuses
    .map((status) => status.queryDurationMs)
    .filter((duration): duration is number => typeof duration === 'number')
  const averageLookupDuration =
    capturedLookupDurations.length > 0
      ? capturedLookupDurations.reduce((sum, duration) => sum + duration, 0) /
        capturedLookupDurations.length
      : undefined
  const deliveredCount = getEstimatedCount(
    metrics?.totalSent,
    metrics?.deliveryRate,
  )
  const bouncedCount = getEstimatedCount(
    metrics?.totalSent,
    metrics?.bounceRate,
  )
  const complaintCount = getEstimatedCount(
    metrics?.totalSent,
    metrics?.complaintRate,
  )

  return (
    <div className="mx-auto w-full max-w-7xl py-2 sm:py-4 space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.back()}
              className="mr-2"
            >
              <svg
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M15 19l-7-7 7-7"
                />
              </svg>
            </Button>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground font-mono">{ip.address}</h1>
          </div>
          <p className="text-muted-foreground">{ip.serverName}</p>
        </div>
        <Button onClick={handleCheckBlacklist} disabled={isChecking}>
          {isChecking ? 'Checking...' : 'Check All Blacklists'}
        </Button>
      </div>

      {/* Metrics Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Rep. Score</div>
          <div className="mt-2">
            <ReputationScoreBadge score={ip.score} size="lg" />
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Sent Today</div>
          <div className="text-2xl font-semibold mt-1">
            {metrics?.totalSent?.toLocaleString() || 0}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Delivered</div>
          <div
            className={cn(
              'text-2xl font-semibold mt-1',
              !metrics?.totalSent
                ? 'text-muted-foreground'
                : (metrics?.deliveryRate || 0) >= 90
                  ? 'text-green-600'
                  : (metrics?.deliveryRate || 0) >= 80
                    ? 'text-yellow-600'
                    : 'text-red-600',
            )}
          >
            {metrics?.totalSent
              ? `${metrics.deliveryRate?.toFixed(1)}%`
              : 'N/A'}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            {deliveredCount === null
              ? 'No delivery count yet'
              : `${formatNumber(deliveredCount)} delivered`}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Bounced</div>
          <div
            className={cn(
              'text-2xl font-semibold mt-1',
              !metrics?.totalSent
                ? 'text-muted-foreground'
                : (metrics?.bounceRate || 0) <= 2
                  ? 'text-green-600'
                  : (metrics?.bounceRate || 0) <= 5
                    ? 'text-yellow-600'
                    : 'text-red-600',
            )}
          >
            {metrics?.totalSent ? `${metrics.bounceRate?.toFixed(1)}%` : 'N/A'}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            {bouncedCount === null
              ? 'No bounce count yet'
              : `${formatNumber(bouncedCount)} bounced`}
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader className="border-b">
          <CardTitle>Sending Metrics</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-0 p-0 md:grid-cols-5">
          <EvidenceMetric
            label="Total sent"
            value={formatNumber(metrics?.totalSent)}
          />
          <EvidenceMetric
            label="Delivery rate"
            value={formatPercent(metrics?.deliveryRate)}
            subtext={
              deliveredCount === null
                ? 'No delivered count'
                : `${formatNumber(deliveredCount)} delivered`
            }
          />
          <EvidenceMetric
            label="Bounce rate"
            value={formatPercent(metrics?.bounceRate)}
            subtext={
              bouncedCount === null
                ? 'No bounced count'
                : `${formatNumber(bouncedCount)} bounced`
            }
          />
          <EvidenceMetric
            label="Complaint rate"
            value={formatPercent(metrics?.complaintRate)}
            subtext={
              complaintCount === null
                ? 'No complaint count'
                : `${formatNumber(complaintCount)} complaints`
            }
          />
          <EvidenceMetric
            label="Avg response time"
            value={
              metrics?.avgResponseTime
                ? formatDuration(metrics.avgResponseTime)
                : 'N/A'
            }
          />
        </CardContent>
      </Card>

      {/* Blacklist Status */}
      <Card>
        <CardHeader className="border-b">
          <div className="flex items-center justify-between">
            <CardTitle>Blacklist Status</CardTitle>
            <span className="text-sm text-muted-foreground">
              Last check:{' '}
              {ip.checkedAt ? new Date(ip.checkedAt).toLocaleString() : 'Never'}
            </span>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="grid grid-cols-2 border-b md:grid-cols-4">
            <EvidenceMetric
              label="Providers checked"
              value={`${checkedStatuses.length}/${BLACKLIST_PROVIDERS.length}`}
            />
            <EvidenceMetric label="Listed" value={listedCount} />
            <EvidenceMetric label="Lookup errors" value={lookupErrorCount} />
            <EvidenceMetric
              label="Avg DNS lookup"
              value={formatDuration(averageLookupDuration)}
            />
          </div>
          <div className="divide-y">
            {BLACKLIST_PROVIDERS.map((provider) => {
              const status = statusByProvider.get(provider.code)
              const isListed = status?.listed ?? false
              const lookupHost =
                status?.lookupHost ||
                buildDnsblLookupHost(ip.address, provider.dnsbl)
              const responseAddresses = status?.responseAddresses?.length
                ? status.responseAddresses.join(', ')
                : status?.dnsAnswer === 'not_listed'
                  ? 'NXDOMAIN / no listing records'
                  : undefined
              const rawStoredResult = status
                ? {
                    ...status,
                    providerName: provider.name,
                    importance: provider.importance,
                  }
                : {
                    provider: provider.code,
                    providerName: provider.name,
                    importance: provider.importance,
                    dnsbl: provider.dnsbl,
                    expectedLookupHost: lookupHost,
                    checked: false,
                  }

              return (
                <details key={provider.code} className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 py-3 hover:bg-muted/25 [&::-webkit-details-marker]:hidden">
                    <div className="flex items-center gap-3">
                      <span className="font-medium">{provider.name}</span>
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-xs',
                          provider.importance === 'critical'
                            ? 'bg-destructive/10 text-destructive'
                            : provider.importance === 'high'
                              ? 'bg-orange-500/10 text-orange-700'
                              : 'bg-muted text-muted-foreground',
                        )}
                      >
                        {provider.importance}
                      </span>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="hidden text-xs text-muted-foreground sm:inline">
                        {formatDuration(status?.queryDurationMs)}
                      </span>
                      <BlacklistEvidenceBadge status={status} />
                      {isListed && status?.delistUrl && (
                        <a
                          href={status.delistUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm text-primary hover:underline"
                          onClick={(event) => event.stopPropagation()}
                        >
                          Request Delist
                        </a>
                      )}
                      <svg
                        className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M19 9l-7 7-7-7"
                        />
                      </svg>
                    </div>
                  </summary>
                  <div className="border-t bg-muted/20 px-4 py-4">
                    <p className="mb-4 text-sm text-muted-foreground">
                      {getResultBasis(status)}
                    </p>
                    <dl className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      <EvidenceField
                        label="DNSBL endpoint"
                        value={provider.dnsbl}
                        mono
                      />
                      <EvidenceField
                        label="Lookup host"
                        value={lookupHost}
                        mono
                      />
                      <EvidenceField
                        label="Checked"
                        value={formatDateTime(status?.checkedAt)}
                      />
                      <EvidenceField
                        label="DNS answer"
                        value={
                          status?.dnsAnswer?.replace('_', ' ') || 'Not captured'
                        }
                      />
                      <EvidenceField
                        label="Returned records"
                        value={responseAddresses}
                        mono
                      />
                      <EvidenceField
                        label="List type"
                        value={status?.listType || 'Not listed'}
                      />
                      <EvidenceField
                        label="Lookup time"
                        value={formatDuration(status?.queryDurationMs)}
                      />
                      <EvidenceField
                        label="Error code"
                        value={status?.errorCode || 'None'}
                      />
                      <EvidenceField
                        label="Error message"
                        value={status?.errorMessage || 'None'}
                      />
                    </dl>
                    <div className="mt-4">
                      <div className="mb-2 text-xs font-medium uppercase tracking-normal text-muted-foreground">
                        Raw stored result
                      </div>
                      <pre className="max-h-56 overflow-auto rounded-md border bg-background p-3 text-xs leading-relaxed">
                        {JSON.stringify(rawStoredResult, null, 2)}
                      </pre>
                    </div>
                  </div>
                </details>
              )
            })}
          </div>
        </CardContent>
      </Card>

      {/* Reputation History */}
      <Card>
        <CardHeader>
          <CardTitle>Reputation History (30 days)</CardTitle>
        </CardHeader>
        <CardContent>
          {history && history.length > 0 ? (
            <div className="h-48 flex items-end gap-1">
              {history.map((point, i) => (
                <div
                  key={i}
                  className="flex-1 bg-neutral-700 rounded-t hover:bg-neutral-900 transition-colors"
                  style={{ height: `${point.score}%` }}
                  title={`${new Date(point.date).toLocaleDateString()}: ${point.score}/100`}
                />
              ))}
            </div>
          ) : (
            <div className="h-48 flex items-center justify-center text-muted-foreground">
              No history data available yet. Run a blacklist check to start
              tracking.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

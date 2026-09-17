'use client'

import { useMemo, useState } from 'react'
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { ProviderBounceRateChart } from '@/components/dashboard/charts/ProviderBounceRateChart'
import { ProviderDrilldown } from '@/components/dashboard/ProviderDrilldown'
import {
  useDeliverabilityTimeseries,
  type DeliverabilityPoint,
} from '@/hooks/api/useDeliverabilityTimeseries'

/**
 * Per-provider rejection rates and spike detection, for the top of the
 * dashboard.
 *
 * An aggregate bounce number hides which provider is objecting, and the remedy
 * is completely different per provider: a Google reputation verdict needs IP
 * and complaint work, a Microsoft one usually needs SNDS and a delisting, a
 * spike in Other is normally a list or MX problem. Splitting them is the point.
 *
 * Everything here is computed from delivery notices the sending platform never
 * reads, so these numbers will not match its dashboard — that gap is the
 * reason this panel exists.
 */

type ProviderKey = 'google' | 'microsoft' | 'other'

const PROVIDERS: {
  key: ProviderKey
  rateKey: keyof Pick<
    DeliverabilityPoint,
    'googleRatePct' | 'microsoftRatePct' | 'otherRatePct'
  >
  label: string
  varName: string
}[] = [
  { key: 'google', rateKey: 'googleRatePct', label: 'Google', varName: '--series-1' },
  { key: 'microsoft', rateKey: 'microsoftRatePct', label: 'Microsoft', varName: '--series-2' },
  { key: 'other', rateKey: 'otherRatePct', label: 'Other', varName: '--series-3' },
]

/** Below this, day-to-day movement is noise rather than a spike. */
const SPIKE_FLOOR_PCT = 2

/** A day this far above its own trailing week is a spike. */
const SPIKE_MULTIPLE = 1.5

interface ProviderStat {
  key: ProviderKey
  label: string
  varName: string
  latestPct: number
  baselinePct: number
  deltaPct: number
  count: number
  spiking: boolean
  severe: boolean
}

const mean = (values: number[]) =>
  values.length === 0
    ? 0
    : Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10

function StatTile({
  stat,
  onOpen,
}: {
  stat: ProviderStat
  onOpen: () => void
}) {
  const Trend =
    stat.deltaPct > 0.2
      ? ArrowUpRight
      : stat.deltaPct < -0.2
        ? ArrowDownRight
        : Minus

  // Rising rejection is bad, so an increase is never "good" green here.
  const trendTone =
    stat.deltaPct > 0.2
      ? 'text-destructive'
      : stat.deltaPct < -0.2
        ? 'text-emerald-600 dark:text-emerald-400'
        : 'text-muted-foreground'

  return (
    <Card className="min-w-0">
      <CardContent
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onOpen()
          }
        }}
        aria-label={`${stat.label}: ${stat.latestPct}% rejected. Open breakdown.`}
        className="cursor-pointer p-4 transition hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <div className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="h-0.5 w-4 shrink-0 rounded-full"
            style={{ background: `var(${stat.varName})` }}
          />
          <span className="truncate text-xs font-medium text-muted-foreground">
            {stat.label}
          </span>
          {stat.spiking && (
            // Status never rides on colour alone.
            <span
              className={`ml-auto inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                stat.severe
                  ? 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200'
                  : 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'
              }`}
            >
              <AlertTriangle className="h-3 w-3" aria-hidden />
              Spike
            </span>
          )}
        </div>

        {/* Hero figure: proportional digits, not tabular. */}
        <p className="mt-2 text-2xl font-semibold leading-none text-foreground">
          {stat.latestPct}
          <span className="text-base font-normal text-muted-foreground">%</span>
        </p>

        <p className="mt-1.5 flex items-center gap-1 text-xs text-muted-foreground">
          <Trend className={`h-3 w-3 shrink-0 ${trendTone}`} aria-hidden />
          <span className={trendTone}>
            {stat.deltaPct > 0 ? '+' : ''}
            {stat.deltaPct} pts
          </span>
          <span className="truncate">vs prior 7d ({stat.baselinePct}%)</span>
        </p>

        <p className="mt-0.5 text-[11px] text-muted-foreground">
          {stat.count.toLocaleString()} rejected &middot;{' '}
          <span className="underline underline-offset-2">see why</span>
        </p>
      </CardContent>
    </Card>
  )
}

export function ProviderSpikePanel({
  organizationId,
}: {
  organizationId: string
}) {
  const { data } = useDeliverabilityTimeseries(organizationId, 45)
  const [openProvider, setOpenProvider] = useState<string | null>(null)

  const stats = useMemo<ProviderStat[]>(() => {
    // Days still collecting DSNs undercount and would read as a sudden
    // improvement, so the comparison only ever uses settled days.
    const settled = (data?.data.points ?? []).filter(
      (p) => p.settled && p.sends > 0,
    )
    if (settled.length === 0) return []

    const latest = settled[settled.length - 1]
    const baselineWindow = settled.slice(-8, -1)

    return PROVIDERS.map(({ key, rateKey, label, varName }) => {
      const latestPct = latest[rateKey]
      const baselinePct = mean(baselineWindow.map((p) => p[rateKey]))
      const spiking =
        latestPct >= SPIKE_FLOOR_PCT &&
        baselinePct > 0 &&
        latestPct >= baselinePct * SPIKE_MULTIPLE

      return {
        key,
        label,
        varName,
        latestPct,
        baselinePct,
        deltaPct: Math.round((latestPct - baselinePct) * 10) / 10,
        count: latest[key],
        spiking,
        severe: spiking && latestPct >= baselinePct * 2,
      }
    })
  }, [data])

  return (
    <section className="viz-root space-y-4" aria-label="Deliverability by provider">
      <style>{`
        .viz-root {
          --series-1: #2a78d6;
          --series-2: #eb6834;
          --series-3: #1baf7a;
        }
        @media (prefers-color-scheme: dark) {
          :root:where(:not([data-theme="light"])) .viz-root {
            --series-1: #3987e5;
            --series-2: #d95926;
            --series-3: #199e70;
          }
        }
        :root[data-theme="dark"] .viz-root {
          --series-1: #3987e5;
          --series-2: #d95926;
          --series-3: #199e70;
        }
      `}</style>

      {stats.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-3">
          {stats.map((stat) => (
            <StatTile
              key={stat.key}
              stat={stat}
              onOpen={() => setOpenProvider(stat.label)}
            />
          ))}
        </div>
      )}

      <ProviderBounceRateChart organizationId={organizationId} />

      {openProvider && (
        <ProviderDrilldown
          organizationId={organizationId}
          receiver={openProvider}
          onClose={() => setOpenProvider(null)}
        />
      )}
    </section>
  )
}

'use client'

import { useMemo, useState } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  useDeliverabilityTimeseries,
  type DeliverabilityPoint,
} from '@/hooks/api/useDeliverabilityTimeseries'

/**
 * Daily rejection rate per receiving provider.
 *
 * This is the dataset the sending platform cannot produce: it only observes its
 * SMTP handoff to our own relay, so every point here comes from a delivery
 * notice that arrived hours later and that it never reads. Splitting by
 * provider is the whole point — a Google-specific reputation problem looks
 * identical to healthy sending in an aggregate number.
 *
 * Palette is slots 1–3 of the validated categorical set; both modes pass all
 * six checks under --pairs all. Aqua warns on light-mode contrast, which is
 * why every series is directly labelled as well as legended.
 */

const SERIES = [
  { key: 'googleRatePct', label: 'Google', countKey: 'google', varName: '--series-1' },
  { key: 'microsoftRatePct', label: 'Microsoft', countKey: 'microsoft', varName: '--series-2' },
  { key: 'otherRatePct', label: 'Other', countKey: 'other', varName: '--series-3' },
] as const

const RANGES = [
  { days: 14, label: '14d' },
  { days: 45, label: '45d' },
  { days: 90, label: '90d' },
] as const

const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })

function ChartTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: { payload: DeliverabilityPoint }[]
}) {
  if (!active || !payload?.length) return null
  const point = payload[0].payload

  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 shadow-md">
      <p className="text-xs font-medium text-foreground">
        {shortDate(point.date)}
        {!point.settled && (
          <span className="ml-1.5 font-normal text-muted-foreground">
            still settling
          </span>
        )}
      </p>
      <p className="mb-1.5 text-[11px] text-muted-foreground tabular-nums">
        {point.sends.toLocaleString()} sent
      </p>
      <table className="text-[11px]">
        <tbody>
          {SERIES.map((series) => (
            <tr key={series.key}>
              <td className="pr-2">
                <span
                  aria-hidden
                  className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle"
                  style={{ background: `var(${series.varName})` }}
                />
                <span className="text-muted-foreground">{series.label}</span>
              </td>
              <td className="pr-2 text-right font-medium text-foreground tabular-nums">
                {point[series.key]}%
              </td>
              <td className="text-right text-muted-foreground tabular-nums">
                {point[series.countKey].toLocaleString()}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function ProviderBounceRateChart({
  organizationId,
}: {
  organizationId: string
}) {
  const [days, setDays] = useState<number>(45)
  const { data, isLoading, isFetching } = useDeliverabilityTimeseries(
    organizationId,
    days,
  )

  const points = useMemo(
    () => data?.data.points.filter((p) => p.sends > 0) ?? [],
    [data],
  )

  // Days whose rejections are still arriving would read as a sudden
  // improvement, so they are shaded out rather than silently plotted.
  const unsettledFrom = points.find((p) => !p.settled)?.date

  const latestSettled = [...points].reverse().find((p) => p.settled)

  return (
    <Card className="viz-root min-w-0">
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

      <CardHeader className="gap-2 pb-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="text-lg">Rejection rate by provider</CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Share of each day&rsquo;s sent mail that the provider rejected,
              counted from delivery notices your sequencer never sees.
            </p>
          </div>

          <div className="flex shrink-0 gap-1" role="group" aria-label="Time range">
            {RANGES.map((range) => (
              <button
                key={range.days}
                onClick={() => setDays(range.days)}
                aria-pressed={days === range.days}
                className={`rounded-md px-2 py-1 text-xs font-medium transition ${
                  days === range.days
                    ? 'bg-secondary text-secondary-foreground'
                    : 'text-muted-foreground hover:bg-secondary/50'
                }`}
              >
                {range.label}
              </button>
            ))}
          </div>
        </div>

        {/* Legend: identity is never colour-alone. */}
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {SERIES.map((series) => (
            <li key={series.key} className="flex items-center gap-1.5">
              <span
                aria-hidden
                className="h-0.5 w-4 rounded-full"
                style={{ background: `var(${series.varName})` }}
              />
              <span className="text-xs text-muted-foreground">
                {series.label}
                {latestSettled && (
                  <span className="ml-1 font-medium text-foreground">
                    {latestSettled[series.key]}%
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </CardHeader>

      <CardContent className="pt-2">
        {isLoading && points.length === 0 ? (
          <div className="h-[260px] animate-pulse rounded-md bg-muted/40" />
        ) : points.length === 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">
            No sending activity in this window.
          </p>
        ) : (
          <div
            className={`transition-opacity ${isFetching ? 'opacity-60' : 'opacity-100'}`}
          >
          <ResponsiveContainer width="100%" height={260}>
            <LineChart
              data={points}
              margin={{ top: 4, right: 8, bottom: 0, left: -16 }}
            >
              <CartesianGrid
                vertical={false}
                className="stroke-border"
                opacity={0.4}
              />
              <XAxis
                dataKey="date"
                tickFormatter={shortDate}
                tickLine={false}
                axisLine={false}
                minTickGap={28}
                className="fill-muted-foreground text-[11px]"
              />
              <YAxis
                unit="%"
                width={48}
                tickLine={false}
                axisLine={false}
                className="fill-muted-foreground text-[11px]"
              />

              {unsettledFrom && (
                <ReferenceArea
                  x1={unsettledFrom}
                  x2={points[points.length - 1].date}
                  className="fill-muted"
                  fillOpacity={0.35}
                  label={{
                    value: 'still settling',
                    position: 'insideTop',
                    className: 'fill-muted-foreground text-[10px]',
                  }}
                />
              )}

              <Tooltip
                content={<ChartTooltip />}
                cursor={{ strokeDasharray: '3 3', className: 'stroke-border' }}
              />

              {SERIES.map((series) => (
                <Line
                  key={series.key}
                  type="monotone"
                  dataKey={series.key}
                  name={series.label}
                  stroke={`var(${series.varName})`}
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

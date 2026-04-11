'use client';

import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import type { WarmupStats } from '@/hooks/api/useMailboxes';

interface WarmupStatsChartProps {
  stats: WarmupStats[];
  height?: number;
}

export function WarmupStatsChart({ stats, height = 200 }: WarmupStatsChartProps) {
  const chartData = stats.map((stat) => ({
    date: new Date(stat.date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
    sent: stat.sentCount,
    warmup: stat.warmupSent,
    campaign: stat.campaignSent,
    failed: stat.failedCount,
    openRate: stat.openRate ?? 0,
    replyRate: stat.replyRate ?? 0,
  }));

  if (stats.length === 0) {
    return (
      <div className="flex h-[200px] items-center justify-center rounded-lg border bg-muted/50">
        <p className="text-sm text-muted-foreground">No warmup data available</p>
      </div>
    );
  }

  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="mb-4 flex items-center justify-between">
        <h4 className="text-sm font-medium text-foreground">7-Day Warmup Activity</h4>
        <div className="flex items-center gap-4 text-xs">
          <div className="flex items-center gap-1">
            <div className="h-2 w-2 rounded-full bg-blue-500" />
            <span className="text-muted-foreground">Warmup</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="h-2 w-2 rounded-full bg-green-500" />
            <span className="text-muted-foreground">Campaign</span>
          </div>
        </div>
      </div>
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={chartData}>
          <defs>
            <linearGradient id="warmupGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
              <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="campaignGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#22c55e" stopOpacity={0.3} />
              <stop offset="95%" stopColor="#22c55e" stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis
            dataKey="date"
            tick={{ fontSize: 10, fill: '#9ca3af' }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            tick={{ fontSize: 10, fill: '#9ca3af' }}
            tickLine={false}
            axisLine={false}
            width={30}
          />
          <Tooltip
            content={({ active, payload, label }) => {
              if (active && payload && payload.length) {
                return (
                  <div className="rounded-lg border bg-card p-3 shadow-lg">
                    <p className="text-xs font-medium text-foreground mb-2">{label}</p>
                    <div className="space-y-1">
                      <p className="text-xs text-blue-600">
                        Warmup: {payload[0]?.value} emails
                      </p>
                      <p className="text-xs text-green-600">
                        Campaign: {payload[1]?.value} emails
                      </p>
                    </div>
                  </div>
                );
              }
              return null;
            }}
          />
          <Area
            type="monotone"
            dataKey="warmup"
            stroke="#3b82f6"
            strokeWidth={2}
            fill="url(#warmupGradient)"
          />
          <Area
            type="monotone"
            dataKey="campaign"
            stroke="#22c55e"
            strokeWidth={2}
            fill="url(#campaignGradient)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

interface WarmupStatsSummaryProps {
  stats: WarmupStats[];
}

export function WarmupStatsSummary({ stats }: WarmupStatsSummaryProps) {
  const totals = stats.reduce(
    (acc, stat) => ({
      sent: acc.sent + stat.sentCount,
      warmup: acc.warmup + stat.warmupSent,
      campaign: acc.campaign + stat.campaignSent,
      failed: acc.failed + stat.failedCount,
    }),
    { sent: 0, warmup: 0, campaign: 0, failed: 0 }
  );

  const avgOpenRate =
    stats.length > 0
      ? stats.reduce((acc, s) => acc + (s.openRate ?? 0), 0) / stats.length
      : 0;

  const avgReplyRate =
    stats.length > 0
      ? stats.reduce((acc, s) => acc + (s.replyRate ?? 0), 0) / stats.length
      : 0;

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <div className="rounded-lg border bg-card p-3">
        <p className="text-xs text-muted-foreground">Total Sent</p>
        <p className="text-xl font-semibold text-foreground">{totals.sent}</p>
      </div>
      <div className="rounded-lg border bg-card p-3">
        <p className="text-xs text-muted-foreground">Warmup Sent</p>
        <p className="text-xl font-semibold text-blue-600">{totals.warmup}</p>
      </div>
      <div className="rounded-lg border bg-card p-3">
        <p className="text-xs text-muted-foreground">Avg Open Rate</p>
        <p className="text-xl font-semibold text-green-600">{avgOpenRate.toFixed(1)}%</p>
      </div>
      <div className="rounded-lg border bg-card p-3">
        <p className="text-xs text-muted-foreground">Avg Reply Rate</p>
        <p className="text-xl font-semibold text-purple-600">{avgReplyRate.toFixed(1)}%</p>
      </div>
    </div>
  );
}

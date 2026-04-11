'use client';

import { useState, useMemo } from 'react';
import { useReachMetrics, useCampaignTimelineStats } from '@/hooks/api/useCampaigns';
import { CampaignReachChart } from './CampaignReachChart';

interface CampaignAnalyticsTabProps {
  campaignId: string;
}

const TIMEZONE_OPTIONS = [
  { value: 'UTC', label: 'UTC' },
  { value: 'America/New_York', label: 'Eastern Time' },
  { value: 'America/Chicago', label: 'Central Time' },
  { value: 'America/Denver', label: 'Mountain Time' },
  { value: 'America/Los_Angeles', label: 'Pacific Time' },
  { value: 'Europe/London', label: 'London' },
  { value: 'Europe/Paris', label: 'Paris' },
  { value: 'Asia/Tokyo', label: 'Tokyo' },
];

const DATE_RANGE_OPTIONS = [
  { value: '7d', label: 'Last 7 days' },
  { value: '14d', label: 'Last 14 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: 'all', label: 'All time' },
];

function getDateRange(range: string): { startDate: string; endDate: string } {
  const endDate = new Date();
  let startDate: Date;

  switch (range) {
    case '7d':
      startDate = new Date(endDate.getTime() - 7 * 24 * 60 * 60 * 1000);
      break;
    case '14d':
      startDate = new Date(endDate.getTime() - 14 * 24 * 60 * 60 * 1000);
      break;
    case '30d':
      startDate = new Date(endDate.getTime() - 30 * 24 * 60 * 60 * 1000);
      break;
    case '90d':
      startDate = new Date(endDate.getTime() - 90 * 24 * 60 * 60 * 1000);
      break;
    default:
      startDate = new Date(endDate.getTime() - 365 * 24 * 60 * 60 * 1000);
  }

  return {
    startDate: startDate.toISOString(),
    endDate: endDate.toISOString(),
  };
}

export function CampaignAnalyticsTab({ campaignId }: CampaignAnalyticsTabProps) {
  const [dateRange, setDateRange] = useState('30d');
  const [timezone, setTimezone] = useState('UTC');

  const { startDate, endDate } = useMemo(() => getDateRange(dateRange), [dateRange]);

  const { data: reachMetrics, isLoading: reachLoading } = useReachMetrics(campaignId, {
    startDate,
    endDate,
  });

  const { data: timelineStats, isLoading: timelineLoading } = useCampaignTimelineStats(campaignId, {
    startDate,
    endDate,
    interval: dateRange === '7d' ? 'day' : dateRange === '90d' ? 'week' : 'day',
  });

  const isLoading = reachLoading || timelineLoading;

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-12 w-full animate-pulse rounded-lg bg-muted" />
        <div className="h-64 w-full animate-pulse rounded-lg bg-muted" />
        <div className="grid gap-4 md:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-4">
        <div>
          <label className="mb-1 block text-sm font-medium text-foreground">Date Range</label>
          <select
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value)}
            className="rounded-md border border-border bg-card px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
          >
            {DATE_RANGE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium text-foreground">Timezone</label>
          <select
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="rounded-md border border-border bg-card px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
          >
            {TIMEZONE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Reach Summary Cards */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-lg border bg-card p-6">
          <p className="text-sm font-medium text-muted-foreground">Total Reach</p>
          <p className="mt-2 text-3xl font-bold text-foreground">
            {reachMetrics?.totalReach.toLocaleString() ?? 0}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">unique leads contacted</p>
        </div>
        <div className="rounded-lg border bg-card p-6">
          <p className="text-sm font-medium text-muted-foreground">Reply Reach</p>
          <p className="mt-2 text-3xl font-bold text-green-600">
            {reachMetrics?.replyReach.toLocaleString() ?? 0}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">unique leads replied</p>
        </div>
        <div className="rounded-lg border bg-card p-6">
          <p className="text-sm font-medium text-muted-foreground">Reply Rate</p>
          <p className="mt-2 text-3xl font-bold text-neutral-900">
            {reachMetrics && reachMetrics.totalReach > 0
              ? `${((reachMetrics.replyReach / reachMetrics.totalReach) * 100).toFixed(1)}%`
              : '0%'}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">of contacted leads</p>
        </div>
      </div>

      {/* Reach Chart */}
      <div className="rounded-lg border bg-card p-6">
        <h3 className="mb-4 text-sm font-medium text-foreground">Reach Over Time</h3>
        {reachMetrics?.dailyReach && reachMetrics.dailyReach.length > 0 ? (
          <CampaignReachChart data={reachMetrics.dailyReach} />
        ) : (
          <div className="flex h-64 items-center justify-center text-muted-foreground">
            No data available for the selected period
          </div>
        )}
      </div>

      {/* Timeline Stats */}
      {timelineStats && timelineStats.length > 0 && (
        <div className="rounded-lg border bg-card p-6">
          <h3 className="mb-4 text-sm font-medium text-foreground">Activity Timeline</h3>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-border">
              <thead>
                <tr>
                  <th className="px-4 py-2 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Date
                  </th>
                  <th className="px-4 py-2 text-right text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Sent
                  </th>
                  <th className="px-4 py-2 text-right text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Delivered
                  </th>
                  <th className="px-4 py-2 text-right text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Opened
                  </th>
                  <th className="px-4 py-2 text-right text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Clicked
                  </th>
                  <th className="px-4 py-2 text-right text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Replied
                  </th>
                  <th className="px-4 py-2 text-right text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Bounced
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {timelineStats.map((row, index) => (
                  <tr key={index} className="hover:bg-muted/50">
                    <td className="whitespace-nowrap px-4 py-2 text-sm text-foreground">
                      {new Date(row.timestamp).toLocaleDateString()}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-right text-sm text-muted-foreground">
                      {row.sent.toLocaleString()}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-right text-sm text-muted-foreground">
                      {row.delivered.toLocaleString()}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-right text-sm text-green-600">
                      {row.opened.toLocaleString()}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-right text-sm text-blue-600">
                      {row.clicked.toLocaleString()}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-right text-sm text-green-700">
                      {row.replied.toLocaleString()}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-right text-sm text-red-600">
                      {row.bounced.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

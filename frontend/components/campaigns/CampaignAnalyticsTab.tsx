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
        <div className="h-12 w-full animate-pulse rounded-lg bg-gray-100" />
        <div className="h-64 w-full animate-pulse rounded-lg bg-gray-100" />
        <div className="grid gap-4 md:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-lg bg-gray-100" />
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
          <label className="mb-1 block text-sm font-medium text-gray-700">Date Range</label>
          <select
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value)}
            className="rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
          >
            {DATE_RANGE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700">Timezone</label>
          <select
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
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
        <div className="rounded-lg border bg-white p-6">
          <p className="text-sm font-medium text-gray-600">Total Reach</p>
          <p className="mt-2 text-3xl font-bold text-gray-900">
            {reachMetrics?.totalReach.toLocaleString() ?? 0}
          </p>
          <p className="mt-1 text-sm text-gray-500">unique leads contacted</p>
        </div>
        <div className="rounded-lg border bg-white p-6">
          <p className="text-sm font-medium text-gray-600">Reply Reach</p>
          <p className="mt-2 text-3xl font-bold text-green-600">
            {reachMetrics?.replyReach.toLocaleString() ?? 0}
          </p>
          <p className="mt-1 text-sm text-gray-500">unique leads replied</p>
        </div>
        <div className="rounded-lg border bg-white p-6">
          <p className="text-sm font-medium text-gray-600">Reply Rate</p>
          <p className="mt-2 text-3xl font-bold text-neutral-900">
            {reachMetrics && reachMetrics.totalReach > 0
              ? `${((reachMetrics.replyReach / reachMetrics.totalReach) * 100).toFixed(1)}%`
              : '0%'}
          </p>
          <p className="mt-1 text-sm text-gray-500">of contacted leads</p>
        </div>
      </div>

      {/* Reach Chart */}
      <div className="rounded-lg border bg-white p-6">
        <h3 className="mb-4 text-sm font-medium text-gray-700">Reach Over Time</h3>
        {reachMetrics?.dailyReach && reachMetrics.dailyReach.length > 0 ? (
          <CampaignReachChart data={reachMetrics.dailyReach} />
        ) : (
          <div className="flex h-64 items-center justify-center text-gray-500">
            No data available for the selected period
          </div>
        )}
      </div>

      {/* Timeline Stats */}
      {timelineStats && timelineStats.length > 0 && (
        <div className="rounded-lg border bg-white p-6">
          <h3 className="mb-4 text-sm font-medium text-gray-700">Activity Timeline</h3>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead>
                <tr>
                  <th className="px-4 py-2 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                    Date
                  </th>
                  <th className="px-4 py-2 text-right text-xs font-medium uppercase tracking-wider text-gray-500">
                    Sent
                  </th>
                  <th className="px-4 py-2 text-right text-xs font-medium uppercase tracking-wider text-gray-500">
                    Delivered
                  </th>
                  <th className="px-4 py-2 text-right text-xs font-medium uppercase tracking-wider text-gray-500">
                    Opened
                  </th>
                  <th className="px-4 py-2 text-right text-xs font-medium uppercase tracking-wider text-gray-500">
                    Clicked
                  </th>
                  <th className="px-4 py-2 text-right text-xs font-medium uppercase tracking-wider text-gray-500">
                    Replied
                  </th>
                  <th className="px-4 py-2 text-right text-xs font-medium uppercase tracking-wider text-gray-500">
                    Bounced
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {timelineStats.map((row, index) => (
                  <tr key={index} className="hover:bg-gray-50">
                    <td className="whitespace-nowrap px-4 py-2 text-sm text-gray-900">
                      {new Date(row.timestamp).toLocaleDateString()}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-right text-sm text-gray-600">
                      {row.sent.toLocaleString()}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-right text-sm text-gray-600">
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

'use client';

import { useExtendedCampaignStats } from '@/hooks/api/useCampaigns';
import { CampaignProgressCircle } from './CampaignProgressCircle';
import { ReplyClassificationBadge } from './ReplyClassificationBadge';

interface CampaignPerformanceTabProps {
  campaignId: string;
}

interface MetricCardProps {
  label: string;
  value: string | number;
  subValue?: string;
  color?: 'neutral' | 'green' | 'amber' | 'red' | 'blue' | 'gray';
}

function MetricCard({ label, value, subValue, color = 'gray' }: MetricCardProps) {
  const colorClasses = {
    neutral: 'border-neutral-200 bg-neutral-50',
    green: 'border-green-200 bg-green-50',
    amber: 'border-amber-200 bg-amber-50',
    red: 'border-red-200 bg-red-50',
    blue: 'border-blue-200 bg-blue-50',
    gray: 'border-border bg-muted/50',
  };

  return (
    <div className={`rounded-lg border p-4 ${colorClasses[color]}`}>
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-foreground">{value}</p>
      {subValue && <p className="mt-1 text-sm text-muted-foreground">{subValue}</p>}
    </div>
  );
}

export function CampaignPerformanceTab({ campaignId }: CampaignPerformanceTabProps) {
  const { data: stats, isLoading } = useExtendedCampaignStats(campaignId);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      </div>
    );
  }

  if (!stats) return null;

  const progress = stats.totalLeads > 0 ? (stats.sent / stats.totalLeads) * 100 : 0;
  const replyRateWithoutOOO =
    stats.uniqueContacted > 0
      ? ((stats.uniqueReplied - stats.uniqueRepliedWithOOO) / stats.uniqueContacted) * 100
      : 0;

  return (
    <div className="space-y-8">
      {/* Deal Value Card */}
      {stats.totalDealValue > 0 && (
        <div className="rounded-lg border border-green-200 bg-gradient-to-r from-green-50 to-emerald-50 p-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-green-700">Total Deal Value (Positive Replies)</p>
              <p className="mt-1 text-3xl font-bold text-green-800">
                ${stats.totalDealValue.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </p>
            </div>
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
              <span className="text-2xl">$</span>
            </div>
          </div>
        </div>
      )}

      {/* Progress Overview */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Circular Progress */}
        <div className="rounded-lg border bg-card p-6">
          <h3 className="mb-4 text-sm font-medium text-foreground">Campaign Progress</h3>
          <div className="flex items-center gap-6">
            <CampaignProgressCircle progress={progress} size={80} strokeWidth={8} />
            <div>
              <p className="text-2xl font-semibold text-foreground">
                {stats.sent.toLocaleString()} / {stats.totalLeads.toLocaleString()}
              </p>
              <p className="text-sm text-muted-foreground">emails sent</p>
            </div>
          </div>
        </div>

        {/* Reach Metrics */}
        <div className="rounded-lg border bg-card p-6">
          <h3 className="mb-4 text-sm font-medium text-foreground">Reach Metrics</h3>
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Unique Contacted</span>
              <span className="font-medium">{stats.uniqueContacted.toLocaleString()}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Unique Replied</span>
              <span className="font-medium">{stats.uniqueReplied.toLocaleString()}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Reply Rate (excl. OOO)</span>
              <span className="font-medium">{replyRateWithoutOOO.toFixed(1)}%</span>
            </div>
          </div>
        </div>
      </div>

      {/* Reply Classification Breakdown */}
      <div className="rounded-lg border bg-card p-6">
        <h3 className="mb-4 text-sm font-medium text-foreground">Reply Sentiment</h3>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex items-center justify-between rounded-lg bg-green-50 p-4">
            <div>
              <p className="text-sm text-green-700">Positive</p>
              <p className="text-2xl font-semibold text-green-800">
                {stats.uniquePositiveReplies}
              </p>
            </div>
            <ReplyClassificationBadge classification="positive" showLabel={false} />
          </div>
          <div className="flex items-center justify-between rounded-lg bg-red-50 p-4">
            <div>
              <p className="text-sm text-red-700">Negative</p>
              <p className="text-2xl font-semibold text-red-800">
                {stats.uniqueReplied - stats.uniquePositiveReplies - stats.oooCount}
              </p>
            </div>
            <ReplyClassificationBadge classification="negative" showLabel={false} />
          </div>
          <div className="flex items-center justify-between rounded-lg bg-blue-50 p-4">
            <div>
              <p className="text-sm text-blue-700">Out of Office</p>
              <p className="text-2xl font-semibold text-blue-800">{stats.oooCount}</p>
            </div>
            <ReplyClassificationBadge classification="ooo" showLabel={false} />
          </div>
          <div className="flex items-center justify-between rounded-lg bg-muted/50 p-4">
            <div>
              <p className="text-sm text-foreground">Total Replies</p>
              <p className="text-2xl font-semibold text-foreground">{stats.replied}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Engagement Metrics */}
      <div>
        <h3 className="mb-4 text-sm font-medium text-foreground">Engagement Metrics</h3>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            label="Opens"
            value={stats.opened.toLocaleString()}
            subValue={`${stats.openRate.toFixed(1)}% open rate`}
            color="green"
          />
          <MetricCard
            label="Clicks"
            value={stats.clicked.toLocaleString()}
            subValue={`${stats.clickRate.toFixed(1)}% click rate`}
            color="neutral"
          />
          <MetricCard
            label="Bounces"
            value={stats.bounced.toLocaleString()}
            subValue={`${stats.bounceRate.toFixed(1)}% bounce rate`}
            color={stats.bounced > 0 ? 'amber' : 'gray'}
          />
          <MetricCard
            label="Unsubscribed"
            value={stats.unsubscribed.toLocaleString()}
            color={stats.unsubscribed > 0 ? 'red' : 'gray'}
          />
        </div>
      </div>
    </div>
  );
}

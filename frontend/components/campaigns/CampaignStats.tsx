'use client';

import { useCampaignStats } from '@/hooks/api/useCampaigns';

interface CampaignStatsProps {
  campaignId: string;
}

interface StatCardProps {
  label: string;
  value: string | number;
  subValue?: string;
  color?: 'neutral' | 'green' | 'amber' | 'red' | 'gray';
}

function StatCard({ label, value, subValue, color = 'gray' }: StatCardProps) {
  const colorClasses = {
    neutral: 'bg-neutral-100 text-neutral-700',
    green: 'bg-green-50 text-green-700',
    amber: 'bg-amber-50 text-amber-700',
    red: 'bg-red-50 text-red-700',
    gray: 'bg-muted/50 text-foreground',
  };

  return (
    <div className={`rounded-lg p-4 ${colorClasses[color]}`}>
      <p className="text-sm font-medium opacity-80">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {subValue && <p className="mt-1 text-sm opacity-70">{subValue}</p>}
    </div>
  );
}

export function CampaignStats({ campaignId }: CampaignStatsProps) {
  const { data: stats, isLoading } = useCampaignStats(campaignId);

  if (isLoading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-lg bg-muted" />
        ))}
      </div>
    );
  }

  if (!stats) return null;

  const openRate = stats.sent > 0 ? ((stats.opened / stats.sent) * 100).toFixed(1) : '0.0';
  const clickRate = stats.sent > 0 ? ((stats.clicked / stats.sent) * 100).toFixed(1) : '0.0';
  const replyRate = stats.sent > 0 ? ((stats.replied / stats.sent) * 100).toFixed(1) : '0.0';
  const bounceRate = stats.sent > 0 ? ((stats.bounced / stats.sent) * 100).toFixed(1) : '0.0';

  return (
    <div className="space-y-6">
      {/* Overview Stats */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Leads"
          value={stats.totalLeads.toLocaleString()}
          color="gray"
        />
        <StatCard
          label="Sent"
          value={stats.sent.toLocaleString()}
          subValue={`${((stats.sent / stats.totalLeads) * 100 || 0).toFixed(1)}% of total`}
          color="neutral"
        />
        <StatCard
          label="Queued"
          value={stats.queued.toLocaleString()}
          color="gray"
        />
        <StatCard
          label="Bounced"
          value={stats.bounced.toLocaleString()}
          color={stats.bounced > 0 ? 'red' : 'gray'}
        />
      </div>

      {/* Engagement Stats */}
      <div>
        <h3 className="mb-3 text-sm font-medium text-foreground">Engagement</h3>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Opens"
            value={stats.opened.toLocaleString()}
            subValue={`${openRate}% open rate`}
            color="green"
          />
          <StatCard
            label="Clicks"
            value={stats.clicked.toLocaleString()}
            subValue={`${clickRate}% click rate`}
            color="neutral"
          />
          <StatCard
            label="Replies"
            value={stats.replied.toLocaleString()}
            subValue={`${replyRate}% reply rate`}
            color="green"
          />
          <StatCard
            label="Bounces"
            value={stats.bounced.toLocaleString()}
            subValue={`${bounceRate}% bounce rate`}
            color={stats.bounced > 0 ? 'amber' : 'gray'}
          />
        </div>
      </div>

      {/* Unsubscribes */}
      {stats.unsubscribed > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm text-amber-800">
            <strong>{stats.unsubscribed}</strong> recipients have unsubscribed from this campaign
          </p>
        </div>
      )}
    </div>
  );
}

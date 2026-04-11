'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useCampaigns, useDeleteCampaign, useDuplicateCampaign } from '@/hooks/api/useCampaigns';
import { CampaignStatusBadge } from './CampaignStatusBadge';
import { CampaignProgressCircle } from './CampaignProgressCircle';
import { CampaignWithRelations, CampaignStatus } from '@shared/types/src';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface CampaignsListProps {
  organizationId: string;
}

export function CampaignsList({ organizationId }: CampaignsListProps) {
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<CampaignStatus | ''>('');
  const [search, setSearch] = useState('');

  const { data, isLoading } = useCampaigns({
    organizationId,
    page,
    limit: 10,
    status: statusFilter || undefined,
    search: search || undefined,
  });

  const deleteCampaign = useDeleteCampaign();
  const duplicateCampaign = useDuplicateCampaign();

  const handleDelete = async (campaignId: string, name: string) => {
    if (confirm(`Are you sure you want to delete "${name}"?`)) {
      await deleteCampaign.mutateAsync(campaignId);
    }
  };

  const handleDuplicate = async (campaignId: string) => {
    await duplicateCampaign.mutateAsync({ campaignId });
  };

  if (isLoading) {
    return (
      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <div className="animate-pulse space-y-0">
          <div className="border-b border-border bg-muted/50 px-4 py-3">
            <div className="h-4 w-32 bg-muted rounded" />
          </div>
          {[1, 2, 3].map((i) => (
            <div key={i} className="border-b border-border px-4 py-4">
              <div className="h-5 w-48 bg-muted rounded mb-2" />
              <div className="h-3 w-32 bg-muted rounded" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as CampaignStatus | '')}
            className="rounded-md border border-border bg-card px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
          >
            <option value="">All Status</option>
            <option value="draft">Draft</option>
            <option value="active">Active</option>
            <option value="paused">Paused</option>
            <option value="completed">Completed</option>
          </select>
        </div>
        <div className="w-full sm:w-64">
          <Input
            placeholder="Search campaigns..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* Campaigns Table */}
      <div className="overflow-hidden rounded-lg border bg-card">
        <table className="min-w-full divide-y divide-border">
          <thead className="bg-muted/50">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Campaign
              </th>
              <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Status
              </th>
              <th className="px-4 py-3 text-center text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Progress
              </th>
              <th className="px-4 py-3 text-center text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Sent
              </th>
              <th className="px-4 py-3 text-center text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Opened
              </th>
              <th className="px-4 py-3 text-center text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Replied
              </th>
              <th className="px-4 py-3 text-center text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Bounced
              </th>
              <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border bg-card">
            {data?.data && data.data.length > 0 ? (
              data.data.map((campaign: CampaignWithRelations) => {
                const stats = typeof campaign.stats === 'string'
                  ? JSON.parse(campaign.stats)
                  : campaign.stats || {};
                const progress = stats.totalLeads > 0
                  ? Math.round((stats.sent / stats.totalLeads) * 100)
                  : 0;
                const openRate = stats.sent > 0 ? ((stats.opened || 0) / stats.sent) * 100 : 0;
                const replyRate = stats.sent > 0 ? ((stats.replied || 0) / stats.sent) * 100 : 0;
                const bounceRate = stats.sent > 0 ? ((stats.bounced || 0) / stats.sent) * 100 : 0;

                return (
                  <tr key={campaign.id} className="hover:bg-muted/50">
                    <td className="px-4 py-4">
                      <Link
                        href={`/dashboard/campaigns/${campaign.id}`}
                        className="font-medium text-foreground hover:text-muted-foreground"
                      >
                        {campaign.name}
                      </Link>
                      {campaign.list && (
                        <p className="text-sm text-muted-foreground">
                          {campaign.list.name} ({campaign.list.leadCount.toLocaleString()} leads)
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <CampaignStatusBadge status={campaign.status} />
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-col items-center gap-1">
                        <CampaignProgressCircle
                          progress={progress}
                          size={36}
                          strokeWidth={3}
                          showPercentage={false}
                          color={progress >= 100 ? 'green' : 'primary'}
                        />
                        <span className="text-xs text-muted-foreground">
                          {stats.sent?.toLocaleString() || 0}/{stats.totalLeads?.toLocaleString() || 0}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-4 text-center">
                      <div className="text-sm font-medium text-foreground">
                        {stats.sent?.toLocaleString() || 0}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-center">
                      <div className="text-sm font-medium text-green-600">
                        {openRate.toFixed(1)}%
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {stats.opened?.toLocaleString() || 0}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-center">
                      <div className="text-sm font-medium text-blue-600">
                        {replyRate.toFixed(1)}%
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {stats.replied?.toLocaleString() || 0}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-center">
                      <div className={`text-sm font-medium ${bounceRate > 5 ? 'text-red-600' : 'text-muted-foreground'}`}>
                        {bounceRate.toFixed(1)}%
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {stats.bounced?.toLocaleString() || 0}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Link href={`/dashboard/unibox?campaignId=${campaign.id}`}>
                          <Button variant="ghost" size="sm" className="text-xs">
                            Inbox
                          </Button>
                        </Link>
                        <Link href={`/dashboard/campaigns/${campaign.id}`}>
                          <Button variant="ghost" size="sm" className="text-xs">
                            View
                          </Button>
                        </Link>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-xs"
                          onClick={() => handleDuplicate(campaign.id)}
                        >
                          Copy
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-xs text-red-600 hover:text-red-700"
                          onClick={() => handleDelete(campaign.id, campaign.name)}
                        >
                          Del
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={8} className="px-6 py-12 text-center text-muted-foreground">
                  No campaigns found
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {data?.pagination && data.pagination.totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            Page {page} of {data.pagination.totalPages}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page === 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page === data.pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

'use client';

import { Card, CardContent, CardHeader, CardTitle, CardAction } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { CampaignSummary } from '@shared/types/src';
import Link from 'next/link';

interface CampaignPerformanceTableProps {
  campaigns: CampaignSummary[];
  pagination: {
    page: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
  onPageChange: (page: number) => void;
}

function getStatusColor(status: string): string {
  switch (status) {
    case 'active':
      return 'text-green-600';
    case 'paused':
      return 'text-yellow-600';
    case 'completed':
      return 'text-neutral-600';
    case 'draft':
      return 'text-muted-foreground';
    default:
      return 'text-muted-foreground';
  }
}

function getStatusDot(status: string): string {
  switch (status) {
    case 'active':
      return 'bg-green-500';
    case 'paused':
      return 'bg-yellow-500';
    case 'completed':
      return 'bg-neutral-500';
    case 'draft':
      return 'bg-muted-foreground';
    default:
      return 'bg-muted-foreground';
  }
}

export function CampaignPerformanceTable({
  campaigns,
  pagination,
  onPageChange,
}: CampaignPerformanceTableProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Campaign Performance</CardTitle>
        <CardAction>
          <Link href="/dashboard/campaigns">
            <Button variant="ghost" size="sm">
              See All
            </Button>
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent>
        {campaigns.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            No campaigns found for the selected period
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/50">
                    <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Campaign</th>
                    <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Status</th>
                    <th className="text-right px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Sent</th>
                    <th className="text-right px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Opens</th>
                    <th className="text-right px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Clicks</th>
                    <th className="text-right px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Replies</th>
                  </tr>
                </thead>
                <tbody>
                  {campaigns.map((campaign) => (
                    <tr key={campaign.id} className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-3 text-sm">
                        <span className="font-medium">{campaign.name}</span>
                      </td>
                      <td className="px-4 py-3 text-sm">
                        <span className={`flex items-center gap-2 ${getStatusColor(campaign.status)}`}>
                          <span className={`h-2 w-2 rounded-full ${getStatusDot(campaign.status)}`} />
                          <span className="capitalize">{campaign.status}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3 text-sm text-right">{campaign.sent.toLocaleString()}</td>
                      <td className="px-4 py-3 text-sm text-right">{campaign.openRate.toFixed(1)}%</td>
                      <td className="px-4 py-3 text-sm text-right">{campaign.clickRate.toFixed(1)}%</td>
                      <td className="px-4 py-3 text-sm text-right">{campaign.replyRate.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {pagination.totalPages > 1 && (
              <div className="flex items-center justify-center gap-2 mt-4">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onPageChange(pagination.page - 1)}
                  disabled={!pagination.hasPrevPage}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span className="text-sm text-muted-foreground">
                  Page {pagination.page} of {pagination.totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onPageChange(pagination.page + 1)}
                  disabled={!pagination.hasNextPage}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

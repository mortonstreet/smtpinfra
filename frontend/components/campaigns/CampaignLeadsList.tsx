'use client';

import { useState } from 'react';
import {
  useCampaignLeads,
  usePauseCampaignLead,
  useResumeCampaignLead,
} from '@/hooks/api/useCampaigns';
import { CampaignLeadWithData } from '@shared/types/src';
import { Button } from '@/components/ui/button';

interface CampaignLeadsListProps {
  campaignId: string;
}

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  pending: { label: 'Pending', color: 'bg-muted text-foreground' },
  active: { label: 'Active', color: 'bg-muted text-foreground' },
  completed: { label: 'Completed', color: 'bg-green-500/10 text-green-700' },
  paused: { label: 'Paused', color: 'bg-amber-500/10 text-amber-700' },
  bounced: { label: 'Bounced', color: 'bg-destructive/10 text-destructive' },
  unsubscribed: { label: 'Unsubscribed', color: 'bg-destructive/10 text-destructive' },
  replied: { label: 'Replied', color: 'bg-green-500/10 text-green-700' },
};

export function CampaignLeadsList({ campaignId }: CampaignLeadsListProps) {
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>('');

  const { data, isLoading } = useCampaignLeads(campaignId, {
    page,
    limit: 20,
    status: statusFilter || undefined,
  });

  const pauseLead = usePauseCampaignLead(campaignId);
  const resumeLead = useResumeCampaignLead(campaignId);

  const handlePause = async (leadId: string) => {
    await pauseLead.mutateAsync(leadId);
  };

  const handleResume = async (leadId: string) => {
    await resumeLead.mutateAsync(leadId);
  };

  if (isLoading) {
    return <div className="animate-pulse text-muted-foreground">Loading leads...</div>;
  }

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex items-center gap-3">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-border bg-card px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
        >
          <option value="">All Status</option>
          <option value="pending">Pending</option>
          <option value="active">Active</option>
          <option value="completed">Completed</option>
          <option value="paused">Paused</option>
          <option value="bounced">Bounced</option>
          <option value="replied">Replied</option>
        </select>
        <span className="text-sm text-muted-foreground">
          {data?.pagination?.total || 0} leads
        </span>
      </div>

      {/* Leads Table */}
      <div className="overflow-hidden rounded-lg border bg-card">
        <table className="min-w-full divide-y divide-border">
          <thead className="bg-muted/50">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-medium uppercase text-muted-foreground">
                Lead
              </th>
              <th className="px-4 py-3 text-left text-xs font-medium uppercase text-muted-foreground">
                Status
              </th>
              <th className="px-4 py-3 text-left text-xs font-medium uppercase text-muted-foreground">
                Current Step
              </th>
              <th className="px-4 py-3 text-left text-xs font-medium uppercase text-muted-foreground">
                Next Send
              </th>
              <th className="px-4 py-3 text-right text-xs font-medium uppercase text-muted-foreground">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {data?.data && data.data.length > 0 ? (
              data.data.map((campaignLead: CampaignLeadWithData) => {
                const lead = campaignLead.lead;
                const statusInfo = STATUS_LABELS[campaignLead.status] || STATUS_LABELS.pending;

                return (
                  <tr key={campaignLead.id} className="hover:bg-muted/50">
                    <td className="px-4 py-3">
                      <div>
                        <p className="font-medium text-foreground">
                          {lead.firstName} {lead.lastName}
                        </p>
                        <p className="text-sm text-muted-foreground">{lead.email}</p>
                        {lead.company && (
                          <p className="text-xs text-muted-foreground">{lead.company}</p>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${statusInfo.color}`}
                      >
                        {statusInfo.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-muted-foreground">
                      Step {campaignLead.currentStep}
                    </td>
                    <td className="px-4 py-3 text-sm text-muted-foreground">
                      {campaignLead.nextSendAt
                        ? new Date(campaignLead.nextSendAt).toLocaleDateString()
                        : '--'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {campaignLead.status === 'active' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handlePause(campaignLead.leadId)}
                          disabled={pauseLead.isPending}
                        >
                          Pause
                        </Button>
                      )}
                      {campaignLead.status === 'paused' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleResume(campaignLead.leadId)}
                          disabled={resumeLead.isPending}
                        >
                          Resume
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                  No leads found
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {data && data.pagination.totalPages > 1 && (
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

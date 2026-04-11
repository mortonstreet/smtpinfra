'use client';

import { useState } from 'react';
import { useCampaignInboxes, useAssignInboxes, useRemoveInbox } from '@/hooks/api/useCampaigns';
import { Button } from '@/components/ui/button';

interface CampaignInboxSelectorProps {
  campaignId: string;
  organizationId: string;
  disabled?: boolean;
}

export function CampaignInboxSelector({
  campaignId,
  organizationId,
  disabled,
}: CampaignInboxSelectorProps) {
  const [showSelector, setShowSelector] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const { data: inboxes, isLoading } = useCampaignInboxes(campaignId, organizationId);
  const assignInboxes = useAssignInboxes(campaignId);
  const removeInbox = useRemoveInbox(campaignId);

  const assignedInboxes = inboxes?.filter((i) => i.isAssigned) || [];
  const availableInboxes = inboxes?.filter((i) => !i.isAssigned) || [];

  const handleAssign = async () => {
    if (selectedIds.length === 0) return;
    await assignInboxes.mutateAsync(selectedIds);
    setSelectedIds([]);
    setShowSelector(false);
  };

  const handleRemove = async (inboxId: string) => {
    await removeInbox.mutateAsync(inboxId);
  };

  const toggleSelection = (inboxId: string) => {
    setSelectedIds((prev) =>
      prev.includes(inboxId) ? prev.filter((id) => id !== inboxId) : [...prev, inboxId]
    );
  };

  if (isLoading) {
    return <div className="animate-pulse text-muted-foreground">Loading inboxes...</div>;
  }

  return (
    <div className="space-y-4">
      {/* Assigned Inboxes */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-medium text-foreground">Assigned Inboxes</h3>
          <span className="text-sm text-muted-foreground">{assignedInboxes.length} assigned</span>
        </div>
        {assignedInboxes.length > 0 ? (
          <div className="rounded-lg border bg-card">
            <table className="min-w-full divide-y divide-border">
              <thead className="bg-muted/50">
                <tr>
                  <th className="px-4 py-2 text-left text-xs font-medium uppercase text-muted-foreground">
                    Email
                  </th>
                  <th className="px-4 py-2 text-left text-xs font-medium uppercase text-muted-foreground">
                    Status
                  </th>
                  <th className="px-4 py-2 text-right text-xs font-medium uppercase text-muted-foreground">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {assignedInboxes.map((inbox) => (
                  <tr key={inbox.id}>
                    <td className="px-4 py-2 text-sm text-foreground">{inbox.email}</td>
                    <td className="px-4 py-2 text-sm text-muted-foreground">{inbox.status}</td>
                    <td className="px-4 py-2 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRemove(inbox.id)}
                        disabled={disabled || removeInbox.isPending}
                        className="text-red-600 hover:text-red-700"
                      >
                        Remove
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
            No inboxes assigned yet
          </p>
        )}
      </div>

      {/* Add Inboxes Button */}
      {!showSelector && availableInboxes.length > 0 && (
        <Button variant="outline" onClick={() => setShowSelector(true)} disabled={disabled}>
          + Add Inboxes
        </Button>
      )}

      {/* Inbox Selector */}
      {showSelector && (
        <div className="rounded-lg border bg-muted/50 p-4">
          <h4 className="mb-3 text-sm font-medium text-foreground">Select Inboxes to Add</h4>
          <div className="mb-4 max-h-64 space-y-2 overflow-y-auto">
            {availableInboxes.map((inbox) => (
              <label
                key={inbox.id}
                className="flex cursor-pointer items-center gap-3 rounded-md border bg-card p-3 hover:bg-muted/50"
              >
                <input
                  type="checkbox"
                  checked={selectedIds.includes(inbox.id)}
                  onChange={() => toggleSelection(inbox.id)}
                  className="h-4 w-4 rounded border-border text-primary focus:ring-ring"
                />
                <div className="flex-1">
                  <p className="text-sm font-medium text-foreground">{inbox.email}</p>
                  <p className="text-xs text-muted-foreground">Status: {inbox.status}</p>
                </div>
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setShowSelector(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleAssign}
              disabled={selectedIds.length === 0 || assignInboxes.isPending}
            >
              Add {selectedIds.length > 0 && `(${selectedIds.length})`}
            </Button>
          </div>
        </div>
      )}

      {availableInboxes.length === 0 && assignedInboxes.length > 0 && !showSelector && (
        <p className="text-sm text-muted-foreground">All available inboxes have been assigned.</p>
      )}
    </div>
  );
}

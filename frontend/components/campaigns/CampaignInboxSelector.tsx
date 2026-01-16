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
    return <div className="animate-pulse text-gray-500">Loading inboxes...</div>;
  }

  return (
    <div className="space-y-4">
      {/* Assigned Inboxes */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-medium text-gray-900">Assigned Inboxes</h3>
          <span className="text-sm text-gray-500">{assignedInboxes.length} assigned</span>
        </div>
        {assignedInboxes.length > 0 ? (
          <div className="rounded-lg border bg-white">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-2 text-left text-xs font-medium uppercase text-gray-500">
                    Email
                  </th>
                  <th className="px-4 py-2 text-left text-xs font-medium uppercase text-gray-500">
                    Status
                  </th>
                  <th className="px-4 py-2 text-right text-xs font-medium uppercase text-gray-500">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {assignedInboxes.map((inbox) => (
                  <tr key={inbox.id}>
                    <td className="px-4 py-2 text-sm text-gray-900">{inbox.email}</td>
                    <td className="px-4 py-2 text-sm text-gray-600">{inbox.status}</td>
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
          <p className="rounded-lg border border-dashed p-4 text-center text-sm text-gray-500">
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
        <div className="rounded-lg border bg-gray-50 p-4">
          <h4 className="mb-3 text-sm font-medium text-gray-900">Select Inboxes to Add</h4>
          <div className="mb-4 max-h-64 space-y-2 overflow-y-auto">
            {availableInboxes.map((inbox) => (
              <label
                key={inbox.id}
                className="flex cursor-pointer items-center gap-3 rounded-md border bg-white p-3 hover:bg-gray-50"
              >
                <input
                  type="checkbox"
                  checked={selectedIds.includes(inbox.id)}
                  onChange={() => toggleSelection(inbox.id)}
                  className="h-4 w-4 rounded border-gray-300 text-neutral-900 focus:ring-neutral-900"
                />
                <div className="flex-1">
                  <p className="text-sm font-medium text-gray-900">{inbox.email}</p>
                  <p className="text-xs text-gray-500">Status: {inbox.status}</p>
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
        <p className="text-sm text-gray-500">All available inboxes have been assigned.</p>
      )}
    </div>
  );
}

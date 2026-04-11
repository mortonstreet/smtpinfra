'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAssignList } from '@/hooks/api/useCampaigns';
import { ENDPOINTS, QUERY_KEYS } from '@/lib/config';
import { get } from '@/lib/api';
import { Button } from '@/components/ui/button';

interface List {
  id: string;
  name: string;
  leadCount: number;
  createdAt: string;
}

interface CampaignListSelectorProps {
  campaignId: string;
  organizationId: string;
  currentListId?: string | null;
  currentListName?: string;
  currentLeadCount?: number;
  disabled?: boolean;
  onListChange?: () => void;
}

export function CampaignListSelector({
  campaignId,
  organizationId,
  currentListId,
  currentListName,
  currentLeadCount,
  disabled,
  onListChange,
}: CampaignListSelectorProps) {
  const [showSelector, setShowSelector] = useState(false);

  const { data: lists, isLoading } = useQuery({
    queryKey: QUERY_KEYS.lists({ organizationId }),
    queryFn: async () => {
      const result = await get<{ data: List[] }>(
        `${ENDPOINTS.LISTS.LIST()}?organizationId=${organizationId}`
      );
      return result.data;
    },
    enabled: showSelector,
  });

  const assignList = useAssignList(campaignId);

  const handleSelect = async (listId: string) => {
    await assignList.mutateAsync(listId);
    setShowSelector(false);
    onListChange?.();
  };

  return (
    <div className="space-y-4">
      {/* Current List */}
      {currentListId ? (
        <div className="rounded-lg border bg-card p-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-medium text-foreground">{currentListName}</h3>
              <p className="text-sm text-muted-foreground">
                {currentLeadCount?.toLocaleString()} leads
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowSelector(true)}
              disabled={disabled}
            >
              Change List
            </Button>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed p-4 text-center">
          <p className="mb-3 text-sm text-muted-foreground">No lead list assigned</p>
          <Button variant="outline" onClick={() => setShowSelector(true)} disabled={disabled}>
            Select Lead List
          </Button>
        </div>
      )}

      {/* List Selector Modal */}
      {showSelector && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="w-full max-w-lg rounded-lg bg-card p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold">Select Lead List</h3>
              <button
                onClick={() => setShowSelector(false)}
                className="text-muted-foreground hover:text-gray-600"
              >
                ✕
              </button>
            </div>

            {isLoading ? (
              <div className="py-8 text-center text-muted-foreground">Loading lists...</div>
            ) : lists && lists.length > 0 ? (
              <div className="max-h-96 space-y-2 overflow-y-auto">
                {lists.map((list) => (
                  <button
                    key={list.id}
                    onClick={() => handleSelect(list.id)}
                    disabled={assignList.isPending}
                    className={`w-full rounded-md border p-3 text-left transition-colors hover:bg-gray-50 ${
                      list.id === currentListId
                        ? 'border-neutral-900 bg-neutral-100'
                        : 'border-gray-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-medium text-foreground">{list.name}</p>
                        <p className="text-sm text-muted-foreground">
                          {list.leadCount.toLocaleString()} leads
                        </p>
                      </div>
                      {list.id === currentListId && (
                        <span className="text-sm text-neutral-600 font-medium">Current</span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="py-8 text-center text-muted-foreground">
                No lead lists found. Create a list first.
              </div>
            )}

            <div className="mt-4 flex justify-end">
              <Button variant="outline" onClick={() => setShowSelector(false)}>
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

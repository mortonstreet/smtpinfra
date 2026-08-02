'use client';

import { Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useMailboxes } from '@/hooks/api/useMailboxes';

interface UniboxFiltersProps {
  searchQuery: string;
  onSearchChange: (query: string) => void;
  inboxFilter?: string;
  onInboxFilterChange: (inboxId: string | undefined) => void;
  organizationId: string;
}

export function UniboxFilters({
  searchQuery,
  onSearchChange,
  inboxFilter,
  onInboxFilterChange,
}: UniboxFiltersProps) {
  const { data: mailboxes = [] } = useMailboxes();

  return (
    <div className="flex flex-col gap-3 sm:flex-row">
      {/* Search */}
      <div className="relative flex-1">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search conversations..."
          className="pl-9 pr-9"
        />
        {searchQuery && (
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2"
            onClick={() => onSearchChange('')}
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* Inbox Filter */}
      {mailboxes.length > 0 && (
        <Select
          value={inboxFilter || 'all'}
          onValueChange={(value) =>
            onInboxFilterChange(value === 'all' ? undefined : value)
          }
        >
          <SelectTrigger className="w-full sm:w-[200px]">
            <SelectValue placeholder="All inboxes" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All inboxes</SelectItem>
            {mailboxes.map((inbox) => (
              <SelectItem key={inbox.id} value={inbox.id}>
                {inbox.email}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
}

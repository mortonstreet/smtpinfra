'use client';

import { format } from 'date-fns';
import { RefreshCw, Filter, Search, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { DBEmailThread, ThreadListThread } from '@shared/types/src';

interface ThreadListProps {
  threads: ThreadListThread[];
  loading: boolean;
  error?: string;
  selectedThreadId: string | null;
  onSelectThread: (threadId: string) => void;
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
  onPageChange: (page: number) => void;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  onRefresh?: () => void;
  viewTitle?: string;
}

export function ThreadList({
  threads,
  loading,
  error,
  selectedThreadId,
  onSelectThread,
  pagination,
  onPageChange,
  searchQuery = '',
  onSearchChange,
  onRefresh,
  viewTitle = 'Inbox',
}: ThreadListProps) {
  return (
    <div className="flex h-full w-80 flex-col border-r bg-card overflow-hidden">
      {/* Search Bar */}
      <div className="border-b p-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => onSearchChange?.(e.target.value)}
            placeholder="Search lead"
            className="h-9 pl-9 pr-9 text-sm bg-muted/50 border-border"
          />
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2 text-muted-foreground"
          >
            <ArrowUpDown className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Header */}
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h3 className="font-semibold text-foreground">{viewTitle}</h3>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
            onClick={onRefresh}
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
          >
            <Filter className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Thread Items */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden">
        {loading ? (
          <div className="divide-y">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="p-4 space-y-2">
                <div className="flex justify-between">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-4 w-24" />
                </div>
                <Skeleton className="h-3 w-48" />
                <Skeleton className="h-3 w-40" />
                <Skeleton className="h-5 w-32 rounded-full" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center p-8 text-center">
            <p className="text-red-600 text-sm">Failed to load threads</p>
            <p className="text-xs text-muted-foreground mt-1">{error}</p>
          </div>
        ) : threads.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center">
            <p className="text-foreground font-medium">No conversations</p>
            <p className="text-sm text-muted-foreground mt-1">Your inbox is empty</p>
          </div>
        ) : (
          <div className="w-full min-w-0 divide-y divide-border">
            {threads.map((thread) => (
              <ThreadListItem
                key={thread.id}
                thread={thread}
                isSelected={thread.id === selectedThreadId}
                onClick={() => onSelectThread(thread.id)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Pagination */}
      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between border-t px-4 py-2 bg-muted/50">
          <p className="text-xs text-muted-foreground">
            Page {pagination.page} of {pagination.totalPages}
          </p>
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => onPageChange(pagination.page - 1)}
              disabled={!pagination.hasPrevPage}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => onPageChange(pagination.page + 1)}
              disabled={!pagination.hasNextPage}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

interface ThreadListItemProps {
  thread: ThreadListThread;
  isSelected: boolean;
  onClick: () => void;
}

function ThreadListItem({ thread, isSelected, onClick }: ThreadListItemProps) {
  const hasUnread = thread.unreadCount > 0;
  // Format date like "Dec 08 at 08:10 am"
  const formattedDate = format(new Date(thread.lastEmailAt), "MMM dd 'at' hh:mm a").toLowerCase();

  // Parse contact email in case it contains "Display Name <email>" format
  const rawEmail = thread.contactEmail.match(/<([^>]+)>/)?.[1] ?? thread.contactEmail;
  const parsedName = thread.contactEmail.match(/^(.+?)\s*</)?.[1]?.trim() ?? null;
  const displayName = thread.contactName || parsedName || rawEmail.split('@')[0];
  const getStatusText = () => {
    if (thread.latestEmailDirection === 'inbound' && !thread.latestEmailIsRead) {
      return 'Got reply from the lead';
    }
    if (thread.latestEmailDirection === 'inbound') return 'Reply received';
    if (thread.latestEmailDirection === 'outbound') return 'Email sent';
    if (hasUnread) return 'New reply received';
    if (thread.emailCount > 1) return 'Conversation ongoing';
    return 'Email sent';
  };

  // Campaign tag only applies to sequencer-originated threads
  const campaignName = (thread as DBEmailThread & { campaignName?: string }).campaignName;

  return (
    <button
      onClick={onClick}
      className={cn(
        'w-full min-w-0 p-4 text-left transition-colors hover:bg-muted/50',
        isSelected && 'bg-primary/5 hover:bg-primary/5',
      )}
    >
      {/* Name and Timestamp Row */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <span
            className={cn(
              'text-sm truncate block',
              hasUnread ? 'font-semibold text-foreground' : 'font-medium text-foreground',
            )}
          >
            {displayName}
          </span>
          <span className="text-xs text-muted-foreground truncate block">
            {rawEmail}
          </span>
        </div>
        <span className="text-xs text-muted-foreground whitespace-nowrap flex-shrink-0">
          {formattedDate}
        </span>
      </div>

      {/* Status Text */}
      <p className="mt-1.5 text-xs text-muted-foreground">
        {getStatusText()}
      </p>

      {/* Campaign Tag */}
      {campaignName && (
      <div className="mt-2 flex items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">
          <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
          </svg>
          {campaignName}
        </span>
      </div>
      )}
    </button>
  );
}

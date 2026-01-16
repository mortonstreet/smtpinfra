'use client';

import { ReactNode } from 'react';
import { Inbox, Mail, Send, Star, Archive, MessageSquare } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { UniboxStats, UniboxView } from '@shared/types/src';

interface UniboxLayoutProps {
  children: ReactNode;
  stats?: UniboxStats;
  selectedView: UniboxView;
  onViewChange: (view: UniboxView) => void;
}

interface ViewOption {
  id: UniboxView;
  label: string;
  icon: ReactNode;
  count?: number;
}

export function UniboxLayout({
  children,
  stats,
  selectedView,
  onViewChange,
}: UniboxLayoutProps) {
  const views: ViewOption[] = [
    {
      id: 'all',
      label: 'All',
      icon: <Inbox className="h-4 w-4" />,
    },
    {
      id: 'inbox',
      label: 'Inbox',
      icon: <Mail className="h-4 w-4" />,
      count: stats?.totalUnread,
    },
    {
      id: 'replies',
      label: 'Replies',
      icon: <MessageSquare className="h-4 w-4" />,
      count: stats?.totalReplies,
    },
    {
      id: 'sent',
      label: 'Sent',
      icon: <Send className="h-4 w-4" />,
      count: stats?.totalSent,
    },
    {
      id: 'starred',
      label: 'Starred',
      icon: <Star className="h-4 w-4" />,
      count: stats?.totalStarred,
    },
    {
      id: 'archived',
      label: 'Archived',
      icon: <Archive className="h-4 w-4" />,
    },
  ];

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col">
      {/* Header */}
      <div className="flex items-center justify-between border-b px-6 py-4">
        <div>
          <h1 className="text-2xl font-semibold">Unified Inbox</h1>
          <p className="text-sm text-muted-foreground">
            Manage all your email conversations in one place
          </p>
        </div>
      </div>

      {/* View Tabs */}
      <div className="flex items-center gap-1 border-b px-6 py-2">
        {views.map((view) => (
          <button
            key={view.id}
            onClick={() => onViewChange(view.id)}
            className={cn(
              'flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors',
              selectedView === view.id
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            {view.icon}
            <span>{view.label}</span>
            {view.count !== undefined && view.count > 0 && (
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-xs',
                  selectedView === view.id
                    ? 'bg-primary-foreground/20 text-primary-foreground'
                    : 'bg-muted-foreground/20 text-muted-foreground',
                )}
              >
                {view.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-hidden">{children}</div>
    </div>
  );
}

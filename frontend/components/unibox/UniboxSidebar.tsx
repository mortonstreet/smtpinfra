'use client';

import { useState } from 'react';
import {
  Inbox,
  Mail,
  FileEdit,
  Send,
  Star,
  Clock,
  Bell,
  Calendar,
  Archive,
  MessageSquareOff,
  Search,
  Plus,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import type { UniboxView, UniboxStats } from '@shared/types/src';

interface UniboxSidebarProps {
  selectedView: UniboxView;
  onViewChange: (view: UniboxView) => void;
  stats?: UniboxStats;
}

interface CategoryItem {
  id: UniboxView;
  label: string;
  icon: React.ReactNode;
  count?: number;
}

export function UniboxSidebar({
  selectedView,
  onViewChange,
  stats,
}: UniboxSidebarProps) {
  const [forMeExpanded, setForMeExpanded] = useState(true);
  const [viewsExpanded, setViewsExpanded] = useState(true);

  const forMeCategories: CategoryItem[] = [
    {
      id: 'inbox',
      label: 'Inbox',
      icon: <Inbox className="h-4 w-4" />,
      count: stats?.totalUnread,
    },
    {
      id: 'replies',
      label: 'Unread Replies',
      icon: <Mail className="h-4 w-4" />,
      count: stats?.totalReplies,
    },
    {
      id: 'drafts',
      label: 'Drafts',
      icon: <FileEdit className="h-4 w-4" />,
    },
    {
      id: 'sent',
      label: 'Sent',
      icon: <Send className="h-4 w-4" />,
      count: stats?.totalSent,
    },
    {
      id: 'important',
      label: 'Important',
      icon: <Star className="h-4 w-4" />,
      count: stats?.totalStarred,
    },
    {
      id: 'snoozed',
      label: 'Snoozed',
      icon: <Clock className="h-4 w-4" />,
    },
    {
      id: 'reminders',
      label: 'Reminders',
      icon: <Bell className="h-4 w-4" />,
    },
    {
      id: 'scheduled',
      label: 'Scheduled',
      icon: <Calendar className="h-4 w-4" />,
    },
    {
      id: 'archived',
      label: 'Archived',
      icon: <Archive className="h-4 w-4" />,
    },
    {
      id: 'untracked',
      label: 'Untracked Replies',
      icon: <MessageSquareOff className="h-4 w-4" />,
    },
  ];

  return (
    <div className="flex h-full w-52 flex-col border-r bg-muted/50">
      {/* FOR ME Section */}
      <div className="flex-1 overflow-y-auto py-2">
        <button
          onClick={() => setForMeExpanded(!forMeExpanded)}
          className="flex w-full items-center gap-1.5 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground"
        >
          {forMeExpanded ? (
            <ChevronDown className="h-3 w-3" />
          ) : (
            <ChevronRight className="h-3 w-3" />
          )}
          For Me
        </button>

        {forMeExpanded && (
          <div className="space-y-0.5 px-2">
            {forMeCategories.map((category) => (
              <button
                key={category.id}
                onClick={() => onViewChange(category.id)}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors',
                  selectedView === category.id
                    ? 'bg-primary text-primary-foreground'
                    : 'text-foreground hover:bg-muted',
                )}
              >
                <span
                  className={cn(
                    'flex-shrink-0',
                    selectedView === category.id
                      ? 'text-white'
                      : 'text-muted-foreground',
                  )}
                >
                  {category.icon}
                </span>
                <span className="flex-1 text-left truncate">{category.label}</span>
                {category.count !== undefined && category.count > 0 && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-0.5 text-xs font-medium min-w-[20px] text-center',
                      selectedView === category.id
                        ? 'bg-white/20 text-white'
                        : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {category.count}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* VIEWS Section */}
        <div className="mt-4">
          <div
            onClick={() => setViewsExpanded(!viewsExpanded)}
            className="flex w-full cursor-pointer items-center justify-between px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground"
          >
            <div className="flex items-center gap-1.5">
              {viewsExpanded ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronRight className="h-3 w-3" />
              )}
              Views
            </div>
            <div className="flex items-center gap-0.5">
              <Button
                variant="ghost"
                size="icon"
                className="h-5 w-5 text-muted-foreground hover:text-muted-foreground"
                onClick={(e) => {
                  e.stopPropagation();
                }}
              >
                <Search className="h-3 w-3" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-5 w-5 text-muted-foreground hover:text-muted-foreground"
                onClick={(e) => {
                  e.stopPropagation();
                }}
              >
                <Plus className="h-3 w-3" />
              </Button>
            </div>
          </div>

          {viewsExpanded && (
            <div className="px-4 py-2">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Apply and save filters as views to organise and manage your inbox.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

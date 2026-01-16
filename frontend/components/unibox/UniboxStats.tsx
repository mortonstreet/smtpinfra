'use client';

import { Mail, MessageSquare, Send, Star } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import type { UniboxStats as UniboxStatsType } from '@shared/types/src';

interface UniboxStatsProps {
  stats?: UniboxStatsType;
  loading?: boolean;
}

export function UniboxStats({ stats, loading }: UniboxStatsProps) {
  if (loading) {
    return (
      <div className="grid gap-4 md:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i}>
            <CardHeader className="pb-2">
              <Skeleton className="h-4 w-20" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-8 w-16" />
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  const statItems = [
    {
      label: 'Unread',
      value: stats?.totalUnread ?? 0,
      icon: Mail,
      color: 'text-neutral-900',
    },
    {
      label: 'Replies',
      value: stats?.totalReplies ?? 0,
      icon: MessageSquare,
      color: 'text-green-500',
    },
    {
      label: 'Sent',
      value: stats?.totalSent ?? 0,
      icon: Send,
      color: 'text-purple-500',
    },
    {
      label: 'Starred',
      value: stats?.totalStarred ?? 0,
      icon: Star,
      color: 'text-yellow-500',
    },
  ];

  return (
    <div className="grid gap-4 md:grid-cols-4">
      {statItems.map((item) => (
        <Card key={item.label}>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{item.label}</CardTitle>
            <item.icon className={`h-4 w-4 ${item.color}`} />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{item.value}</div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

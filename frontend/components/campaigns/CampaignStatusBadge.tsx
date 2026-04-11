'use client';

import { CampaignStatus } from '@shared/types/src';

interface CampaignStatusBadgeProps {
  status: CampaignStatus | string;
  size?: 'sm' | 'md';
}

const statusConfig: Record<
  string,
  { label: string; color: string; bgColor: string; icon: string }
> = {
  draft: {
    label: 'Draft',
    color: 'text-muted-foreground',
    bgColor: 'bg-muted',
    icon: '',
  },
  scheduled: {
    label: 'Scheduled',
    color: 'text-muted-foreground',
    bgColor: 'bg-muted',
    icon: '',
  },
  active: {
    label: 'Active',
    color: 'text-green-700',
    bgColor: 'bg-green-500/10',
    icon: '',
  },
  paused: {
    label: 'Paused',
    color: 'text-amber-700',
    bgColor: 'bg-amber-500/10',
    icon: '',
  },
  completed: {
    label: 'Completed',
    color: 'text-muted-foreground',
    bgColor: 'bg-muted',
    icon: '',
  },
  failed: {
    label: 'Failed',
    color: 'text-destructive',
    bgColor: 'bg-destructive/10',
    icon: '',
  },
};

export function CampaignStatusBadge({
  status,
  size = 'md',
}: CampaignStatusBadgeProps) {
  const config = statusConfig[status] || statusConfig.draft;

  const sizeClasses = size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-sm';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-medium ${config.color} ${config.bgColor} ${sizeClasses}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          status === 'active' ? 'bg-green-500 animate-pulse' :
          status === 'paused' ? 'bg-amber-500' :
          status === 'completed' ? 'bg-muted-foreground' :
          status === 'failed' ? 'bg-destructive' :
          'bg-muted-foreground'
        }`}
      />
      {config.label}
    </span>
  );
}

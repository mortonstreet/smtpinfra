'use client';

import { useState } from 'react';

interface WarmupReputationBadgeProps {
  percentage: number;
  showLabel?: boolean;
}

export function WarmupReputationBadge({ percentage, showLabel = true }: WarmupReputationBadgeProps) {
  let colorClass = 'bg-green-500/10 text-green-700';
  let label = 'Excellent';

  if (percentage < 60) {
    colorClass = 'bg-destructive/10 text-destructive';
    label = 'Poor';
  } else if (percentage < 80) {
    colorClass = 'bg-amber-500/10 text-amber-700';
    label = 'Fair';
  }

  return (
    <div className="flex items-center gap-2">
      <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${colorClass}`}>
        {percentage.toFixed(0)}%
      </span>
      {showLabel && <span className="text-xs text-muted-foreground">{label}</span>}
    </div>
  );
}

interface WarmupProgressBarProps {
  current: number;
  target: number;
  startDate?: string;
}

export function WarmupProgressBar({ current, target, startDate }: WarmupProgressBarProps) {
  const percentage = target > 0 ? (current / target) * 100 : 0;
  const [now] = useState(() => Date.now());
  const daysElapsed = startDate
    ? Math.floor((now - new Date(startDate).getTime()) / (1000 * 60 * 60 * 24))
    : 0;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-foreground">
          Day {daysElapsed > 0 ? daysElapsed : 0}
        </span>
        <span className="text-muted-foreground">
          {current}/{target} emails/day
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-gradient-to-r from-blue-400 to-green-500 transition-all"
          style={{ width: `${Math.min(percentage, 100)}%` }}
        />
      </div>
    </div>
  );
}

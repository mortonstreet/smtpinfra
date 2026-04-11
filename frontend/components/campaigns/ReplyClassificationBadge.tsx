'use client';

import { ReplyClassification } from '@shared/types/src';

interface ReplyClassificationBadgeProps {
  classification: ReplyClassification;
  showLabel?: boolean;
  size?: 'sm' | 'md';
}

export function ReplyClassificationBadge({
  classification,
  showLabel = true,
  size = 'md',
}: ReplyClassificationBadgeProps) {
  const config: Record<
    ReplyClassification,
    { label: string; bgColor: string; textColor: string; icon: string }
  > = {
    positive: {
      label: 'Positive',
      bgColor: 'bg-green-500/10',
      textColor: 'text-green-700',
      icon: '+',
    },
    negative: {
      label: 'Negative',
      bgColor: 'bg-destructive/10',
      textColor: 'text-destructive',
      icon: '-',
    },
    neutral: {
      label: 'Neutral',
      bgColor: 'bg-muted',
      textColor: 'text-foreground',
      icon: '~',
    },
    ooo: {
      label: 'OOO',
      bgColor: 'bg-blue-500/10',
      textColor: 'text-blue-700',
      icon: '!',
    },
  };

  const { label, bgColor, textColor, icon } = config[classification];

  const sizeClasses = size === 'sm' ? 'px-1.5 py-0.5 text-xs' : 'px-2 py-1 text-xs';

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full font-medium ${bgColor} ${textColor} ${sizeClasses}`}
    >
      {!showLabel && (
        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-current/20 text-[10px] font-bold">
          {icon}
        </span>
      )}
      {showLabel && label}
    </span>
  );
}

interface ReplyClassificationStatsProps {
  positive: number;
  negative: number;
  neutral: number;
  ooo: number;
  showCounts?: boolean;
}

export function ReplyClassificationStats({
  positive,
  negative,
  neutral,
  ooo,
  showCounts = true,
}: ReplyClassificationStatsProps) {
  const total = positive + negative + neutral + ooo;
  if (total === 0) return <span className="text-sm text-muted-foreground">No replies</span>;

  return (
    <div className="flex items-center gap-2">
      {positive > 0 && (
        <div className="flex items-center gap-1">
          <ReplyClassificationBadge classification="positive" showLabel={false} size="sm" />
          {showCounts && <span className="text-xs text-green-700">{positive}</span>}
        </div>
      )}
      {negative > 0 && (
        <div className="flex items-center gap-1">
          <ReplyClassificationBadge classification="negative" showLabel={false} size="sm" />
          {showCounts && <span className="text-xs text-red-700">{negative}</span>}
        </div>
      )}
      {neutral > 0 && (
        <div className="flex items-center gap-1">
          <ReplyClassificationBadge classification="neutral" showLabel={false} size="sm" />
          {showCounts && <span className="text-xs text-foreground">{neutral}</span>}
        </div>
      )}
      {ooo > 0 && (
        <div className="flex items-center gap-1">
          <ReplyClassificationBadge classification="ooo" showLabel={false} size="sm" />
          {showCounts && <span className="text-xs text-blue-700">{ooo}</span>}
        </div>
      )}
    </div>
  );
}

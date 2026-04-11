'use client';

interface DailyLimitBadgeProps {
  sent: number;
  limit: number;
  variant?: 'default' | 'compact';
}

export function DailyLimitBadge({ sent, limit, variant = 'default' }: DailyLimitBadgeProps) {
  const percentage = limit > 0 ? (sent / limit) * 100 : 0;

  let colorClass = 'text-green-600 bg-green-500/10';
  if (percentage >= 80) {
    colorClass = 'text-destructive bg-destructive/10';
  } else if (percentage >= 60) {
    colorClass = 'text-amber-600 bg-amber-500/10';
  }

  if (variant === 'compact') {
    return (
      <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${colorClass}`}>
        {sent}/{limit}
      </span>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <div className="flex-1">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium">{sent}/{limit}</span>
          <span className="text-muted-foreground">{percentage.toFixed(0)}%</span>
        </div>
        <div className="mt-1 h-1.5 w-16 overflow-hidden rounded-full bg-muted">
          <div
            className={`h-full rounded-full transition-all ${
              percentage >= 80 ? 'bg-red-500' : percentage >= 60 ? 'bg-amber-500' : 'bg-green-500'
            }`}
            style={{ width: `${Math.min(percentage, 100)}%` }}
          />
        </div>
      </div>
    </div>
  );
}

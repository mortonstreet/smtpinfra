"use client";

import { cn } from "@/lib/utils";

interface WarmupProgressBarProps {
  day: number;
  targetDays?: number;
  inboxRate?: number;
  showLabel?: boolean;
}

export function WarmupProgressBar({
  day,
  targetDays = 14,
  inboxRate,
  showLabel = true,
}: WarmupProgressBarProps) {
  const progress = Math.min(100, Math.round((day / targetDays) * 100));

  const getProgressColor = () => {
    if (progress >= 100) return "bg-green-500";
    if (progress >= 50) return "bg-neutral-500";
    return "bg-yellow-500";
  };

  const getStatusText = () => {
    if (progress >= 100) return "Ready";
    if (progress >= 75) return "Almost ready";
    if (progress >= 50) return "In progress";
    return "Early stage";
  };

  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-1">
        {showLabel && (
          <span className="text-xs text-muted-foreground">
            Day {day}/{targetDays}
          </span>
        )}
        {inboxRate !== undefined && (
          <span className="text-xs font-medium">{inboxRate}% inbox rate</span>
        )}
      </div>
      <div className="h-2 w-full rounded-full bg-gray-100 overflow-hidden">
        <div
          className={cn("h-full rounded-full transition-all duration-300", getProgressColor())}
          style={{ width: `${progress}%` }}
        />
      </div>
      {showLabel && (
        <span className="text-xs text-muted-foreground mt-1 block">
          {getStatusText()}
        </span>
      )}
    </div>
  );
}

export default WarmupProgressBar;

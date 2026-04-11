"use client";

import { cn } from "@/lib/utils";

interface ReputationScoreBadgeProps {
  score: number;
  size?: "sm" | "md" | "lg";
  showLabel?: boolean;
}

export function ReputationScoreBadge({
  score,
  size = "md",
  showLabel = false,
}: ReputationScoreBadgeProps) {
  const getScoreColor = (score: number) => {
    if (score >= 90) return "text-green-700 bg-green-500/10 border-green-500/20";
    if (score >= 75) return "text-muted-foreground bg-muted border-border";
    if (score >= 50) return "text-amber-700 bg-amber-500/10 border-amber-500/20";
    if (score >= 25) return "text-orange-700 bg-orange-500/10 border-orange-500/20";
    return "text-destructive bg-destructive/10 border-destructive/20";
  };

  const getScoreLabel = (score: number) => {
    if (score >= 90) return "Excellent";
    if (score >= 75) return "Good";
    if (score >= 50) return "Fair";
    if (score >= 25) return "Poor";
    return "Critical";
  };

  const sizeClasses = {
    sm: "text-xs px-2 py-0.5",
    md: "text-sm px-2.5 py-1",
    lg: "text-base px-3 py-1.5",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border font-medium",
        getScoreColor(score),
        sizeClasses[size]
      )}
    >
      <span>{score}/100</span>
      {showLabel && (
        <span className="hidden sm:inline">({getScoreLabel(score)})</span>
      )}
    </span>
  );
}

export default ReputationScoreBadge;

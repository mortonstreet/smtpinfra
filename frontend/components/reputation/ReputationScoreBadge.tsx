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
    if (score >= 90) return "text-green-600 bg-green-50 border-green-200";
    if (score >= 75) return "text-neutral-600 bg-neutral-50 border-neutral-200";
    if (score >= 50) return "text-yellow-600 bg-yellow-50 border-yellow-200";
    if (score >= 25) return "text-orange-600 bg-orange-50 border-orange-200";
    return "text-red-600 bg-red-50 border-red-200";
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

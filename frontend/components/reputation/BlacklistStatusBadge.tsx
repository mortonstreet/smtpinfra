"use client";

import { cn } from "@/lib/utils";

interface BlacklistStatusBadgeProps {
  listed: boolean;
  provider?: string;
  size?: "sm" | "md";
}

export function BlacklistStatusBadge({
  listed,
  provider,
  size = "md",
}: BlacklistStatusBadgeProps) {
  const sizeClasses = {
    sm: "text-xs",
    md: "text-sm",
  };

  if (listed) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 text-destructive",
          sizeClasses[size]
        )}
      >
        <span className="h-2 w-2 rounded-full bg-destructive" />
        <span>Listed{provider ? ` (${provider})` : ""}</span>
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-green-600",
        sizeClasses[size]
      )}
    >
      <span className="h-2 w-2 rounded-full bg-green-500" />
      <span>Clean</span>
    </span>
  );
}

export default BlacklistStatusBadge;

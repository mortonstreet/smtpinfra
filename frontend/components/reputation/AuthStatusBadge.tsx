"use client";

import { cn } from "@/lib/utils";

interface AuthStatusBadgeProps {
  valid: boolean;
  label: string;
  size?: "sm" | "md";
}

export function AuthStatusBadge({
  valid,
  label,
  size = "md",
}: AuthStatusBadgeProps) {
  const sizeClasses = {
    sm: "text-xs",
    md: "text-sm",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1",
        valid ? "text-green-600" : "text-red-600",
        sizeClasses[size]
      )}
    >
      {valid ? (
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
        </svg>
      ) : (
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      )}
      <span>{label}</span>
    </span>
  );
}

export default AuthStatusBadge;

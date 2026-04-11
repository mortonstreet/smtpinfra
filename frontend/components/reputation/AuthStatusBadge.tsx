"use client";

import { cn } from "@/lib/utils";

interface AuthStatusBadgeProps {
  valid?: boolean;
  unknown?: boolean;
  label: string;
  size?: "sm" | "md";
}

export function AuthStatusBadge({
  valid,
  unknown,
  label,
  size = "md",
}: AuthStatusBadgeProps) {
  const sizeClasses = {
    sm: "text-xs",
    md: "text-sm",
  };

  if (unknown) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 text-muted-foreground",
          sizeClasses[size]
        )}
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
        <span>{label}</span>
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1",
        valid ? "text-green-600" : "text-destructive",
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

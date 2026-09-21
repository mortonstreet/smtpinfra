"use client";

import { cn } from "@/lib/utils";

interface BlacklistStatusBadgeProps {
  /**
   * `null` means the lookup did not answer — not that the target is clean.
   *
   * This used to be a plain boolean, and the backend returned `false` when a
   * DNSBL timed out or refused the query. The badge then rendered a green
   * "Clean" on the strength of a DNS failure, which is the worst possible
   * default: the zone most likely to refuse is the one most heavily queried,
   * and a silent green there reports a burned IP as healthy.
   */
  listed: boolean | null;
  provider?: string;
  /** Why the lookup failed, when it did. Shown on hover. */
  errorReason?: string;
  size?: "sm" | "md";
}

export function BlacklistStatusBadge({
  listed,
  provider,
  errorReason,
  size = "md",
}: BlacklistStatusBadgeProps) {
  const sizeClasses = {
    sm: "text-xs",
    md: "text-sm",
  };

  if (listed === true) {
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

  // Unknown is deliberately not green. An unanswered lookup and a confirmed
  // clean result are different facts, and collapsing them is what let a
  // blacklisted IP read as healthy.
  if (listed === null) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 text-amber-600",
          sizeClasses[size]
        )}
        title={
          errorReason
            ? `The blocklist did not answer: ${errorReason}`
            : "The blocklist did not answer, so this is unknown rather than clean."
        }
      >
        <span className="h-2 w-2 rounded-full bg-amber-500" />
        <span>No answer</span>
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

"use client";

interface BounceTypeBadgeProps {
  type: string;
}

export function BounceTypeBadge({ type }: BounceTypeBadgeProps) {
  const isHard = type.toLowerCase() === "hard";

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
        isHard
          ? "bg-destructive/10 text-destructive border-destructive/20"
          : "bg-amber-500/10 text-amber-600 border-amber-500/20"
      }`}
    >
      {isHard ? "Hard Bounce" : "Soft Bounce"}
    </span>
  );
}

export default BounceTypeBadge;

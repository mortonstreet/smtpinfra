"use client";

interface LogLevelBadgeProps {
  level: string;
}

export function LogLevelBadge({ level }: LogLevelBadgeProps) {
  const getStyles = () => {
    switch (level.toLowerCase()) {
      case "error":
        return "bg-destructive/10 text-destructive border-destructive/20";
      case "warning":
      case "warn":
        return "bg-amber-500/10 text-amber-600 border-amber-500/20";
      case "info":
      default:
        return "bg-neutral-500/10 text-neutral-600 border-neutral-500/20";
    }
  };

  const getLabel = () => {
    switch (level.toLowerCase()) {
      case "error":
        return "Error";
      case "warning":
      case "warn":
        return "Warning";
      case "info":
      default:
        return "Info";
    }
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${getStyles()}`}
    >
      {getLabel()}
    </span>
  );
}

export default LogLevelBadge;

"use client";

interface LogTypeBadgeProps {
  type: string;
}

const TYPE_CONFIG: Record<string, { label: string; color: string }> = {
  email: { label: "Email", color: "bg-purple-500/10 text-purple-600 border-purple-500/20" },
  server: { label: "Server", color: "bg-cyan-500/10 text-cyan-600 border-cyan-500/20" },
  dns: { label: "DNS", color: "bg-green-500/10 text-green-600 border-green-500/20" },
  warmup: { label: "Warmup", color: "bg-orange-500/10 text-orange-600 border-orange-500/20" },
  campaign: { label: "Campaign", color: "bg-indigo-500/10 text-indigo-600 border-indigo-500/20" },
  system: { label: "System", color: "bg-gray-500/10 text-gray-600 border-gray-500/20" },
};

export function LogTypeBadge({ type }: LogTypeBadgeProps) {
  const config = TYPE_CONFIG[type.toLowerCase()] || {
    label: type,
    color: "bg-muted text-muted-foreground border-border",
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${config.color}`}
    >
      {config.label}
    </span>
  );
}

export default LogTypeBadge;

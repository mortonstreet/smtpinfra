"use client";

import { Check, X, AlertTriangle, Mail } from "lucide-react";

interface SendStatusBadgeProps {
  status: string;
}

const STATUS_CONFIG: Record<
  string,
  { label: string; icon: typeof Check; color: string }
> = {
  sent: {
    label: "Sent",
    icon: Check,
    color: "bg-green-500/10 text-green-600 border-green-500/20",
  },
  delivered: {
    label: "Delivered",
    icon: Mail,
    color: "bg-neutral-500/10 text-neutral-600 border-neutral-500/20",
  },
  failed: {
    label: "Failed",
    icon: X,
    color: "bg-destructive/10 text-destructive border-destructive/20",
  },
  bounced: {
    label: "Bounced",
    icon: AlertTriangle,
    color: "bg-amber-500/10 text-amber-600 border-amber-500/20",
  },
};

export function SendStatusBadge({ status }: SendStatusBadgeProps) {
  const config = STATUS_CONFIG[status.toLowerCase()] || {
    label: status,
    icon: Mail,
    color: "bg-muted text-muted-foreground border-border",
  };

  const Icon = config.icon;

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border ${config.color}`}
    >
      <Icon className="h-3 w-3" />
      {config.label}
    </span>
  );
}

export default SendStatusBadge;

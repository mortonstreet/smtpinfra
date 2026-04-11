'use client';

import { AlertTriangle, AlertCircle, Info, XCircle } from 'lucide-react';
import { InboxIssueSeverity } from '@shared/types/src';

interface MailboxIssueBadgeProps {
  type: string;
  severity: InboxIssueSeverity;
  message: string;
}

export function MailboxIssueBadge({ type, severity, message }: MailboxIssueBadgeProps) {
  const severityConfig: Record<InboxIssueSeverity, {
    icon: React.ReactNode;
    bgColor: string;
    textColor: string;
  }> = {
    info: {
      icon: <Info className="h-4 w-4" />,
      bgColor: 'bg-blue-500/10',
      textColor: 'text-blue-600',
    },
    warning: {
      icon: <AlertTriangle className="h-4 w-4" />,
      bgColor: 'bg-amber-500/10',
      textColor: 'text-amber-600',
    },
    error: {
      icon: <AlertCircle className="h-4 w-4" />,
      bgColor: 'bg-destructive/10',
      textColor: 'text-destructive',
    },
    critical: {
      icon: <XCircle className="h-4 w-4" />,
      bgColor: 'bg-destructive/10',
      textColor: 'text-destructive',
    },
  };

  const config = severityConfig[severity];

  return (
    <div className="group relative">
      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${config.bgColor} ${config.textColor}`}>
        {config.icon}
        <span className="hidden sm:inline">{type.replace(/_/g, ' ')}</span>
      </span>
      {/* Tooltip */}
      <div className="absolute bottom-full left-1/2 z-50 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-primary px-2 py-1 text-xs text-primary-foreground shadow-lg group-hover:block">
        {message}
        <div className="absolute left-1/2 top-full -translate-x-1/2 border-4 border-transparent border-t-primary" />
      </div>
    </div>
  );
}

interface MailboxIssueIndicatorProps {
  hasIssue: boolean;
  severity?: InboxIssueSeverity;
  tooltip?: string;
}

export function MailboxIssueIndicator({ hasIssue, severity = 'warning', tooltip }: MailboxIssueIndicatorProps) {
  if (!hasIssue) {
    return (
      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-green-500/10 text-green-600">
        <span className="h-2 w-2 rounded-full bg-current" />
      </span>
    );
  }

  const severityColors: Record<InboxIssueSeverity, string> = {
    info: 'text-blue-500',
    warning: 'text-amber-500',
    error: 'text-red-500',
    critical: 'text-destructive',
  };

  return (
    <div className="group relative">
      <AlertTriangle className={`h-5 w-5 ${severityColors[severity]}`} />
      {tooltip && (
        <div className="absolute bottom-full left-1/2 z-50 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-primary px-2 py-1 text-xs text-primary-foreground shadow-lg group-hover:block">
          {tooltip}
          <div className="absolute left-1/2 top-full -translate-x-1/2 border-4 border-transparent border-t-primary" />
        </div>
      )}
    </div>
  );
}

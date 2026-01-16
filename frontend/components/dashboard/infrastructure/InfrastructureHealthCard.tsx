'use client';

import { Card, CardContent, CardHeader, CardTitle, CardAction } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Server, Globe, Mail, AlertCircle, CheckCircle, AlertTriangle } from 'lucide-react';
import Link from 'next/link';
import type { InfrastructureHealth } from '@shared/types/src';

interface InfrastructureHealthCardProps {
  infrastructure: InfrastructureHealth;
}

function StatusIndicator({
  status,
  count,
  label,
}: {
  status: 'healthy' | 'warning' | 'error';
  count: number;
  label: string;
}) {
  const colors = {
    healthy: 'text-green-600',
    warning: 'text-yellow-600',
    error: 'text-red-600',
  };

  const icons = {
    healthy: <CheckCircle className="h-4 w-4" />,
    warning: <AlertTriangle className="h-4 w-4" />,
    error: <AlertCircle className="h-4 w-4" />,
  };

  return (
    <span className={`flex items-center gap-1.5 ${colors[status]}`}>
      {icons[status]}
      <span className="font-medium">{count}</span>
      <span className="text-muted-foreground">{label}</span>
    </span>
  );
}

export function InfrastructureHealthCard({ infrastructure }: InfrastructureHealthCardProps) {
  const { summary } = infrastructure;
  const serverIssues = summary.totalServers - summary.healthyServers;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Infrastructure Health</CardTitle>
        <CardAction>
          <Link href="/dashboard/servers">
            <Button variant="ghost" size="sm">
              View Details
            </Button>
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
          <div className="flex items-center gap-3">
            <Server className="h-5 w-5 text-muted-foreground" />
            <span className="font-medium">Servers</span>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <StatusIndicator status="healthy" count={summary.healthyServers} label="Connected" />
            {serverIssues > 0 && (
              <StatusIndicator status="error" count={serverIssues} label="Issues" />
            )}
          </div>
        </div>

        <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
          <div className="flex items-center gap-3">
            <Globe className="h-5 w-5 text-muted-foreground" />
            <span className="font-medium">IPs</span>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <StatusIndicator status="healthy" count={summary.cleanIps} label="Clean" />
            {summary.warningIps > 0 && (
              <StatusIndicator status="warning" count={summary.warningIps} label="Warning" />
            )}
            {summary.blacklistedIps > 0 && (
              <StatusIndicator status="error" count={summary.blacklistedIps} label="Listed" />
            )}
          </div>
        </div>

        <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
          <div className="flex items-center gap-3">
            <Mail className="h-5 w-5 text-muted-foreground" />
            <span className="font-medium">Inboxes</span>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <StatusIndicator status="healthy" count={summary.activeInboxes} label="Active" />
            {summary.warmingInboxes > 0 && (
              <StatusIndicator status="warning" count={summary.warmingInboxes} label="Warming" />
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

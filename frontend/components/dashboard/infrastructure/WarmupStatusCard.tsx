'use client';

import { Card, CardContent, CardHeader, CardTitle, CardAction } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import type { InboxHealthSummary } from '@shared/types/src';

interface WarmupStatusCardProps {
  inboxes: InboxHealthSummary[];
}

function WarmupProgressBar({ progress }: { progress?: number }) {
  const percentage = progress ?? 0;

  const getColor = () => {
    if (percentage >= 80) return 'bg-green-500';
    if (percentage >= 50) return 'bg-yellow-500';
    return 'bg-neutral-500';
  };

  const getLabel = () => {
    if (percentage >= 80) return 'Ready';
    if (percentage >= 50) return 'Good';
    return 'Early';
  };

  return (
    <div className="flex items-center gap-2">
      <div className="w-24 h-2 bg-muted rounded-full overflow-hidden">
        <div
          className={`h-full ${getColor()} transition-all`}
          style={{ width: `${percentage}%` }}
        />
      </div>
      <span className="text-xs text-muted-foreground w-12">{getLabel()}</span>
    </div>
  );
}

export function WarmupStatusCard({ inboxes }: WarmupStatusCardProps) {
  const warmingInboxes = inboxes.filter((i) => i.status === 'warming');
  const topInboxes = warmingInboxes.slice(0, 5);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Warmup Progress</CardTitle>
        <CardAction>
          <Link href="/dashboard/warmup">
            <Button variant="ghost" size="sm">
              View All
            </Button>
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent>
        {topInboxes.length === 0 ? (
          <div className="text-center py-4 text-muted-foreground text-sm">
            No inboxes currently warming up
          </div>
        ) : (
          <div className="space-y-3">
            {topInboxes.map((inbox) => (
              <div
                key={inbox.id}
                className="flex items-center justify-between text-sm"
              >
                <span className="truncate max-w-[150px]" title={inbox.email}>
                  {inbox.email}
                </span>
                <div className="flex items-center gap-4">
                  <span className="text-xs text-muted-foreground">
                    {inbox.warmupProgress?.toFixed(0) ?? 0}%
                  </span>
                  <WarmupProgressBar progress={inbox.warmupProgress} />
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

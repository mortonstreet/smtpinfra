'use client';

import Link from 'next/link';
import { format } from 'date-fns';
import {
  User,
  Building2,
  Mail,
  Phone,
  Globe,
  MapPin,
  Calendar,
  Activity,
  ExternalLink,
  Tag,
  MessageSquare,
  MousePointer,
  Eye,
  Send,
  Ban,
  XCircle,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Separator } from '@/components/ui/separator';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useLeadWithActivity } from '@/hooks/api/useLists';
import type { LeadStatus, LeadActivityResponse } from '@shared/types/src';

interface LeadContextSidebarProps {
  leadId: string | null | undefined;
  threadContactEmail?: string;
}

const STATUS_COLORS: Record<LeadStatus, string> = {
  new: 'bg-muted-foreground',
  contacted: 'bg-primary',
  opened: 'bg-yellow-500',
  clicked: 'bg-orange-500',
  replied: 'bg-green-500',
  bounced: 'bg-red-500',
  unsubscribed: 'bg-purple-500',
  blocked: 'bg-black',
};

const STATUS_LABELS: Record<LeadStatus, string> = {
  new: 'New',
  contacted: 'Contacted',
  opened: 'Opened',
  clicked: 'Clicked',
  replied: 'Replied',
  bounced: 'Bounced',
  unsubscribed: 'Unsubscribed',
  blocked: 'Blocked',
};

const ACTIVITY_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  sent: Send,
  opened: Eye,
  clicked: MousePointer,
  replied: MessageSquare,
  bounced: XCircle,
  unsubscribed: Ban,
};

function ActivityItem({ activity }: { activity: LeadActivityResponse }) {
  const Icon = ACTIVITY_ICONS[activity.type] || Activity;
  const metadata = activity.metadata as Record<string, string | undefined>;

  return (
    <div className="flex items-start gap-2 py-2">
      <div className="mt-0.5">
        <Icon className="h-4 w-4 text-muted-foreground" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm capitalize">{activity.type}</p>
        {metadata?.campaignName && (
          <p className="text-xs text-muted-foreground truncate">
            {metadata.campaignName}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          {format(new Date(activity.createdAt), 'MMM d, h:mm a')}
        </p>
      </div>
    </div>
  );
}

export function LeadContextSidebar({
  leadId,
  threadContactEmail,
}: LeadContextSidebarProps) {
  const { data, isLoading, error } = useLeadWithActivity(leadId ?? undefined);

  if (!leadId) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <User className="h-4 w-4" />
            Lead Context
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            {threadContactEmail ? (
              <>No lead record found for {threadContactEmail}</>
            ) : (
              <>Select a thread to view lead information</>
            )}
          </p>
        </CardContent>
      </Card>
    );
  }

  if (isLoading) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <User className="h-4 w-4" />
            Lead Context
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-20 w-full" />
        </CardContent>
      </Card>
    );
  }

  if (error || !data) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <User className="h-4 w-4" />
            Lead Context
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-destructive">
            Failed to load lead information
          </p>
        </CardContent>
      </Card>
    );
  }

  const { lead, activities } = data;
  const fullName = [lead.firstName, lead.lastName].filter(Boolean).join(' ');

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <User className="h-4 w-4" />
            Lead Context
          </CardTitle>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Link href={`/dashboard/lists/leads/${lead.id}`}>
                  <Button variant="ghost" size="icon" className="h-6 w-6">
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Button>
                </Link>
              </TooltipTrigger>
              <TooltipContent>View full lead profile</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Contact Info */}
        <div className="space-y-2">
          {fullName && (
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-muted-foreground flex-shrink-0" />
              <span className="text-sm font-medium truncate">{fullName}</span>
            </div>
          )}
          {lead.company && (
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-muted-foreground flex-shrink-0" />
              <span className="text-sm truncate">{lead.company}</span>
            </div>
          )}
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-muted-foreground flex-shrink-0" />
            <span className="text-sm truncate">{lead.email}</span>
          </div>
          {lead.phone && (
            <div className="flex items-center gap-2">
              <Phone className="h-4 w-4 text-muted-foreground flex-shrink-0" />
              <span className="text-sm">{lead.phone}</span>
            </div>
          )}
          {lead.website && (
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-muted-foreground flex-shrink-0" />
              <a
                href={lead.website.startsWith('http') ? lead.website : `https://${lead.website}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm text-primary hover:underline truncate"
              >
                {lead.website}
              </a>
            </div>
          )}
          {lead.location && (
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-muted-foreground flex-shrink-0" />
              <span className="text-sm truncate">{lead.location}</span>
            </div>
          )}
        </div>

        <Separator />

        {/* Status & Tags */}
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Status:</span>
            <Badge
              variant="secondary"
              className={`${STATUS_COLORS[lead.status]} text-white text-xs`}
            >
              {STATUS_LABELS[lead.status]}
            </Badge>
          </div>

          {lead.tags && lead.tags.length > 0 && (
            <div className="flex items-start gap-2">
              <Tag className="h-4 w-4 text-muted-foreground flex-shrink-0 mt-0.5" />
              <div className="flex flex-wrap gap-1">
                {lead.tags.map((tag) => (
                  <Badge key={tag} variant="outline" className="text-xs">
                    {tag}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-muted-foreground flex-shrink-0" />
            <span className="text-xs text-muted-foreground">
              Added {format(new Date(lead.createdAt), 'MMM d, yyyy')}
            </span>
          </div>
        </div>

        {/* Activity Timeline */}
        {activities && activities.length > 0 && (
          <>
            <Separator />
            <div>
              <h4 className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1">
                <Activity className="h-3.5 w-3.5" />
                Recent Activity
              </h4>
              <div className="divide-y">
                {activities.slice(0, 5).map((activity) => (
                  <ActivityItem key={activity.id} activity={activity} />
                ))}
              </div>
              {activities.length > 5 && (
                <Link
                  href={`/dashboard/lists/leads/${lead.id}`}
                  className="text-xs text-primary hover:underline mt-2 block"
                >
                  View all {activities.length} activities
                </Link>
              )}
            </div>
          </>
        )}

        {/* Custom Fields */}
        {lead.customFields && Object.keys(lead.customFields).length > 0 && (
          <>
            <Separator />
            <div>
              <h4 className="text-xs font-medium text-muted-foreground mb-2">
                Custom Fields
              </h4>
              <div className="space-y-1">
                {Object.entries(lead.customFields).map(([key, value]) => (
                  <div key={key} className="flex justify-between text-sm">
                    <span className="text-muted-foreground capitalize">
                      {key.replace(/_/g, ' ')}:
                    </span>
                    <span className="truncate ml-2">{value}</span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

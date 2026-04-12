'use client';

import { useState } from 'react';
import DOMPurify from 'dompurify';
import { format } from 'date-fns';
import Link from 'next/link';
import {
  ArrowLeft,
  Star,
  Info,
  Copy,
  DollarSign,
  ListTodo,
  StickyNote,
  UserPlus,
  MoreHorizontal,
  Clock,
  Download,
  ChevronDown,
  Mail,
  MailOpen,
  Eye,
  MousePointer,
  Reply,
  ArrowRight,
  CheckCircle2,
  Send,
  ExternalLink,
  Flag,
  Archive,
  Trash2,
  ShieldBan,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { useUpdateThread, useUpdateEmail } from '@/hooks/api/useUnibox';
import { useUpdateLead } from '@/hooks/api/useLists';
import { ReplyComposer } from './ReplyComposer';
import { SnoozeModal } from './SnoozeModal';
import type { ThreadWithEmails, DBInboundEmail, LeadStatus } from '@shared/types/src';

interface ThreadDetailProps {
  thread: ThreadWithEmails;
  loading: boolean;
  organizationId: string;
  onBack: () => void;
}

type LeadStatusDisplay = LeadStatus;

const STATUS_OPTIONS: { value: LeadStatusDisplay; label: string; color: string }[] = [
  { value: 'new', label: 'New', color: 'bg-muted-foreground' },
  { value: 'contacted', label: 'Contacted', color: 'bg-blue-500' },
  { value: 'opened', label: 'Opened', color: 'bg-yellow-500' },
  { value: 'clicked', label: 'Clicked', color: 'bg-orange-500' },
  { value: 'replied', label: 'Replied', color: 'bg-green-500' },
  { value: 'bounced', label: 'Bounced', color: 'bg-red-500' },
  { value: 'unsubscribed', label: 'Unsubscribed', color: 'bg-purple-500' },
  { value: 'blocked', label: 'Blocked', color: 'bg-black' },
];

export function ThreadDetail({
  thread,
  loading,
  organizationId,
  onBack,
}: ThreadDetailProps) {
  const [showReplyComposer, setShowReplyComposer] = useState(false);
  const [activityFilter, setActivityFilter] = useState('all');
  const [showSnoozeModal, setShowSnoozeModal] = useState(false);
  const [leadStatuses, setLeadStatuses] = useState<
    Record<string, LeadStatusDisplay>
  >({});
  const updateThread = useUpdateThread(organizationId);
  const updateEmail = useUpdateEmail(organizationId);
  const updateLead = useUpdateLead(thread.leadId ?? '');
  const leadStatus = leadStatuses[thread.id] ?? 'new';

  const handleToggleStar = () => {
    updateThread.mutate({
      threadId: thread.id,
      isStarred: !thread.isStarred,
    });
  };

  const handleToggleImportant = () => {
    updateThread.mutate(
      { threadId: thread.id, isImportant: !(thread as ThreadWithEmails & { isImportant?: boolean }).isImportant },
      { onSuccess: () => toast.success('Thread updated') },
    );
  };

  const handleArchive = () => {
    updateThread.mutate(
      { threadId: thread.id, isArchived: true },
      { onSuccess: () => { toast.success('Archived'); } },
    );
  };

  const handleDelete = () => {
    updateThread.mutate(
      { threadId: thread.id, isArchived: true },
      { onSuccess: () => { toast.success('Conversation removed'); } },
    );
  };

  const handleSnooze = (until: Date) => {
    updateThread.mutate(
      {
        threadId: thread.id,
        isSnoozed: true,
        snoozeUntil: until.toISOString(),
      },
      { onSuccess: () => { setShowSnoozeModal(false); toast.success(`Snoozed until ${format(until, 'MMM d, h:mm a')}`); } },
    );
  };

  const handleLeadStatusChange = (status: LeadStatusDisplay) => {
    setLeadStatuses((current) => ({
      ...current,
      [thread.id]: status,
    }));
    if (thread.leadId) {
      updateLead.mutate(
        { status },
        { onError: () => toast.error('Failed to update lead status') },
      );
    }
  };

  const handleCopyEmail = () => {
    navigator.clipboard.writeText(thread.contactEmail);
  };

  const handleMarkEmailRead = (emailId: string, isRead: boolean) => {
    updateEmail.mutate({
      emailId,
      isRead,
    });
  };

  if (loading) {
    return (
      <div className="flex h-full flex-col bg-card">
        <div className="border-b px-4 py-3">
          <Skeleton className="h-8 w-full" />
        </div>
        <div className="flex-1 p-4 space-y-4">
          <Skeleton className="h-12 w-3/4" />
          <Skeleton className="h-32" />
          <Skeleton className="h-48" />
        </div>
      </div>
    );
  }

  // Get campaign name from thread
  const campaignName = (thread as ThreadWithEmails & { campaignName?: string }).campaignName || 'Campaign';
  const statusConfig = STATUS_OPTIONS.find(s => s.value === leadStatus) || STATUS_OPTIONS[0];

  return (
    <div className="flex h-full w-full min-w-0 flex-col bg-card overflow-hidden">
      {/* Top Action Toolbar */}
      <div className="flex items-center justify-between border-b px-4 py-2 bg-muted/50">
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-foreground gap-1.5"
            onClick={onBack}
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-foreground gap-1.5"
          >
            <DollarSign className="h-4 w-4" />
            <span className="hidden sm:inline">Deal</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-foreground gap-1.5"
          >
            <ListTodo className="h-4 w-4" />
            <span className="hidden sm:inline">Task</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-foreground gap-1.5"
          >
            <StickyNote className="h-4 w-4" />
            <span className="hidden sm:inline">Notes</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-foreground gap-1.5"
          >
            <UserPlus className="h-4 w-4" />
            <span className="hidden sm:inline">Push Lead To</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground gap-1.5">
                <MoreHorizontal className="h-4 w-4" />
                <span className="hidden sm:inline">More</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={handleToggleImportant}>
                <Flag className="mr-2 h-4 w-4" />
                {(thread as ThreadWithEmails & { isImportant?: boolean }).isImportant ? 'Unmark important' : 'Mark as important'}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleArchive}>
                <Archive className="mr-2 h-4 w-4" />
                Archive
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-red-600" onClick={handleDelete}>
                <Trash2 className="mr-2 h-4 w-4" />
                Delete conversation
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground"
            onClick={() => setShowSnoozeModal(true)}
            title="Snooze"
          >
            <Clock className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground">
            <Download className="h-4 w-4" />
          </Button>
          <Select defaultValue="unassigned">
            <SelectTrigger className="h-8 w-32 text-xs">
              <SelectValue placeholder="Assign to" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="unassigned">Assign to</SelectItem>
              <SelectItem value="me">Assign to me</SelectItem>
              <SelectItem value="team">Assign to team</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Campaign Breadcrumb & Filters */}
      <div className="flex items-center justify-between border-b px-4 py-3">
        <div className="flex items-center gap-2 text-sm">
          <Mail className="h-4 w-4 text-muted-foreground" />
          <Link href="#" className="text-violet-600 hover:underline font-medium">
            {campaignName}
          </Link>
          <span className="text-muted-foreground">•</span>
          <Link href="#" className="text-violet-600 hover:underline flex items-center gap-1">
            <ArrowRight className="h-3 w-3" />
            Push to Subsequence
          </Link>
        </div>
        <div className="flex items-center gap-3">
          <Select value={activityFilter} onValueChange={setActivityFilter}>
            <SelectTrigger className="h-8 w-36 text-xs">
              <SelectValue placeholder="All Activities" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Activities</SelectItem>
              <SelectItem value="emails">Emails only</SelectItem>
              <SelectItem value="opens">Opens only</SelectItem>
              <SelectItem value="clicks">Clicks only</SelectItem>
              <SelectItem value="replies">Replies only</SelectItem>
            </SelectContent>
          </Select>
          <Select value={leadStatus} onValueChange={(v) => handleLeadStatusChange(v as LeadStatus)}>
            <SelectTrigger className="h-8 w-36 text-xs">
              <SelectValue placeholder="Mark lead as" />
            </SelectTrigger>
            <SelectContent>
              {STATUS_OPTIONS.map((status) => (
                <SelectItem key={status.value} value={status.value}>
                  {status.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Lead Header */}
      <div className="flex items-center justify-between border-b px-4 py-4">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-semibold text-foreground">
            {thread.contactName || thread.contactEmail.split('@')[0]}
          </h2>
          <Button
            variant="ghost"
            size="icon"
            className={cn('h-7 w-7', thread.isStarred && 'text-yellow-500')}
            onClick={handleToggleStar}
          >
            <Star className={cn('h-4 w-4', thread.isStarred && 'fill-current')} />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground">
            <Info className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground"
            onClick={handleCopyEmail}
          >
            <Copy className="h-4 w-4" />
          </Button>
          <Badge className={cn('ml-2 text-white text-xs', statusConfig.color)}>
            <CheckCircle2 className="h-3 w-3 mr-1" />
            {statusConfig.label}
          </Badge>
        </div>
      </div>

      {/* Promotional Banner (Optional - can be removed) */}
      <div className="border-b bg-gradient-to-r from-violet-600 to-violet-700 px-4 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/20">
              <Star className="h-5 w-5 text-white" />
            </div>
            <div>
              <h3 className="font-semibold text-white">Reply Agent by SmartAgents</h3>
              <p className="text-sm text-violet-200">
                Let agent draft your replies while you focus on closing deals.
              </p>
            </div>
          </div>
          <Button variant="secondary" size="sm" className="bg-white text-violet-700 hover:bg-muted">
            Learn More
          </Button>
        </div>
      </div>

      {/* Activity Timeline */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden">
        <div className="divide-y">
          {thread.emails.map((email, index) => (
            <ActivityItem
              key={email.id}
              email={email}
              contactEmail={thread.contactEmail}
              campaignName={campaignName}
              sequenceStep={index + 1}
              onMarkRead={(isRead) => handleMarkEmailRead(email.id, isRead)}
              onReply={() => setShowReplyComposer(true)}
            />
          ))}
        </div>
      </div>

      {/* Reply Section */}
      {showReplyComposer ? (
        <ReplyComposer
          organizationId={organizationId}
          threadId={thread.id}
          inboxId={thread.emails[thread.emails.length - 1]?.inboxId ?? ''}
          toAddress={thread.contactEmail}
          lastEmail={thread.emails[thread.emails.length - 1]}
          onClose={() => setShowReplyComposer(false)}
        />
      ) : (
        <div className="border-t p-4 bg-muted/50">
          <Button
            onClick={() => setShowReplyComposer(true)}
            className="w-full bg-violet-600 hover:bg-violet-700"
          >
            <Reply className="mr-2 h-4 w-4" />
            Reply
          </Button>
        </div>
      )}

      <SnoozeModal
        isOpen={showSnoozeModal}
        onClose={() => setShowSnoozeModal(false)}
        onSnooze={handleSnooze}
      />
    </div>
  );
}

interface ActivityItemProps {
  email: DBInboundEmail;
  contactEmail: string;
  campaignName: string;
  sequenceStep: number;
  onMarkRead: (isRead: boolean) => void;
  onReply: () => void;
}

function normalizeEmailAddress(value: string): string {
  return (
    value.match(/<([^>]+)>/)?.[1] ??
    value.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ??
    value
  )
    .trim()
    .toLowerCase();
}

function ActivityItem({ email, contactEmail, campaignName, sequenceStep, onMarkRead, onReply }: ActivityItemProps) {
  const [expanded, setExpanded] = useState(false);
  const formattedDate = format(new Date(email.receivedAt), "MMM d, yyyy, h:mm a 'EST'");
  const isReply = normalizeEmailAddress(email.fromAddress) === normalizeEmailAddress(contactEmail);

  return (
    <div className="py-4 px-4 min-w-0 overflow-hidden">
      {/* Activity Header */}
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-green-100">
            {isReply ? (
              <Reply className="h-4 w-4 text-green-600" />
            ) : (
              <Send className="h-4 w-4 text-blue-600" />
            )}
          </div>
          <div>
            <p className="text-sm text-foreground">
              {isReply ? 'Replied to' : 'Sent via'}{' '}
              <Link href="#" className="text-violet-600 hover:underline font-medium">
                {campaignName}
              </Link>{' '}
              <span className="text-muted-foreground">(Email Sequence: {sequenceStep})</span>{' '}
              on {formattedDate}
            </p>
          </div>
        </div>
        {isReply && (
          <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground">
            Ignore Reply
          </Button>
        )}
      </div>

      {/* Email Card */}
      <div className="ml-10 rounded-lg border bg-card overflow-hidden min-w-0">
        <button
          onClick={() => {
            setExpanded(!expanded);
            if (!email.isRead) {
              onMarkRead(true);
            }
          }}
          className="w-full text-left"
        >
          {/* Subject */}
          <div className="px-4 py-3 border-b">
            <h4 className="font-medium text-foreground">{email.subject || '(No Subject)'}</h4>
          </div>

          {/* From/To */}
          <div className="px-4 py-3 space-y-2">
            <div className="flex items-center gap-2 text-sm min-w-0">
              <Mail className="h-4 w-4 text-muted-foreground flex-shrink-0" />
              <span className="font-medium text-foreground truncate flex-shrink-0 max-w-[8rem]">
                {email.fromAddress.match(/^(.+?)\s*</)?.[1]?.trim() || email.fromAddress.split('@')[0]}
              </span>
              <span className="text-muted-foreground truncate">{email.fromAddress.match(/<([^>]+)>/)?.[1] ?? email.fromAddress}</span>
            </div>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <ArrowRight className="h-4 w-4 text-muted-foreground flex-shrink-0" />
              <span className="text-muted-foreground truncate">To: {email.toAddress}</span>
            </div>
          </div>

          {/* Preview */}
          {!expanded && (
            <div className="px-4 py-3 border-t">
              <p className="text-sm text-muted-foreground line-clamp-2 break-words overflow-hidden">
                {email.bodyPreview || email.bodyText?.slice(0, 200)}
              </p>
            </div>
          )}
        </button>

        {/* Expanded Body */}
        {expanded && (
          <div className="px-4 py-4 border-t">
            <div
              className="prose prose-sm max-w-none text-foreground break-words overflow-hidden"
              dangerouslySetInnerHTML={{
                __html: DOMPurify.sanitize(
                  email.bodyHtml || email.bodyText?.replace(/\n/g, '<br />') || '',
                  { ALLOWED_TAGS: ['p','br','b','strong','i','em','u','ul','ol','li','a','blockquote','pre','code','span','div','h1','h2','h3','h4','h5','h6'], ALLOWED_ATTR: ['href','target','class'] }
                ),
              }}
            />
          </div>
        )}

        {/* Expand/Collapse Indicator */}
        <div className="flex justify-center py-2 border-t">
          <button
            onClick={() => setExpanded(!expanded)}
            className="text-muted-foreground hover:text-muted-foreground"
          >
            <ChevronDown className={cn('h-5 w-5 transition-transform', expanded && 'rotate-180')} />
          </button>
        </div>

        {/* Reply Actions */}
        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t bg-muted/50 rounded-b-lg">
          <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" onClick={onReply} title="Reply">
            <Reply className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground">
            <ArrowRight className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground">
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}

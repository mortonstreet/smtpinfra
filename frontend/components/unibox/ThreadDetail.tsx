'use client'

import { useState } from 'react'
import DOMPurify from 'dompurify'
import { format } from 'date-fns'
import {
  ArrowLeft,
  Star,
  Info,
  Copy,
  MoreHorizontal,
  Clock,
  ChevronDown,
  Mail,
  Reply,
  ArrowRight,
  Send,
  Flag,
  Archive,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { useUpdateThread, useUpdateEmail } from '@/hooks/api/useUnibox'
import { ReplyComposer } from './ReplyComposer'
import { SnoozeModal } from './SnoozeModal'
import type { ThreadWithEmails, DBInboundEmail } from '@shared/types/src'

interface ThreadDetailProps {
  thread: ThreadWithEmails
  loading: boolean
  organizationId: string
  onBack: () => void
}

export function ThreadDetail({
  thread,
  loading,
  organizationId,
  onBack,
}: ThreadDetailProps) {
  const [showReplyComposer, setShowReplyComposer] = useState(false)
  const [showSnoozeModal, setShowSnoozeModal] = useState(false)
  const updateThread = useUpdateThread(organizationId)
  const updateEmail = useUpdateEmail(organizationId)

  const handleToggleStar = () => {
    updateThread.mutate({
      threadId: thread.id,
      isStarred: !thread.isStarred,
    })
  }

  const handleToggleImportant = () => {
    updateThread.mutate(
      {
        threadId: thread.id,
        isImportant: !(thread as ThreadWithEmails & { isImportant?: boolean })
          .isImportant,
      },
      { onSuccess: () => toast.success('Thread updated') },
    )
  }

  const handleArchive = () => {
    updateThread.mutate(
      { threadId: thread.id, isArchived: true },
      {
        onSuccess: () => {
          toast.success('Archived')
        },
      },
    )
  }

  const handleDelete = () => {
    updateThread.mutate(
      { threadId: thread.id, isArchived: true },
      {
        onSuccess: () => {
          toast.success('Conversation removed')
        },
      },
    )
  }

  const handleSnooze = (until: Date) => {
    updateThread.mutate(
      {
        threadId: thread.id,
        isSnoozed: true,
        snoozeUntil: until.toISOString(),
      },
      {
        onSuccess: () => {
          setShowSnoozeModal(false)
          toast.success(`Snoozed until ${format(until, 'MMM d, h:mm a')}`)
        },
      },
    )
  }

  const handleCopyEmail = () => {
    navigator.clipboard.writeText(thread.contactEmail)
  }

  const handleMarkEmailRead = (emailId: string, isRead: boolean) => {
    updateEmail.mutate({
      emailId,
      isRead,
    })
  }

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
    )
  }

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
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground hover:text-foreground gap-1.5"
              >
                <MoreHorizontal className="h-4 w-4" />
                <span className="hidden sm:inline">More</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={handleToggleImportant}>
                <Flag className="mr-2 h-4 w-4" />
                {(thread as ThreadWithEmails & { isImportant?: boolean })
                  .isImportant
                  ? 'Unmark important'
                  : 'Mark as important'}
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
        </div>
      </div>

      {/* Contact Header */}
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
            <Star
              className={cn('h-4 w-4', thread.isStarred && 'fill-current')}
            />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground"
          >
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
        </div>
      </div>

      {thread.emailsTruncated && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-800">
          Showing latest {thread.emailsLoaded ?? thread.emails.length} of{' '}
          {thread.emailsTotal ?? thread.emailCount} messages.
        </div>
      )}

      {/* Activity Timeline */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden">
        <div className="divide-y">
          {thread.emails.map((email) => (
            <ActivityItem
              key={email.id}
              email={email}
              contactEmail={thread.contactEmail}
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
          <Button onClick={() => setShowReplyComposer(true)} className="w-full">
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
  )
}

interface ActivityItemProps {
  email: DBInboundEmail
  contactEmail: string
  onMarkRead: (isRead: boolean) => void
  onReply: () => void
}

function normalizeEmailAddress(value: string): string {
  return (
    value.match(/<([^>]+)>/)?.[1] ??
    value.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ??
    value
  )
    .trim()
    .toLowerCase()
}

function ActivityItem({
  email,
  contactEmail,
  onMarkRead,
  onReply,
}: ActivityItemProps) {
  const [expanded, setExpanded] = useState(false)
  const formattedDate = format(
    new Date(email.receivedAt),
    "MMM d, yyyy, h:mm a 'EST'",
  )
  const isReply =
    normalizeEmailAddress(email.fromAddress) ===
    normalizeEmailAddress(contactEmail)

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
              {isReply ? 'Received' : 'Sent'} on {formattedDate}
            </p>
          </div>
        </div>
      </div>

      {/* Email Card */}
      <div className="ml-10 rounded-lg border bg-card overflow-hidden min-w-0">
        <button
          onClick={() => {
            setExpanded(!expanded)
            if (!email.isRead) {
              onMarkRead(true)
            }
          }}
          className="w-full text-left"
        >
          {/* Subject */}
          <div className="px-4 py-3 border-b">
            <h4 className="font-medium text-foreground">
              {email.subject || '(No Subject)'}
            </h4>
          </div>

          {/* From/To */}
          <div className="px-4 py-3 space-y-2">
            <div className="flex items-center gap-2 text-sm min-w-0">
              <Mail className="h-4 w-4 text-muted-foreground flex-shrink-0" />
              <span className="font-medium text-foreground truncate flex-shrink-0 max-w-[8rem]">
                {email.fromAddress.match(/^(.+?)\s*</)?.[1]?.trim() ||
                  email.fromAddress.split('@')[0]}
              </span>
              <span className="text-muted-foreground truncate">
                {email.fromAddress.match(/<([^>]+)>/)?.[1] ?? email.fromAddress}
              </span>
            </div>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <ArrowRight className="h-4 w-4 text-muted-foreground flex-shrink-0" />
              <span className="text-muted-foreground truncate">
                To: {email.toAddress}
              </span>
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
                  email.bodyHtml ||
                    email.bodyText?.replace(/\n/g, '<br />') ||
                    '',
                  {
                    ALLOWED_TAGS: [
                      'p',
                      'br',
                      'b',
                      'strong',
                      'i',
                      'em',
                      'u',
                      'ul',
                      'ol',
                      'li',
                      'a',
                      'blockquote',
                      'pre',
                      'code',
                      'span',
                      'div',
                      'h1',
                      'h2',
                      'h3',
                      'h4',
                      'h5',
                      'h6',
                    ],
                    ALLOWED_ATTR: ['href', 'target', 'class'],
                  },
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
            <ChevronDown
              className={cn(
                'h-5 w-5 transition-transform',
                expanded && 'rotate-180',
              )}
            />
          </button>
        </div>

        {/* Reply Actions */}
        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t bg-muted/50 rounded-b-lg">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground"
            onClick={onReply}
            title="Reply"
          >
            <Reply className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground"
          >
            <ArrowRight className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground"
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  )
}

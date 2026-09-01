'use client'

import { useState, useCallback, useEffect } from 'react'
import { useActiveOrganization } from '@/hooks/useActiveOrganization'
import { UniboxSidebar } from '@/components/unibox/UniboxSidebar'
import { ThreadList } from '@/components/unibox/ThreadList'
import { ThreadDetail } from '@/components/unibox/ThreadDetail'
import { useThreads, useThread, useUniboxStats } from '@/hooks/api/useUnibox'
import { useUniboxPusher } from '@/hooks/useUniboxPusher'
import type { UniboxView, NewEmailPayload } from '@shared/types/src'

const VIEW_TITLES: Record<UniboxView, string> = {
  all: 'All',
  inbox: 'Inbox',
  replies: 'Unread Replies',
  drafts: 'Drafts',
  sent: 'Sent',
  starred: 'Starred',
  archived: 'Archived',
  important: 'Important',
  snoozed: 'Snoozed',
  reminders: 'Reminders',
  scheduled: 'Scheduled',
  untracked: 'Untracked Replies',
}

function useDebouncedValue<T>(value: T, delayMs: number) {
  const [debouncedValue, setDebouncedValue] = useState(value)

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setDebouncedValue(value)
    }, delayMs)

    return () => window.clearTimeout(timeoutId)
  }, [value, delayMs])

  return debouncedValue
}

export default function UniboxPage() {
  const { activeOrganization } = useActiveOrganization()
  const organizationId = activeOrganization?.id ?? ''

  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null)
  const [view, setView] = useState<UniboxView>('inbox')
  const [searchQuery, setSearchQuery] = useState('')
  const [page, setPage] = useState(1)
  const debouncedSearchQuery = useDebouncedValue(searchQuery, 250).trim()

  // Handle new email notification - select the thread
  const handleNewEmail = useCallback((payload: NewEmailPayload) => {
    setSelectedThreadId(payload.threadId)
  }, [])

  // Real-time notifications via Pusher
  useUniboxPusher({
    organizationId,
    onNewEmail: handleNewEmail,
  })

  const {
    data: threadsData,
    isLoading: threadsLoading,
    error: threadsError,
    refetch: refetchThreads,
  } = useThreads({
    organizationId,
    view,
    search: debouncedSearchQuery || undefined,
    page,
    limit: 20,
  })

  const { data: threadData, isLoading: threadLoading } = useThread(
    organizationId,
    selectedThreadId ?? '',
  )

  const { data: statsData } = useUniboxStats(organizationId)

  const handleSelectThread = (threadId: string) => {
    setSelectedThreadId(threadId)
  }

  const handleBackToList = () => {
    setSelectedThreadId(null)
  }

  const handleViewChange = (newView: UniboxView) => {
    setView(newView)
    setPage(1)
    setSelectedThreadId(null)
  }

  const handleSearchChange = (query: string) => {
    setSearchQuery(query)
    setPage(1)
    setSelectedThreadId(null)
  }

  if (!organizationId) {
    return (
      <div className="flex h-full items-center justify-center">
        <p className="text-muted-foreground">Please select an organization</p>
      </div>
    )
  }

  return (
    <div className="flex h-[calc(100vh-4rem)] bg-muted">
      {/* Left Sidebar - Category Navigation */}
      <div className={`hidden lg:block ${selectedThreadId ? '' : ''}`}>
        <UniboxSidebar
          selectedView={view}
          onViewChange={handleViewChange}
          stats={statsData}
        />
      </div>

      {/* Middle Panel - Thread List */}
      <div
        className={`flex-shrink-0 ${selectedThreadId ? 'hidden md:block' : 'block'}`}
      >
        <ThreadList
          threads={threadsData?.data ?? []}
          loading={threadsLoading}
          error={threadsError?.message}
          selectedThreadId={selectedThreadId}
          onSelectThread={handleSelectThread}
          pagination={threadsData?.pagination}
          onPageChange={setPage}
          searchQuery={searchQuery}
          onSearchChange={handleSearchChange}
          onRefresh={() => refetchThreads()}
          viewTitle={VIEW_TITLES[view]}
        />
      </div>

      {/* Right Panel - Thread Detail */}
      <div
        className={`flex-1 min-w-0 ${!selectedThreadId ? 'hidden md:flex' : 'flex'}`}
      >
        {selectedThreadId && threadData ? (
          <ThreadDetail
            thread={threadData}
            loading={threadLoading}
            organizationId={organizationId}
            onBack={handleBackToList}
          />
        ) : (
          <div className="flex-1 flex items-center justify-center bg-card">
            <div className="text-center">
              <div className="mx-auto h-16 w-16 rounded-full bg-muted flex items-center justify-center mb-4">
                <svg
                  className="h-8 w-8 text-muted-foreground"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                  />
                </svg>
              </div>
              <p className="text-foreground font-medium">
                Select a conversation
              </p>
              <p className="text-sm text-muted-foreground mt-1">
                Choose a conversation from the list to view details
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

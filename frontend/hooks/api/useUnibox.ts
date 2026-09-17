'use client'

import {
  keepPreviousData,
  useQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'
import { get, post, patch, del } from '@/lib/api'
import { QUERY_KEYS, ENDPOINTS } from '@/lib/config'
import {
  ThreadsResponse,
  ThreadWithEmails,
  EmailsResponse,
  DBInboundEmail,
  DraftsResponse,
  DBReplyDraft,
  UniboxStats,
  BulkUpdateResponse,
  SendReplyResponse,
  UniboxView,
} from '@shared/types/src'

// ============================================
// Thread Hooks
// ============================================

interface UseThreadsOptions {
  organizationId: string
  view?: UniboxView
  inboxId?: string
  campaignId?: string
  isRead?: boolean
  search?: string
  page?: number
  limit?: number
}

export function useThreads(options: UseThreadsOptions) {
  const { organizationId, ...filters } = options

  return useQuery<ThreadsResponse>({
    queryKey: QUERY_KEYS.uniboxThreads(organizationId, filters),
    queryFn: async () => {
      const params = new URLSearchParams()
      if (filters.view) params.set('view', filters.view)
      if (filters.inboxId) params.set('inboxId', filters.inboxId)
      if (filters.campaignId) params.set('campaignId', filters.campaignId)
      if (filters.isRead !== undefined)
        params.set('isRead', String(filters.isRead))
      if (filters.search) params.set('search', filters.search)
      if (filters.page) params.set('page', String(filters.page))
      if (filters.limit) params.set('limit', String(filters.limit))

      const queryString = params.toString()
      const url = queryString
        ? `${ENDPOINTS.UNIBOX.THREADS.LIST(organizationId)}&${queryString}`
        : ENDPOINTS.UNIBOX.THREADS.LIST(organizationId)
      return get<ThreadsResponse>(url)
    },
    enabled: !!organizationId,
    placeholderData: keepPreviousData,
    staleTime: 30 * 1000,
  })
}

export function useThread(organizationId: string, threadId: string) {
  return useQuery<ThreadWithEmails>({
    queryKey: QUERY_KEYS.uniboxThread(organizationId, threadId),
    queryFn: () =>
      get<ThreadWithEmails>(
        ENDPOINTS.UNIBOX.THREADS.GET(organizationId, threadId),
      ),
    enabled: !!organizationId && !!threadId,
    staleTime: 30 * 1000,
    gcTime: 5 * 60 * 1000,
  })
}

export function useUpdateThread(organizationId: string) {
  const queryClient = useQueryClient()

  return useMutation<
    ThreadWithEmails,
    Error,
    {
      threadId: string
      isStarred?: boolean
      isArchived?: boolean
      isImportant?: boolean
      isSnoozed?: boolean
      snoozeUntil?: string | null
      reminderAt?: string | null
      reminderNote?: string | null
    }
  >({
    mutationFn: async ({ threadId, ...data }) => {
      return patch<ThreadWithEmails>(
        ENDPOINTS.UNIBOX.THREADS.UPDATE(organizationId, threadId),
        data,
      )
    },
    onSuccess: (_, { threadId }) => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxThreads(organizationId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxThread(organizationId, threadId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxStats(organizationId),
      })
    },
  })
}

// ============================================
// Email Hooks
// ============================================

interface UseEmailsOptions {
  organizationId: string
  view?: UniboxView
  inboxId?: string
  campaignId?: string
  threadId?: string
  isRead?: boolean
  search?: string
  page?: number
  limit?: number
}

export function useEmails(options: UseEmailsOptions) {
  const { organizationId, ...filters } = options

  return useQuery<EmailsResponse>({
    queryKey: QUERY_KEYS.uniboxEmails(organizationId, filters),
    queryFn: async () => {
      const params = new URLSearchParams()
      if (filters.view) params.set('view', filters.view)
      if (filters.inboxId) params.set('inboxId', filters.inboxId)
      if (filters.campaignId) params.set('campaignId', filters.campaignId)
      if (filters.threadId) params.set('threadId', filters.threadId)
      if (filters.isRead !== undefined)
        params.set('isRead', String(filters.isRead))
      if (filters.search) params.set('search', filters.search)
      if (filters.page) params.set('page', String(filters.page))
      if (filters.limit) params.set('limit', String(filters.limit))

      const queryString = params.toString()
      const url = queryString
        ? `${ENDPOINTS.UNIBOX.EMAILS.LIST(organizationId)}&${queryString}`
        : ENDPOINTS.UNIBOX.EMAILS.LIST(organizationId)
      return get<EmailsResponse>(url)
    },
    enabled: !!organizationId,
    placeholderData: keepPreviousData,
    staleTime: 30 * 1000,
  })
}

export function useEmail(organizationId: string, emailId: string) {
  return useQuery<DBInboundEmail>({
    queryKey: QUERY_KEYS.uniboxEmail(organizationId, emailId),
    queryFn: () =>
      get<DBInboundEmail>(ENDPOINTS.UNIBOX.EMAILS.GET(organizationId, emailId)),
    enabled: !!organizationId && !!emailId,
  })
}

export function useUpdateEmail(organizationId: string) {
  const queryClient = useQueryClient()

  return useMutation<
    DBInboundEmail,
    Error,
    {
      emailId: string
      isRead?: boolean
      isStarred?: boolean
      isArchived?: boolean
    }
  >({
    mutationFn: async ({ emailId, ...data }) => {
      return patch<DBInboundEmail>(
        ENDPOINTS.UNIBOX.EMAILS.UPDATE(organizationId, emailId),
        data,
      )
    },
    onSuccess: (_, { emailId }) => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxEmails(organizationId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxEmail(organizationId, emailId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxThreads(organizationId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxStats(organizationId),
      })
    },
  })
}

export function useBulkUpdateEmails(organizationId: string) {
  const queryClient = useQueryClient()

  return useMutation<
    BulkUpdateResponse,
    Error,
    {
      emailIds: string[]
      isRead?: boolean
      isStarred?: boolean
      isArchived?: boolean
    }
  >({
    mutationFn: async (data) => {
      return post<BulkUpdateResponse>(
        ENDPOINTS.UNIBOX.EMAILS.BULK(organizationId),
        data,
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxEmails(organizationId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxThreads(organizationId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxStats(organizationId),
      })
    },
  })
}

// ============================================
// Reply Hooks
// ============================================

export function useSendReply(organizationId: string) {
  const queryClient = useQueryClient()

  return useMutation<
    SendReplyResponse,
    Error,
    {
      threadId: string
      inboxId: string
      toAddress: string
      subject: string
      body: string
      inReplyTo?: string
    }
  >({
    mutationFn: async (data) => {
      return post<SendReplyResponse>(
        ENDPOINTS.UNIBOX.REPLY(organizationId),
        data,
      )
    },
    onSuccess: (_, { threadId }) => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxThread(organizationId, threadId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxThreads(organizationId),
      })
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxStats(organizationId),
      })
    },
  })
}

// ============================================
// Draft Hooks
// ============================================

export function useDrafts(organizationId: string, threadId?: string) {
  return useQuery<DraftsResponse>({
    queryKey: QUERY_KEYS.uniboxDrafts(organizationId, threadId),
    queryFn: async () => {
      const params = new URLSearchParams()
      if (threadId) params.set('threadId', threadId)

      const queryString = params.toString()
      const url = queryString
        ? `${ENDPOINTS.UNIBOX.DRAFTS.LIST(organizationId)}&${queryString}`
        : ENDPOINTS.UNIBOX.DRAFTS.LIST(organizationId)
      return get<DraftsResponse>(url)
    },
    enabled: !!organizationId,
  })
}

export function useCreateDraft(organizationId: string) {
  const queryClient = useQueryClient()

  return useMutation<
    DBReplyDraft,
    Error,
    {
      threadId: string
      inboxId: string
      toAddress: string
      subject: string
      body: string
      inReplyTo?: string
    }
  >({
    mutationFn: async (data) => {
      return post<DBReplyDraft>(
        ENDPOINTS.UNIBOX.DRAFTS.CREATE(organizationId),
        data,
      )
    },
    onSuccess: (_, { threadId }) => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxDrafts(organizationId, threadId),
      })
    },
  })
}

export function useUpdateDraft(organizationId: string) {
  const queryClient = useQueryClient()

  return useMutation<
    DBReplyDraft,
    Error,
    { draftId: string; subject?: string; body?: string }
  >({
    mutationFn: async ({ draftId, ...data }) => {
      return patch<DBReplyDraft>(
        ENDPOINTS.UNIBOX.DRAFTS.UPDATE(organizationId, draftId),
        data,
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxDrafts(organizationId),
      })
    },
  })
}

export function useDeleteDraft(organizationId: string) {
  const queryClient = useQueryClient()

  return useMutation<{ success: boolean }, Error, string>({
    mutationFn: async (draftId) => {
      return del<{ success: boolean }>(
        ENDPOINTS.UNIBOX.DRAFTS.DELETE(organizationId, draftId),
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxDrafts(organizationId),
      })
    },
  })
}

// ============================================
// Stats Hooks
// ============================================

export function useUniboxStats(organizationId: string) {
  return useQuery<UniboxStats>({
    queryKey: QUERY_KEYS.uniboxStats(organizationId),
    queryFn: () => get<UniboxStats>(ENDPOINTS.UNIBOX.STATS(organizationId)),
    enabled: !!organizationId,
    // Stats aggregate across the org's entire mail history, so this is the
    // most expensive call on the page. It used to poll every 30s per open
    // tab. Pusher invalidates it on real activity, so background polling
    // only ever re-ran the same scans.
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  })
}

// ============================================
// Search Hooks
// ============================================

export function useSearchEmails(
  organizationId: string,
  query: string,
  enabled = true,
) {
  return useQuery<EmailsResponse>({
    queryKey: QUERY_KEYS.uniboxSearch(organizationId, query),
    queryFn: async () => {
      const params = new URLSearchParams()
      params.set('query', query)

      const queryString = params.toString()
      const url = queryString
        ? `${ENDPOINTS.UNIBOX.SEARCH(organizationId)}&${queryString}`
        : ENDPOINTS.UNIBOX.SEARCH(organizationId)
      return get<EmailsResponse>(url)
    },
    enabled: !!organizationId && !!query && enabled,
  })
}

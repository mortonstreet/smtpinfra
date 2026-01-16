'use client';

import { useEffect, useRef, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Channel } from 'pusher-js';
import { getPusherClient, isPusherEnabled } from '@/lib/pusher-client';
import {
  channels,
  PUSHER_EVENTS,
  NewEmailPayload,
  EmailReadPayload,
  ThreadUpdatedPayload,
} from '@shared/types/src';
import { QUERY_KEYS } from '@/lib/config';
import { toast } from 'sonner';

interface UseUniboxPusherOptions {
  organizationId: string;
  onNewEmail?: (payload: NewEmailPayload) => void;
}

export function useUniboxPusher({
  organizationId,
  onNewEmail,
}: UseUniboxPusherOptions) {
  const queryClient = useQueryClient();
  const channelRef = useRef<Channel | null>(null);

  const handleNewEmail = useCallback(
    (payload: NewEmailPayload) => {
      // Invalidate thread and email queries to refetch
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxThreads(organizationId),
      });
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxStats(organizationId),
      });
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxThread(organizationId, payload.threadId),
      });

      // Show toast notification
      toast.info('New email received', {
        description: `From: ${payload.fromAddress}\n${payload.subject}`,
        action: {
          label: 'View',
          onClick: () => {
            onNewEmail?.(payload);
          },
        },
      });

      // Call custom handler
      onNewEmail?.(payload);
    },
    [queryClient, organizationId, onNewEmail],
  );

  const handleEmailRead = useCallback(
    (payload: EmailReadPayload) => {
      // Invalidate thread and stats queries
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxThread(organizationId, payload.threadId),
      });
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxStats(organizationId),
      });
    },
    [queryClient, organizationId],
  );

  const handleThreadUpdated = useCallback(
    (payload: ThreadUpdatedPayload) => {
      // Invalidate thread queries
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxThreads(organizationId),
      });
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxThread(organizationId, payload.threadId),
      });
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.uniboxStats(organizationId),
      });
    },
    [queryClient, organizationId],
  );

  useEffect(() => {
    // Skip if Pusher is disabled or no org ID
    if (!isPusherEnabled() || !organizationId) return;

    // Connect and subscribe to organization's private channel
    const pusher = getPusherClient();
    if (!pusher) return;

    const channelName = channels.privateOrg(organizationId);

    // Subscribe to private channel
    const channel = pusher.subscribe(channelName);
    channelRef.current = channel;

    // Bind to email events
    channel.bind(PUSHER_EVENTS.NEW_EMAIL, handleNewEmail);
    channel.bind(PUSHER_EVENTS.EMAIL_READ, handleEmailRead);
    channel.bind(PUSHER_EVENTS.THREAD_UPDATED, handleThreadUpdated);

    // Cleanup on unmount or org change
    return () => {
      channel.unbind(PUSHER_EVENTS.NEW_EMAIL, handleNewEmail);
      channel.unbind(PUSHER_EVENTS.EMAIL_READ, handleEmailRead);
      channel.unbind(PUSHER_EVENTS.THREAD_UPDATED, handleThreadUpdated);
      pusher.unsubscribe(channelName);
      channelRef.current = null;
    };
  }, [
    organizationId,
    handleNewEmail,
    handleEmailRead,
    handleThreadUpdated,
  ]);

  return { isConnected: isPusherEnabled() && !!organizationId };
}

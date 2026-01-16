import { z } from 'zod';
import { Notification } from './requests';

// ============================================
// Auth Request
// ============================================

export const PusherAuthRequestSchema = z.object({
  socket_id: z.string().min(1),
  channel_name: z.string().min(1),
});

export type PusherAuthRequest = z.infer<typeof PusherAuthRequestSchema>;

// ============================================
// Channel
// ============================================
export const privateUserChannelPrefix = 'private-user-';
export type PrivateUserChannel = `${typeof privateUserChannelPrefix}${string}`;

export const privateOrgChannelPrefix = 'private-org-';
export type PrivateOrgChannel = `${typeof privateOrgChannelPrefix}${string}`;

export const channels = {
  privateUser: (userId: string): PrivateUserChannel => `${privateUserChannelPrefix}${userId}`,
  privateOrg: (orgId: string): PrivateOrgChannel => `${privateOrgChannelPrefix}${orgId}`,
} as const;

// ============================================
// Events
// ============================================

export const PUSHER_EVENTS = {
  NOTIFICATION: 'notification',
  // Email events
  NEW_EMAIL: 'new-email',
  EMAIL_READ: 'email-read',
  THREAD_UPDATED: 'thread-updated',
} as const;

export type PusherEvent = typeof PUSHER_EVENTS[keyof typeof PUSHER_EVENTS];

// Email notification payloads
export interface NewEmailPayload {
  threadId: string;
  emailId: string;
  fromAddress: string;
  subject: string;
  bodyPreview: string;
  receivedAt: string;
  inboxId: string;
}

export interface EmailReadPayload {
  emailId: string;
  threadId: string;
  isRead: boolean;
}

export interface ThreadUpdatedPayload {
  threadId: string;
  unreadCount: number;
  lastEmailAt: string;
  emailCount: number;
}

export interface PusherEventMap {
  [PUSHER_EVENTS.NOTIFICATION]: Notification;
  [PUSHER_EVENTS.NEW_EMAIL]: NewEmailPayload;
  [PUSHER_EVENTS.EMAIL_READ]: EmailReadPayload;
  [PUSHER_EVENTS.THREAD_UPDATED]: ThreadUpdatedPayload;
}

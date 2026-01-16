import { getPusher } from '@/lib/pusher'
import {
  channels,
  PUSHER_EVENTS,
  Notification,
  NewEmailPayload,
  EmailReadPayload,
  ThreadUpdatedPayload,
} from '@shared/types/src'

// Send notification to user
export const pushNotification = async (
  userId: string,
  notification: Notification,
) => {
  const pusher = getPusher()
  if (!pusher) return

  return pusher.trigger(
    channels.privateUser(userId),
    PUSHER_EVENTS.NOTIFICATION,
    notification,
  )
}

// Send new email notification to organization
export const pushNewEmail = async (
  organizationId: string,
  payload: NewEmailPayload,
) => {
  const pusher = getPusher()
  if (!pusher) return

  return pusher.trigger(
    channels.privateOrg(organizationId),
    PUSHER_EVENTS.NEW_EMAIL,
    payload,
  )
}

// Send email read status update to organization
export const pushEmailRead = async (
  organizationId: string,
  payload: EmailReadPayload,
) => {
  const pusher = getPusher()
  if (!pusher) return

  return pusher.trigger(
    channels.privateOrg(organizationId),
    PUSHER_EVENTS.EMAIL_READ,
    payload,
  )
}

// Send thread updated notification to organization
export const pushThreadUpdated = async (
  organizationId: string,
  payload: ThreadUpdatedPayload,
) => {
  const pusher = getPusher()
  if (!pusher) return

  return pusher.trigger(
    channels.privateOrg(organizationId),
    PUSHER_EVENTS.THREAD_UPDATED,
    payload,
  )
}

// Authorize private channel subscription
export const authorizeChannel = (socketId: string, channel: string) => {
  const pusher = getPusher()
  if (!pusher) return null

  return pusher.authorizeChannel(socketId, channel)
}

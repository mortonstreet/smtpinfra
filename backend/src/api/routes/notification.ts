import { Router } from 'express'
import {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
} from '@/api/controllers/notification.controller'
import { authenticatedRoute } from './utils'
import { withClerkAuth } from '../middlewares/auth'
import { validateAndMerge } from '../middlewares/validationMiddleware'
import {
  GetNotificationsRequest,
  GetNotificationsRequestSchema,
  MarkNotificationReadRequest,
  MarkNotificationReadRequestSchema,
} from '@shared/types/src'

const router = Router()

// Get paginated notifications (cursor-based for infinite scroll)
router.get(
  '/',
  withClerkAuth,
  validateAndMerge(GetNotificationsRequestSchema),
  authenticatedRoute<GetNotificationsRequest>(getNotifications),
)

// Get unread count
router.get(
  '/unread-count',
  withClerkAuth,
  authenticatedRoute<{}>(getUnreadCount),
)

// Mark single notification as read
router.post(
  '/mark-read',
  withClerkAuth,
  validateAndMerge(MarkNotificationReadRequestSchema),
  authenticatedRoute<MarkNotificationReadRequest>(markAsRead),
)

// Mark all notifications as read
router.post(
  '/mark-all-read',
  withClerkAuth,
  authenticatedRoute<{}>(markAllAsRead),
)

export default router

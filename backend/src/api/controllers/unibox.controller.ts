import { AuthRequestHandler } from '@/types/handlers'
import * as uniboxService from '@/services/unibox.service'
import {
  GetThreadsRequest,
  GetThreadRequest,
  UpdateThreadRequest,
  GetEmailsRequest,
  GetEmailRequest,
  UpdateEmailRequest,
  BulkUpdateEmailsRequest,
  SendReplyRequest,
  GetDraftsRequest,
  CreateDraftRequest,
  UpdateDraftRequest,
  DeleteDraftRequest,
  GetUniboxStatsRequest,
  SearchEmailsRequest,
} from '@shared/types/src'

// ============================================
// Thread Controllers
// ============================================

export const getThreadsController: AuthRequestHandler<
  GetThreadsRequest
> = async (req, res) => {
  const threads = await uniboxService.getThreads(req.validated)
  return res.json(threads)
}

export const getThreadController: AuthRequestHandler<GetThreadRequest> = async (
  req,
  res,
) => {
  const thread = await uniboxService.getThread(req.validated)
  if (!thread) {
    return res.status(404).json({ error: 'Thread not found' })
  }
  return res.json(thread)
}

export const updateThreadController: AuthRequestHandler<
  UpdateThreadRequest
> = async (req, res) => {
  const thread = await uniboxService.updateThread(req.validated)
  if (!thread) {
    return res.status(404).json({ error: 'Thread not found' })
  }
  return res.json(thread)
}

// ============================================
// Email Controllers
// ============================================

export const getEmailsController: AuthRequestHandler<GetEmailsRequest> = async (
  req,
  res,
) => {
  const emails = await uniboxService.getEmails(req.validated)
  return res.json(emails)
}

export const getEmailController: AuthRequestHandler<GetEmailRequest> = async (
  req,
  res,
) => {
  const email = await uniboxService.getEmail(req.validated)
  if (!email) {
    return res.status(404).json({ error: 'Email not found' })
  }
  return res.json(email)
}

export const updateEmailController: AuthRequestHandler<
  UpdateEmailRequest
> = async (req, res) => {
  const email = await uniboxService.updateEmail(req.validated)
  if (!email) {
    return res.status(404).json({ error: 'Email not found' })
  }
  return res.json(email)
}

export const bulkUpdateEmailsController: AuthRequestHandler<
  BulkUpdateEmailsRequest
> = async (req, res) => {
  const result = await uniboxService.bulkUpdateEmails(req.validated)
  return res.json(result)
}

// ============================================
// Reply Controllers
// ============================================

export const sendReplyController: AuthRequestHandler<SendReplyRequest> = async (
  req,
  res,
) => {
  const result = await uniboxService.sendReply(req.validated)
  return res.json(result)
}

// ============================================
// Draft Controllers
// ============================================

export const getDraftsController: AuthRequestHandler<GetDraftsRequest> = async (
  req,
  res,
) => {
  const drafts = await uniboxService.getDrafts(req.validated)
  return res.json(drafts)
}

export const createDraftController: AuthRequestHandler<
  CreateDraftRequest
> = async (req, res) => {
  const draft = await uniboxService.createDraft(req.validated)
  return res.status(201).json(draft)
}

export const updateDraftController: AuthRequestHandler<
  UpdateDraftRequest
> = async (req, res) => {
  const draft = await uniboxService.updateDraft(req.validated)
  if (!draft) {
    return res.status(404).json({ error: 'Draft not found' })
  }
  return res.json(draft)
}

export const deleteDraftController: AuthRequestHandler<
  DeleteDraftRequest
> = async (req, res) => {
  const deleted = await uniboxService.deleteDraft(req.validated)
  if (!deleted) {
    return res.status(404).json({ error: 'Draft not found' })
  }
  return res.json({ success: true })
}

// ============================================
// Stats Controllers
// ============================================

export const getUniboxStatsController: AuthRequestHandler<
  GetUniboxStatsRequest
> = async (req, res) => {
  const stats = await uniboxService.getUniboxStats(req.validated)
  return res.json(stats)
}

// ============================================
// Search Controllers
// ============================================

export const searchEmailsController: AuthRequestHandler<
  SearchEmailsRequest
> = async (req, res) => {
  const emails = await uniboxService.searchEmails(req.validated)
  return res.json(emails)
}

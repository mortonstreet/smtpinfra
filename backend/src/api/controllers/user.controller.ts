import { findAccountByUserId } from '@/repositories/user.repository'
import { findById as findOrganizationById } from '@/repositories/organization.repository'
import { AuthRequestHandler } from '@/types/handlers'

export const getUser: AuthRequestHandler<{}> = async (req, res) => {
  const user = req.user
  res.json(user)
}

/**
 * The frontend's auth hooks need the local user and organization in local ids,
 * because every org-scoped API call passes organizationId straight through to
 * queries against our own tables. Clerk only knows its own ids, so this endpoint
 * is the single place that translation is exposed to the client.
 */
export const getCurrentSession: AuthRequestHandler<{}> = async (req, res) => {
  const { activeOrganizationId } = req.session

  const organization = activeOrganizationId
    ? await findOrganizationById(activeOrganizationId).catch(() => null)
    : null

  res.json({ user: req.user, organization })
}

export const getAccount: AuthRequestHandler<{}> = async (req, res) => {
  const account = await findAccountByUserId(req.user.id)
  res.json(account)
}

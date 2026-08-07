import type { WebhookEvent } from '@clerk/express/webhooks'
import * as clerkSyncRepository from '@/repositories/clerk-sync.repository'
import { OrganizationRole } from '@shared/types/src/organization'
import logger from '@/lib/logger'

/**
 * Maps verified Clerk webhook events onto our own user/organization/member
 * tables. Every write is keyed off a `clerk*Id` column, so replayed deliveries
 * (Clerk retries on any non-2xx) update in place instead of duplicating rows.
 */

/**
 * Clerk groups several event names onto one payload shape (`type` is itself a
 * union, e.g. `'user.created' | 'user.updated'`), so `Extract` with a single
 * literal collapses to `never`. `E` is left as a naked type parameter here so
 * the conditional distributes across the union and matches members whose `type`
 * merely *includes* `T`.
 */
type EventData<T extends WebhookEvent['type'], E = WebhookEvent> = E extends {
  type: infer ET
  data: infer D
}
  ? T extends ET
    ? D
    : never
  : never

type ClerkUserData = EventData<'user.created'>
type ClerkOrganizationData = EventData<'organization.created'>
type ClerkMembershipData = EventData<'organizationMembership.created'>
type ClerkInvitationData = EventData<'organizationInvitation.created'>

const fullName = (first: string | null, last: string | null) => {
  const name = [first, last].filter(Boolean).join(' ').trim()
  return name.length > 0 ? name : null
}

const primaryEmail = (data: ClerkUserData) => {
  const addresses = data.email_addresses ?? []
  const primary =
    addresses.find((entry) => entry.id === data.primary_email_address_id) ??
    addresses[0]

  if (!primary) return null

  return {
    email: primary.email_address,
    verified: primary.verification?.status === 'verified',
  }
}

/**
 * Clerk roles arrive either bare (`admin`, `basic_member`) or namespaced
 * (`org:admin`). Anything unrecognised is treated as a plain member so a new
 * Clerk role can never silently escalate someone to admin.
 */
const mapRole = (clerkRole: string | null | undefined): string => {
  const role = (clerkRole ?? '').replace(/^org:/, '').toLowerCase()

  switch (role) {
    case 'owner':
    case 'creator':
      return OrganizationRole.OWNER
    case 'admin':
      return OrganizationRole.ADMIN
    default:
      return OrganizationRole.MEMBER
  }
}

const toDate = (value: number | null | undefined) =>
  typeof value === 'number' ? new Date(value) : new Date()

/**
 * Clerk's default role set has no `owner`, so its highest role is `admin`.
 * Taking that literally would silently demote a local owner on the first sync,
 * with nothing on the Clerk side to ever restore it from. An explicit Clerk
 * owner/creator role still promotes.
 */
const keepOwnership = (existingRole: string, incomingRole: string) =>
  existingRole === OrganizationRole.OWNER &&
  incomingRole === OrganizationRole.ADMIN
    ? OrganizationRole.OWNER
    : incomingRole

// ---------------------------------------------------------------- user

export const syncUser = async (data: ClerkUserData) => {
  const email = primaryEmail(data)

  if (!email) {
    logger.warn(
      { clerkUserId: data.id },
      'Clerk user has no email address; skipping sync',
    )
    return
  }

  const fields = {
    email: email.email,
    emailVerified: email.verified,
    name: fullName(data.first_name, data.last_name),
    image: data.image_url ?? null,
  }

  const byClerkId = await clerkSyncRepository.findUserByClerkId(data.id)
  if (byClerkId) {
    await clerkSyncRepository.updateUser(byClerkId.id, fields)
    return
  }

  // Adopt a pre-existing Better Auth account so the migrating user keeps their
  // organizations and data rather than starting from an empty duplicate.
  const byEmail = await clerkSyncRepository.findUserByEmail(email.email)
  if (byEmail) {
    await clerkSyncRepository.updateUser(byEmail.id, {
      ...fields,
      clerkUserId: data.id,
    })
    logger.info(
      { clerkUserId: data.id, userId: byEmail.id },
      'Linked existing user to Clerk by email',
    )
    return
  }

  const created = await clerkSyncRepository.insertUser(data.id, fields)
  logger.info(
    { clerkUserId: data.id, userId: created.id },
    'Created user from Clerk',
  )
}

/**
 * Unlinks rather than deletes: dropping the row would cascade away servers,
 * campaigns and logs that the organization still needs. Clerk has already
 * invalidated the sessions, so unlinking is enough to end access.
 */
export const syncUserDeleted = async (data: EventData<'user.deleted'>) => {
  if (!data.id) return

  const unlinked = await clerkSyncRepository.unlinkUserByClerkId(data.id)
  logger.info(
    { clerkUserId: data.id, userId: unlinked?.id ?? null },
    unlinked
      ? 'Unlinked user after Clerk deletion'
      : 'No local user matched deleted Clerk user',
  )
}

// -------------------------------------------------------- organization

const organizationFields = (data: ClerkOrganizationData) => ({
  name: data.name,
  slug: data.slug,
  logo: data.image_url ?? null,
})

export const syncOrganization = async (data: ClerkOrganizationData) => {
  const byClerkId = await clerkSyncRepository.findOrganizationByClerkId(data.id)
  if (byClerkId) {
    await clerkSyncRepository.updateOrganization(
      byClerkId.id,
      organizationFields(data),
    )
    return byClerkId.id
  }

  // `slug` is unique, so an existing org with the same slug must be adopted
  // instead of inserted alongside.
  const bySlug = await clerkSyncRepository.findOrganizationBySlug(data.slug)
  if (bySlug) {
    await clerkSyncRepository.updateOrganization(bySlug.id, {
      ...organizationFields(data),
      clerkOrgId: data.id,
    })
    logger.info(
      { clerkOrgId: data.id, organizationId: bySlug.id },
      'Linked existing organization to Clerk by slug',
    )
    return bySlug.id
  }

  const created = await clerkSyncRepository.insertOrganization(
    data.id,
    organizationFields(data),
    toDate(data.created_at),
  )
  logger.info(
    { clerkOrgId: data.id, organizationId: created.id },
    'Created organization from Clerk',
  )
  return created.id
}

export const syncOrganizationDeleted = async (
  data: EventData<'organization.deleted'>,
) => {
  if (!data.id) return

  const unlinked = await clerkSyncRepository.unlinkOrganizationByClerkId(
    data.id,
  )
  logger.info(
    { clerkOrgId: data.id, organizationId: unlinked?.id ?? null },
    unlinked
      ? 'Unlinked organization after Clerk deletion'
      : 'No local organization matched deleted Clerk organization',
  )
}

// -------------------------------------------------------------- member

/**
 * Membership events embed the full organization and enough public user data to
 * stand on their own, so an out-of-order delivery can still resolve both sides
 * without waiting for the corresponding user/organization event.
 */
const resolveMembershipSides = async (data: ClerkMembershipData) => {
  const organizationId = await syncOrganization(data.organization)

  const clerkUserId = data.public_user_data?.user_id
  if (!clerkUserId) return { organizationId, userId: undefined }

  const existing = await clerkSyncRepository.findUserByClerkId(clerkUserId)
  if (existing) return { organizationId, userId: existing.id }

  const email = data.public_user_data?.identifier
  if (!email) return { organizationId, userId: undefined }

  const byEmail = await clerkSyncRepository.findUserByEmail(email)
  if (byEmail) {
    const linked = await clerkSyncRepository.updateUser(byEmail.id, {
      clerkUserId,
    })
    return { organizationId, userId: linked.id }
  }

  const created = await clerkSyncRepository.insertUser(clerkUserId, {
    email,
    emailVerified: true,
    name: fullName(
      data.public_user_data?.first_name ?? null,
      data.public_user_data?.last_name ?? null,
    ),
    image: data.public_user_data?.image_url ?? null,
  })
  return { organizationId, userId: created.id }
}

export const syncMembership = async (data: ClerkMembershipData) => {
  const role = mapRole(data.role)
  const { organizationId, userId } = await resolveMembershipSides(data)

  if (!userId) {
    logger.warn(
      { clerkMembershipId: data.id, organizationId },
      'Could not resolve Clerk membership user; skipping sync',
    )
    return
  }

  const byClerkId = await clerkSyncRepository.findMemberByClerkId(data.id)
  if (byClerkId) {
    await clerkSyncRepository.updateMember(byClerkId.id, {
      role: keepOwnership(byClerkId.role, role),
    })
    return
  }

  const existing = await clerkSyncRepository.findMemberByOrgAndUser(
    organizationId,
    userId,
  )
  if (existing) {
    await clerkSyncRepository.updateMember(existing.id, {
      role: keepOwnership(existing.role, role),
      clerkMembershipId: data.id,
    })
    return
  }

  await clerkSyncRepository.insertMember({
    clerkMembershipId: data.id,
    organizationId,
    userId,
    role,
    createdAt: toDate(data.created_at),
  })
  logger.info(
    { clerkMembershipId: data.id, organizationId, userId, role },
    'Created membership from Clerk',
  )
}

export const syncMembershipDeleted = async (data: ClerkMembershipData) => {
  const deleted = await clerkSyncRepository.deleteMemberByClerkId(data.id)
  if (deleted) {
    logger.info(
      { clerkMembershipId: data.id },
      'Removed membership after Clerk deletion',
    )
    return
  }

  // Memberships created before this sync existed carry no clerkMembershipId,
  // so fall back to the natural key.
  const organization = await clerkSyncRepository.findOrganizationByClerkId(
    data.organization.id,
  )
  const clerkUserId = data.public_user_data?.user_id
  const user = clerkUserId
    ? await clerkSyncRepository.findUserByClerkId(clerkUserId)
    : undefined

  if (!organization || !user) {
    logger.warn(
      { clerkMembershipId: data.id },
      'No local membership matched deleted Clerk membership',
    )
    return
  }

  await clerkSyncRepository.deleteMemberByOrgAndUser(organization.id, user.id)
  logger.info(
    { clerkMembershipId: data.id, organizationId: organization.id },
    'Removed membership by organization/user after Clerk deletion',
  )
}

// ---------------------------------------------------------- invitation

export const syncInvitation = async (
  data: ClerkInvitationData,
  status: 'pending' | 'accepted' | 'revoked',
) => {
  const existing = await clerkSyncRepository.findInvitationByClerkId(data.id)
  if (existing) {
    await clerkSyncRepository.updateInvitation(existing.id, {
      status,
      role: mapRole(data.role),
      expiresAt: toDate(data.expires_at),
    })
    return
  }

  const organization = await clerkSyncRepository.findOrganizationByClerkId(
    data.organization_id,
  )
  if (!organization) {
    logger.warn(
      { clerkInvitationId: data.id, clerkOrgId: data.organization_id },
      'No local organization for Clerk invitation; skipping sync',
    )
    return
  }

  const byEmail = await clerkSyncRepository.findInvitationByOrgAndEmail(
    organization.id,
    data.email_address,
  )
  if (byEmail) {
    await clerkSyncRepository.updateInvitation(byEmail.id, {
      status,
      role: mapRole(data.role),
      expiresAt: toDate(data.expires_at),
      clerkInvitationId: data.id,
    })
    return
  }

  // `invitation.inviterId` is a NOT NULL FK but Clerk's payload names no
  // inviter, so attribute it to an existing admin/owner. Without one the row
  // cannot be written at all.
  const inviterId = await clerkSyncRepository.findOrganizationAdminUserId(
    organization.id,
  )
  if (!inviterId) {
    logger.warn(
      { clerkInvitationId: data.id, organizationId: organization.id },
      'No admin to attribute Clerk invitation to; skipping sync',
    )
    return
  }

  await clerkSyncRepository.insertInvitation({
    clerkInvitationId: data.id,
    organizationId: organization.id,
    email: data.email_address,
    role: mapRole(data.role),
    status,
    expiresAt: toDate(data.expires_at),
    createdAt: toDate(data.created_at),
    inviterId,
  })
  logger.info(
    { clerkInvitationId: data.id, organizationId: organization.id, status },
    'Created invitation from Clerk',
  )
}

// ------------------------------------------------------------ dispatch

export const applyWebhookEvent = async (event: WebhookEvent) => {
  switch (event.type) {
    case 'user.created':
    case 'user.updated':
      return syncUser(event.data)
    case 'user.deleted':
      return syncUserDeleted(event.data)
    case 'organization.created':
    case 'organization.updated':
      await syncOrganization(event.data)
      return
    case 'organization.deleted':
      return syncOrganizationDeleted(event.data)
    case 'organizationMembership.created':
    case 'organizationMembership.updated':
      return syncMembership(event.data)
    case 'organizationMembership.deleted':
      return syncMembershipDeleted(event.data)
    case 'organizationInvitation.created':
      return syncInvitation(event.data, 'pending')
    case 'organizationInvitation.accepted':
      return syncInvitation(event.data, 'accepted')
    case 'organizationInvitation.revoked':
      return syncInvitation(event.data, 'revoked')
    default:
      return
  }
}

import { db } from '@/lib/db'
import { v4 as uuidv4 } from 'uuid'

/**
 * Persistence for Clerk webhook sync.
 *
 * Only `user` carries an `updatedAt` column, so the `organization`, `member`
 * and `invitation` writes below set `createdAt` explicitly instead of going
 * through `withIdAndTimestamps`.
 */

// ---------------------------------------------------------------- user

export const findUserByClerkId = async (clerkUserId: string) => {
  return await db
    .selectFrom('user')
    .where('clerkUserId', '=', clerkUserId)
    .selectAll()
    .executeTakeFirst()
}

export const findUserByEmail = async (email: string) => {
  return await db
    .selectFrom('user')
    .where('email', '=', email)
    .selectAll()
    .executeTakeFirst()
}

export type ClerkUserFields = {
  email: string
  emailVerified: boolean
  name: string | null
  image: string | null
}

export const insertUser = async (
  clerkUserId: string,
  fields: ClerkUserFields,
) => {
  const now = new Date()
  return await db
    .insertInto('user')
    .values({
      id: uuidv4(),
      clerkUserId,
      createdAt: now,
      updatedAt: now,
      ...fields,
    })
    .returningAll()
    .executeTakeFirstOrThrow()
}

/**
 * Adopts an existing (Better Auth) row by email and stamps the Clerk id on it,
 * so migrating users keep their organizations, servers and campaigns instead of
 * getting a duplicate account.
 */
export const updateUser = async (
  id: string,
  fields: Partial<ClerkUserFields> & { clerkUserId?: string | null },
) => {
  return await db
    .updateTable('user')
    .set({ ...fields, updatedAt: new Date() })
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const unlinkUserByClerkId = async (clerkUserId: string) => {
  return await db
    .updateTable('user')
    .set({ clerkUserId: null, updatedAt: new Date() })
    .where('clerkUserId', '=', clerkUserId)
    .returningAll()
    .executeTakeFirst()
}

// -------------------------------------------------------- organization

export const findOrganizationByClerkId = async (clerkOrgId: string) => {
  return await db
    .selectFrom('organization')
    .where('clerkOrgId', '=', clerkOrgId)
    .selectAll()
    .executeTakeFirst()
}

export const findOrganizationBySlug = async (slug: string) => {
  return await db
    .selectFrom('organization')
    .where('slug', '=', slug)
    .selectAll()
    .executeTakeFirst()
}

export type ClerkOrganizationFields = {
  name: string
  slug: string
  logo: string | null
}

export const insertOrganization = async (
  clerkOrgId: string,
  fields: ClerkOrganizationFields,
  createdAt: Date,
) => {
  return await db
    .insertInto('organization')
    .values({ id: uuidv4(), clerkOrgId, createdAt, ...fields })
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const updateOrganization = async (
  id: string,
  fields: Partial<ClerkOrganizationFields> & { clerkOrgId?: string | null },
) => {
  return await db
    .updateTable('organization')
    .set(fields)
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const unlinkOrganizationByClerkId = async (clerkOrgId: string) => {
  return await db
    .updateTable('organization')
    .set({ clerkOrgId: null })
    .where('clerkOrgId', '=', clerkOrgId)
    .returningAll()
    .executeTakeFirst()
}

// -------------------------------------------------------------- member

export const findMemberByClerkId = async (clerkMembershipId: string) => {
  return await db
    .selectFrom('member')
    .where('clerkMembershipId', '=', clerkMembershipId)
    .selectAll()
    .executeTakeFirst()
}

export const findMemberByOrgAndUser = async (
  organizationId: string,
  userId: string,
) => {
  return await db
    .selectFrom('member')
    .where('organizationId', '=', organizationId)
    .where('userId', '=', userId)
    .selectAll()
    .executeTakeFirst()
}

export const insertMember = async (input: {
  clerkMembershipId: string
  organizationId: string
  userId: string
  role: string
  createdAt: Date
}) => {
  return await db
    .insertInto('member')
    .values({ id: uuidv4(), ...input })
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const updateMember = async (
  id: string,
  fields: { role?: string; clerkMembershipId?: string | null },
) => {
  return await db
    .updateTable('member')
    .set(fields)
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const deleteMemberByClerkId = async (clerkMembershipId: string) => {
  return await db
    .deleteFrom('member')
    .where('clerkMembershipId', '=', clerkMembershipId)
    .returningAll()
    .executeTakeFirst()
}

export const deleteMemberByOrgAndUser = async (
  organizationId: string,
  userId: string,
) => {
  return await db
    .deleteFrom('member')
    .where('organizationId', '=', organizationId)
    .where('userId', '=', userId)
    .returningAll()
    .executeTakeFirst()
}

// ---------------------------------------------------------- invitation

export const findInvitationByClerkId = async (clerkInvitationId: string) => {
  return await db
    .selectFrom('invitation')
    .where('clerkInvitationId', '=', clerkInvitationId)
    .selectAll()
    .executeTakeFirst()
}

export const findInvitationByOrgAndEmail = async (
  organizationId: string,
  email: string,
) => {
  return await db
    .selectFrom('invitation')
    .where('organizationId', '=', organizationId)
    .where('email', '=', email)
    .selectAll()
    .executeTakeFirst()
}

export const insertInvitation = async (input: {
  clerkInvitationId: string
  organizationId: string
  email: string
  role: string | null
  status: string
  expiresAt: Date
  createdAt: Date
  inviterId: string
}) => {
  return await db
    .insertInto('invitation')
    .values({ id: uuidv4(), ...input })
    .returningAll()
    .executeTakeFirstOrThrow()
}

export const updateInvitation = async (
  id: string,
  fields: {
    status?: string
    role?: string | null
    expiresAt?: Date
    clerkInvitationId?: string | null
  },
) => {
  return await db
    .updateTable('invitation')
    .set(fields)
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirstOrThrow()
}

/**
 * Clerk's organizationInvitation payload carries no inviter, but our
 * `invitation.inviterId` is a NOT NULL FK. Fall back to an existing admin/owner
 * of the organization so the row can be created at all.
 */
export const findOrganizationAdminUserId = async (organizationId: string) => {
  const row = await db
    .selectFrom('member')
    .where('organizationId', '=', organizationId)
    .where('role', 'in', ['owner', 'admin'])
    .select(['userId'])
    .orderBy('createdAt', 'asc')
    .executeTakeFirst()
  return row?.userId
}

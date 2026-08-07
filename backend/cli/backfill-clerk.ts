/**
 * One-off backfill: create existing app users/organizations/memberships in Clerk.
 *
 * Direction matters. The webhook sync is inbound (Clerk -> app DB); this script
 * is the outbound half that seeds Clerk from data that predates it. Creating the
 * records here fires user.created / organization.created /
 * organizationMembership.created, and the webhook adopts the existing rows by
 * email and slug, so clerkUserId / clerkOrgId get populated without a second
 * write path.
 *
 * Idempotent: everything is looked up in Clerk first, so a re-run makes no
 * duplicates. Read-only against the app database.
 *
 *   pnpm --filter backend cli:backfill-clerk            # dry run, prints a plan
 *   pnpm --filter backend cli:backfill-clerk --apply    # actually create
 *
 * Scope is limited to organizations that have at least one member; Clerk
 * requires a created_by, so a memberless org has nobody to attribute it to.
 */
import { db } from '@/lib/db'
import { config } from '@/config'

const APPLY = process.argv.includes('--apply')
const API = 'https://api.clerk.com/v1'

const secretKey = config.clerk.secretKey
if (!secretKey) {
  console.error('CLERK_SECRET_KEY is not configured')
  process.exit(1)
}

const clerk = async (path: string, init: RequestInit = {}) => {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  })

  const text = await res.text()
  const body = text ? JSON.parse(text) : null

  if (!res.ok) {
    throw new Error(
      `Clerk ${init.method ?? 'GET'} ${path} -> ${res.status}: ${text.slice(0, 400)}`,
    )
  }
  return body
}

/** Clerk's default org roles are namespaced; it has no `owner`. */
const toClerkRole = (role: string) =>
  role === 'owner' || role === 'admin' ? 'org:admin' : 'org:member'

const main = async () => {
  const users = await db.selectFrom('user').selectAll().execute()
  const orgs = await db.selectFrom('organization').selectAll().execute()
  const members = await db.selectFrom('member').selectAll().execute()

  const memberCountByOrg = new Map<string, number>()
  for (const m of members) {
    memberCountByOrg.set(
      m.organizationId,
      (memberCountByOrg.get(m.organizationId) ?? 0) + 1,
    )
  }

  const orgsToCreate = orgs.filter((o) => (memberCountByOrg.get(o.id) ?? 0) > 0)
  const skippedOrgs = orgs.filter(
    (o) => (memberCountByOrg.get(o.id) ?? 0) === 0,
  )

  console.log(
    `${APPLY ? 'APPLY' : 'DRY RUN'}: ${users.length} users, ` +
      `${orgsToCreate.length} orgs (+${skippedOrgs.length} skipped, no members), ` +
      `${members.length} memberships\n`,
  )
  for (const o of skippedOrgs) {
    console.log(
      `  skip org "${o.name}" (${o.slug}) - no members, no created_by`,
    )
  }

  // ---------------------------------------------------------------- users
  const clerkIdByUserId = new Map<string, string>()

  for (const user of users) {
    const found = await clerk(
      `/users?email_address=${encodeURIComponent(user.email)}&limit=1`,
    )
    const existing = Array.isArray(found) ? found[0] : found?.data?.[0]

    if (existing) {
      clerkIdByUserId.set(user.id, existing.id)
      console.log(`  user exists  ${user.email} -> ${existing.id}`)
      continue
    }

    if (!APPLY) {
      console.log(
        `  would create user  ${user.email} (${user.name ?? 'no name'})`,
      )
      continue
    }

    const [first, ...rest] = (user.name ?? '').trim().split(' ')
    const created = await clerk('/users', {
      method: 'POST',
      body: JSON.stringify({
        email_address: [user.email],
        ...(first ? { first_name: first } : {}),
        ...(rest.length ? { last_name: rest.join(' ') } : {}),
        // Better Auth's scrypt encoding is not one of Clerk's accepted hash
        // formats, so no password is carried over; sign-in is by email code
        // until the user sets one in Clerk.
        skip_password_requirement: true,
        skip_password_checks: true,
      }),
    })
    clerkIdByUserId.set(user.id, created.id)
    console.log(`  created user  ${user.email} -> ${created.id}`)
  }

  // ----------------------------------------------------------------- orgs
  for (const org of orgsToCreate) {
    const orgMembers = members.filter((m) => m.organizationId === org.id)
    const owner =
      orgMembers.find((m) => m.role === 'owner') ??
      orgMembers.find((m) => m.role === 'admin') ??
      orgMembers[0]
    const ownerClerkId = clerkIdByUserId.get(owner.userId)

    if (!ownerClerkId) {
      console.log(`  skip org ${org.slug} - owner has no Clerk id yet`)
      continue
    }

    let clerkOrg = null
    try {
      clerkOrg = await clerk(`/organizations/${encodeURIComponent(org.slug)}`)
      console.log(`  org exists   ${org.slug} -> ${clerkOrg.id}`)
    } catch {
      // not found; fall through to create
    }

    if (!clerkOrg) {
      if (!APPLY) {
        console.log(
          `  would create org  "${org.name}" (${org.slug}) created_by=${ownerClerkId}`,
        )
        continue
      }
      clerkOrg = await clerk('/organizations', {
        method: 'POST',
        body: JSON.stringify({
          name: org.name,
          // Passed explicitly so the inbound webhook adopts the existing row by
          // slug instead of creating a duplicate organization.
          slug: org.slug,
          created_by: ownerClerkId,
        }),
      })
      console.log(`  created org  ${org.slug} -> ${clerkOrg.id}`)
    }

    // Clerk already made created_by an admin member, so only the others remain.
    for (const member of orgMembers) {
      const memberClerkId = clerkIdByUserId.get(member.userId)
      if (!memberClerkId || memberClerkId === ownerClerkId) continue

      if (!APPLY) {
        console.log(
          `  would add member  ${memberClerkId} -> ${org.slug} as ${toClerkRole(member.role)}`,
        )
        continue
      }

      try {
        await clerk(`/organizations/${clerkOrg.id}/memberships`, {
          method: 'POST',
          body: JSON.stringify({
            user_id: memberClerkId,
            role: toClerkRole(member.role),
          }),
        })
        console.log(`  added member  ${memberClerkId} -> ${org.slug}`)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (message.includes('already a member')) {
          console.log(`  member exists ${memberClerkId} -> ${org.slug}`)
        } else {
          throw error
        }
      }
    }
  }

  console.log(
    APPLY
      ? '\nDone. Webhook deliveries will populate clerkUserId/clerkOrgId shortly.'
      : '\nDry run only. Re-run with --apply to create these in Clerk.',
  )
  await db.destroy()
}

main().catch(async (error) => {
  console.error(error)
  await db.destroy().catch(() => {})
  process.exit(1)
})

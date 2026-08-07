-- Clerk identity mapping.
-- Additive and reversible: every column is nullable, so existing Better Auth
-- rows stay valid and the live auth path is unaffected. The unique indexes
-- build instantly while the columns are entirely NULL (NULLs are not compared
-- for uniqueness in Postgres), which keeps the ACCESS EXCLUSIVE lock brief.

-- AlterTable
ALTER TABLE "invitation" ADD COLUMN     "clerkInvitationId" TEXT;

-- AlterTable
ALTER TABLE "member" ADD COLUMN     "clerkMembershipId" TEXT;

-- AlterTable
ALTER TABLE "organization" ADD COLUMN     "clerkOrgId" TEXT;

-- AlterTable
ALTER TABLE "user" ADD COLUMN     "clerkUserId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "invitation_clerkInvitationId_key" ON "invitation"("clerkInvitationId");

-- CreateIndex
CREATE UNIQUE INDEX "member_clerkMembershipId_key" ON "member"("clerkMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "organization_clerkOrgId_key" ON "organization"("clerkOrgId");

-- CreateIndex
CREATE UNIQUE INDEX "user_clerkUserId_key" ON "user"("clerkUserId");

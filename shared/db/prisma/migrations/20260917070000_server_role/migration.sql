-- Distinguish DNS hosts from mail servers.
--
-- The estate's nameservers currently run on the mail server: ns1 and ns2 both
-- resolve to the same box that sends. That coupling is why deprovisioning it
-- would take all 90 domains off the internet rather than just stopping mail.
--
-- Defaulting to 'mail' keeps every existing row correct.
ALTER TABLE "server" ADD COLUMN IF NOT EXISTS "role" TEXT NOT NULL DEFAULT 'mail';
CREATE INDEX IF NOT EXISTS "server_role_idx" ON "server"("role");

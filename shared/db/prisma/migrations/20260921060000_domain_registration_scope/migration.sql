-- Separate the estate from the parked names.
--
-- The registrar account holds 166 domains; 113 are operational (they carry
-- mailboxes, they are a tracked brand, or they are the platform's own DNS
-- zone) and 53 are parked brands and side projects that can lapse harmlessly.
-- The first sync filed 66 alerts, 47 of them for domains nobody would renew.
--
-- That is the same failure this feature was built to prevent, inverted: an
-- alert channel where most entries do not matter is one people stop reading,
-- and the thirteen that did matter go unnoticed a second time.
--
-- Defaults to true so an unclassified row is loud rather than silent. A
-- renewal missed because a scope rule quietly dropped it would be worse than
-- one extra alert.
ALTER TABLE "domain_registration"
  ADD COLUMN IF NOT EXISTS "inScope" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "domain_registration"
  ADD COLUMN IF NOT EXISTS "scopeReason" TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS "domain_registration_inScope_idx"
  ON "domain_registration"("inScope");

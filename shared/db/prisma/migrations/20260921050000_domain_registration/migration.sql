-- Track what the registrar says about every domain in the account.
--
-- On 2026-09-10 thirteen sending domains expired at Porkbun and went to
-- clientHold, which removes a domain from DNS outright. Fifty-two mailboxes
-- were dark for eleven days before anyone noticed, because nothing in this
-- system held a renewal date. The registrar could always be asked, and was —
-- but only while a human had the page open, and only for a number nobody had
-- a reason to look at that morning.
--
-- Keyed on the registrar's list rather than on `domain`, because the account
-- holds names the platform does not send from: bought ahead, or retired from
-- sending. Those still expire and still cost money.
CREATE TABLE IF NOT EXISTS "domain_registration" (
  "id"                  TEXT PRIMARY KEY,
  "organizationId"      TEXT NOT NULL,
  "domain"              TEXT NOT NULL,
  "registrar"           TEXT NOT NULL DEFAULT 'porkbun',
  "domainId"            TEXT,

  "status"              TEXT NOT NULL DEFAULT 'unknown',
  "expiresAt"           TIMESTAMP(3),
  "registeredAt"        TIMESTAMP(3),

  "autoRenew"           BOOLEAN NOT NULL DEFAULT false,
  "securityLock"        BOOLEAN NOT NULL DEFAULT false,
  "whoisPrivacy"        BOOLEAN NOT NULL DEFAULT false,

  -- Nullable sync stamp, so "never checked" is distinguishable from "none set".
  -- The registrar's listAll does not return nameservers; they come from a
  -- separate per-domain call the daily sweep does not make.
  "nameservers"         JSONB NOT NULL DEFAULT '[]',
  "nameserversSyncedAt" TIMESTAMP(3),

  "labels"              JSONB NOT NULL DEFAULT '[]',

  -- Derived at sync time so listing and alerting can filter without recomputing.
  "riskLevel"           TEXT NOT NULL DEFAULT 'unknown',
  "daysToExpiry"        INTEGER,

  "lastSyncedAt"        TIMESTAMP(3) NOT NULL,
  "createdAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- One row per name per organization; the sync upserts on this.
CREATE UNIQUE INDEX IF NOT EXISTS "domain_registration_organizationId_domain_key"
  ON "domain_registration"("organizationId", "domain");

-- At most one registration per platform domain.
CREATE UNIQUE INDEX IF NOT EXISTS "domain_registration_domainId_key"
  ON "domain_registration"("domainId");

CREATE INDEX IF NOT EXISTS "domain_registration_organizationId_idx"
  ON "domain_registration"("organizationId");
CREATE INDEX IF NOT EXISTS "domain_registration_riskLevel_idx"
  ON "domain_registration"("riskLevel");
CREATE INDEX IF NOT EXISTS "domain_registration_expiresAt_idx"
  ON "domain_registration"("expiresAt");
CREATE INDEX IF NOT EXISTS "domain_registration_registrar_idx"
  ON "domain_registration"("registrar");

DO $$ BEGIN
  ALTER TABLE "domain_registration"
    ADD CONSTRAINT "domain_registration_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organization"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- SET NULL, not CASCADE: removing a domain from the platform must not delete
-- the registration row. The name is still in the account and still renews.
DO $$ BEGIN
  ALTER TABLE "domain_registration"
    ADD CONSTRAINT "domain_registration_domainId_fkey"
    FOREIGN KEY ("domainId") REFERENCES "domain"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

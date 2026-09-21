-- Blocklist listings as intervals, so "how long" is answerable.
--
-- The Python monitor checks 47 zones and its results have driven nothing — not
-- the IP score, not an alert, not the sending guard. Only a five-zone Node
-- checker wrote `ip_address.status`, and that checker recorded a DNS error as
-- "not listed".
--
-- `blacklist_status` (owned by the Python service) is upserted in place: it
-- holds "listed right now", with no organization scoping and no severity.
-- `ip_reputation.blacklistStatus` is an unqueryable JSON array. Neither can say
-- how long a listing has been open, which is the only question a delisting SLA
-- cares about.
CREATE TABLE IF NOT EXISTS "blacklist_listing" (
  "id"             TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "targetType"     TEXT NOT NULL,
  "target"         TEXT NOT NULL,
  "zone"           TEXT NOT NULL,
  -- 1 sets ip_address.status and pages; 2 warns; 3 is tracked and scored at
  -- zero. UCEPROTECT L2/L3 fire on a neighbour's traffic and the new-domain
  -- lists fire on every domain we register, so both live at 3.
  "severityTier"   INTEGER NOT NULL DEFAULT 3,

  "listedAt"       TIMESTAMP(3) NOT NULL,
  -- Null while listed. Set only when the zone actually answered clean; a
  -- lookup error says nothing about the target and must not close a listing.
  "delistedAt"     TIMESTAMP(3),
  "lastSeenAt"     TIMESTAMP(3) NOT NULL,
  "lastResponse"   TEXT,
  "delistUrl"      TEXT,

  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- One open listing per (org, target, zone). Partial on the open condition so
-- the history of closed listings can repeat freely — a domain relisted on the
-- same zone next month is a new interval, not a conflict.
CREATE UNIQUE INDEX IF NOT EXISTS "blacklist_listing_open_key"
  ON "blacklist_listing"("organizationId", "target", "zone")
  WHERE "delistedAt" IS NULL;

CREATE INDEX IF NOT EXISTS "blacklist_listing_organizationId_idx"
  ON "blacklist_listing"("organizationId");
CREATE INDEX IF NOT EXISTS "blacklist_listing_target_idx"
  ON "blacklist_listing"("target");
CREATE INDEX IF NOT EXISTS "blacklist_listing_severityTier_idx"
  ON "blacklist_listing"("severityTier");
CREATE INDEX IF NOT EXISTS "blacklist_listing_delistedAt_idx"
  ON "blacklist_listing"("delistedAt");

DO $$ BEGIN
  ALTER TABLE "blacklist_listing" ADD CONSTRAINT "blacklist_listing_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organization"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

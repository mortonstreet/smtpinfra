-- Back up DKIM signing keys, which exist in exactly one place today.
--
-- The database stores `domain.dkimSelector` and nothing else. The private key
-- lives only at `/etc/opendkim/keys/<domain>/<selector>.private` on whichever
-- host provisioned it. Lose that host and every domain on it loses its signing
-- identity — unrecoverable, because a DKIM private key cannot be derived from
-- the published public one.
--
-- The recovery without this table is to regenerate a key per domain and
-- republish DNS for all of them, then wait out the TTL while every message
-- signed with the old key fails verification at every receiver. On an estate
-- that has already had DKIM broken once, that is not a recovery plan.
--
-- The private key is encrypted with the platform ENCRYPTION_KEY. It has to be
-- replayable onto a rebuilt host, so unlike `mailbox_auth`'s Dovecot-verifiable
-- hash this is reversible by design.
CREATE TABLE IF NOT EXISTS "dkim_key" (
  "id"                  TEXT PRIMARY KEY,
  "organizationId"      TEXT NOT NULL,
  "domainId"            TEXT,
  "domain"              TEXT NOT NULL,
  "selector"            TEXT NOT NULL,

  -- Stored alongside so a restore can verify the pair still matches what DNS
  -- publishes before writing anything to a host. A backup that does not match
  -- the published record is worse than no backup: restoring it produces
  -- signatures that fail everywhere, silently.
  "publicKey"           TEXT NOT NULL,
  "privateKeyEncrypted" TEXT NOT NULL,

  -- Where it was read from. Null once that server is gone, which is exactly
  -- the case this table exists for.
  "serverId"            TEXT,

  "backedUpAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- Set when the published DNS record was last confirmed to match this key.
  "verifiedAt"          TIMESTAMP(3),
  "createdAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  -- One row per (domain, selector). Rotation introduces a new selector rather
  -- than replacing a key in place, so the old one remains available for as
  -- long as mail signed with it is still in flight.
  CONSTRAINT "dkim_key_domain_selector_key" UNIQUE ("organizationId", "domain", "selector")
);

CREATE INDEX IF NOT EXISTS "dkim_key_organizationId_idx" ON "dkim_key"("organizationId");
CREATE INDEX IF NOT EXISTS "dkim_key_domainId_idx"       ON "dkim_key"("domainId");
CREATE INDEX IF NOT EXISTS "dkim_key_serverId_idx"       ON "dkim_key"("serverId");

DO $$ BEGIN
  ALTER TABLE "dkim_key" ADD CONSTRAINT "dkim_key_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "dkim_key" ADD CONSTRAINT "dkim_key_domainId_fkey"
    FOREIGN KEY ("domainId") REFERENCES "domain"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Deliberately ON DELETE SET NULL, not CASCADE. Deleting the server must not
-- delete the backup of the keys that were on it.
DO $$ BEGIN
  ALTER TABLE "dkim_key" ADD CONSTRAINT "dkim_key_serverId_fkey"
    FOREIGN KEY ("serverId") REFERENCES "server"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

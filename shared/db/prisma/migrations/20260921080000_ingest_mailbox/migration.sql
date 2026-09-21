-- Mailboxes this platform reads reports from, kept apart from sending mailboxes.
--
-- Every domain has published `rua=mailto:dmarc@<domain>` since provisioning and
-- no such mailbox has ever existed, so every DMARC aggregate report Google,
-- Microsoft and Yahoo have sent was discarded. `postmaster@` and `abuse@` are
-- absent too, which RFC 2142 requires and several receivers score against.
--
-- These deliberately do NOT go in `inbox`. That table is counted as sending
-- capacity by the density audit, the rotation planner, the Smartlead sync and
-- every bounce-rate denominator; adding 225 non-sending addresses would corrupt
-- the exact metrics this work exists to repair.
CREATE TABLE IF NOT EXISTS "ingest_mailbox" (
  "id"                    TEXT PRIMARY KEY,
  "organizationId"        TEXT NOT NULL,
  "address"               TEXT NOT NULL,
  "role"                  TEXT NOT NULL,
  "domainId"              TEXT,
  "serverId"              TEXT,

  "imapHost"              TEXT,
  "imapPort"              INTEGER NOT NULL DEFAULT 993,
  -- Encrypted with the platform ENCRYPTION_KEY. Unlike mailbox_auth's
  -- Dovecot-verifiable hash, this one has to be replayable to log in.
  "imapPasswordEncrypted" TEXT,

  "lastPolledAt"          TIMESTAMP(3),
  "lastUid"               INTEGER,
  "lastError"             TEXT,

  "active"                BOOLEAN NOT NULL DEFAULT true,
  "createdAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "ingest_mailbox_organizationId_address_key"
  ON "ingest_mailbox"("organizationId", "address");
CREATE INDEX IF NOT EXISTS "ingest_mailbox_organizationId_idx"
  ON "ingest_mailbox"("organizationId");
CREATE INDEX IF NOT EXISTS "ingest_mailbox_role_idx" ON "ingest_mailbox"("role");
CREATE INDEX IF NOT EXISTS "ingest_mailbox_active_idx" ON "ingest_mailbox"("active");

DO $$ BEGIN
  ALTER TABLE "ingest_mailbox" ADD CONSTRAINT "ingest_mailbox_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organization"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ingest_mailbox" ADD CONSTRAINT "ingest_mailbox_domainId_fkey"
    FOREIGN KEY ("domainId") REFERENCES "domain"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- SET NULL, not CASCADE: losing the host must not erase the record of which
-- report addresses exist and what they were polling.
DO $$ BEGIN
  ALTER TABLE "ingest_mailbox" ADD CONSTRAINT "ingest_mailbox_serverId_fkey"
    FOREIGN KEY ("serverId") REFERENCES "server"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

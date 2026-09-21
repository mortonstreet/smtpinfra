-- DMARC aggregate and SMTP TLS reporting.
--
-- All 74 authenticated domains already publish `rua=mailto:dmarc@<domain>` and
-- `ingest_mailbox` now holds a real mailbox behind every one of them. Nothing
-- has ever read them, so the reports receivers have been sending are sitting
-- unopened: the platform publishes a feedback address and then discards the
-- feedback.
--
-- Two tables per report type rather than one with a JSON column. The whole
-- point of ingesting these is to answer "which source IP is failing alignment
-- for which domain, and is it ours", which is a per-record question; a JSON
-- blob would make every one of those queries a scan.

-- ===========================================================================
-- DMARC aggregate (RFC 7489 Appendix C)
-- ===========================================================================
CREATE TABLE IF NOT EXISTS "dmarc_report" (
  "id"             TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  -- Null when the report names a domain we do not have a row for. The report
  -- is still worth keeping: a report for a domain we no longer own is exactly
  -- how you find out someone else is sending as it.
  "domainId"       TEXT,

  "orgName"        TEXT NOT NULL,
  "orgEmail"       TEXT,
  "reportId"       TEXT NOT NULL,
  "dateRangeBegin" TIMESTAMP(3) NOT NULL,
  "dateRangeEnd"   TIMESTAMP(3) NOT NULL,

  "policyDomain"   TEXT NOT NULL,
  "policyP"        TEXT,
  "policySp"       TEXT,
  "policyPct"      INTEGER,
  "policyAdkim"    TEXT,
  "policyAspf"     TEXT,

  -- Rolled up at ingest. The per-record rows remain the source of truth; these
  -- exist so a dashboard listing 90 days of reports does not aggregate a few
  -- hundred thousand record rows to draw one line.
  "totalMessages"   INTEGER NOT NULL DEFAULT 0,
  "passingMessages" INTEGER NOT NULL DEFAULT 0,
  "failingMessages" INTEGER NOT NULL DEFAULT 0,
  -- The split that decides the remedy. A failure from an IP we own is our
  -- misconfiguration and we fix the sender; a failure from an IP we do not own
  -- is someone sending as us and we tighten the policy. Same row shape,
  -- opposite response, so the distinction is resolved at ingest while the
  -- estate's IP list is at hand rather than re-derived at read time.
  "failingKnown"    INTEGER NOT NULL DEFAULT 0,
  "failingUnknown"  INTEGER NOT NULL DEFAULT 0,

  "receivedAt"      TIMESTAMP(3) NOT NULL,
  "ingestMailboxId" TEXT,
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "dmarc_report_org_reportId_key"
    UNIQUE ("organizationId", "orgName", "reportId")
);

CREATE INDEX IF NOT EXISTS "dmarc_report_organizationId_idx" ON "dmarc_report"("organizationId");
CREATE INDEX IF NOT EXISTS "dmarc_report_domainId_idx"       ON "dmarc_report"("domainId");
CREATE INDEX IF NOT EXISTS "dmarc_report_policyDomain_idx"   ON "dmarc_report"("policyDomain");
CREATE INDEX IF NOT EXISTS "dmarc_report_dateRangeBegin_idx" ON "dmarc_report"("dateRangeBegin");
-- Drives the only alert this table can raise on its own.
CREATE INDEX IF NOT EXISTS "dmarc_report_failingUnknown_idx"
  ON "dmarc_report"("organizationId", "failingUnknown")
  WHERE "failingUnknown" > 0;

CREATE TABLE IF NOT EXISTS "dmarc_report_record" (
  "id"             TEXT PRIMARY KEY,
  "reportRowId"    TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,

  "sourceIp"       TEXT NOT NULL,
  "count"          INTEGER NOT NULL DEFAULT 0,

  -- Evaluated policy: what the receiver decided.
  "disposition"    TEXT,
  "dkimResult"     TEXT,
  "spfResult"      TEXT,

  "headerFrom"     TEXT,

  -- Auth results: what actually happened, which is not the same thing. A
  -- message can have `dkimResult=pass` in the evaluated policy from an
  -- override while its auth result is a fail.
  "dkimDomain"     TEXT,
  "dkimSelector"   TEXT,
  "dkimAuthResult" TEXT,
  "spfDomain"      TEXT,
  "spfAuthResult"  TEXT,

  -- Resolved at ingest against the estate's own IPs, never at read time.
  "isKnownSource"  BOOLEAN NOT NULL DEFAULT FALSE,
  -- DMARC passes when *either* identifier aligns and passes.
  "aligned"        BOOLEAN NOT NULL DEFAULT FALSE,

  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "dmarc_report_record_reportRowId_idx"    ON "dmarc_report_record"("reportRowId");
CREATE INDEX IF NOT EXISTS "dmarc_report_record_organizationId_idx" ON "dmarc_report_record"("organizationId");
CREATE INDEX IF NOT EXISTS "dmarc_report_record_sourceIp_idx"       ON "dmarc_report_record"("sourceIp");
CREATE INDEX IF NOT EXISTS "dmarc_report_record_unaligned_idx"
  ON "dmarc_report_record"("organizationId", "isKnownSource")
  WHERE "aligned" = FALSE;

DO $$ BEGIN
  ALTER TABLE "dmarc_report" ADD CONSTRAINT "dmarc_report_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "dmarc_report" ADD CONSTRAINT "dmarc_report_domainId_fkey"
    FOREIGN KEY ("domainId") REFERENCES "domain"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "dmarc_report" ADD CONSTRAINT "dmarc_report_ingestMailboxId_fkey"
    FOREIGN KEY ("ingestMailboxId") REFERENCES "ingest_mailbox"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "dmarc_report_record" ADD CONSTRAINT "dmarc_report_record_reportRowId_fkey"
    FOREIGN KEY ("reportRowId") REFERENCES "dmarc_report"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "dmarc_report_record" ADD CONSTRAINT "dmarc_report_record_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ===========================================================================
-- SMTP TLS reporting (RFC 8460) — JSON, not XML, and a different shape
-- ===========================================================================
CREATE TABLE IF NOT EXISTS "tlsrpt_report" (
  "id"             TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "domainId"       TEXT,

  "orgName"        TEXT NOT NULL,
  "contactInfo"    TEXT,
  "reportId"       TEXT NOT NULL,
  "dateRangeBegin" TIMESTAMP(3) NOT NULL,
  "dateRangeEnd"   TIMESTAMP(3) NOT NULL,

  "policyDomain"   TEXT NOT NULL,
  -- sts | tlsa | no-policy-found
  "policyType"     TEXT,

  "totalSuccessful" INTEGER NOT NULL DEFAULT 0,
  "totalFailed"     INTEGER NOT NULL DEFAULT 0,

  "receivedAt"      TIMESTAMP(3) NOT NULL,
  "ingestMailboxId" TEXT,
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "tlsrpt_report_org_reportId_key"
    UNIQUE ("organizationId", "orgName", "reportId")
);

CREATE INDEX IF NOT EXISTS "tlsrpt_report_organizationId_idx" ON "tlsrpt_report"("organizationId");
CREATE INDEX IF NOT EXISTS "tlsrpt_report_domainId_idx"       ON "tlsrpt_report"("domainId");
CREATE INDEX IF NOT EXISTS "tlsrpt_report_policyDomain_idx"   ON "tlsrpt_report"("policyDomain");
CREATE INDEX IF NOT EXISTS "tlsrpt_report_dateRangeBegin_idx" ON "tlsrpt_report"("dateRangeBegin");

CREATE TABLE IF NOT EXISTS "tlsrpt_failure" (
  "id"                  TEXT PRIMARY KEY,
  "reportRowId"         TEXT NOT NULL,
  "organizationId"      TEXT NOT NULL,

  -- starttls-not-supported, certificate-expired, certificate-host-mismatch,
  -- validation-failure, … The whole value of TLS-RPT is that these name the
  -- fault precisely, so it is stored as given rather than bucketed.
  "resultType"          TEXT NOT NULL,
  "sendingMtaIp"        TEXT,
  "receivingMxHostname" TEXT,
  "receivingIp"         TEXT,
  "failedSessionCount"  INTEGER NOT NULL DEFAULT 0,
  "additionalInfo"      TEXT,

  "createdAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "tlsrpt_failure_reportRowId_idx"    ON "tlsrpt_failure"("reportRowId");
CREATE INDEX IF NOT EXISTS "tlsrpt_failure_organizationId_idx" ON "tlsrpt_failure"("organizationId");
CREATE INDEX IF NOT EXISTS "tlsrpt_failure_resultType_idx"     ON "tlsrpt_failure"("resultType");

DO $$ BEGIN
  ALTER TABLE "tlsrpt_report" ADD CONSTRAINT "tlsrpt_report_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "tlsrpt_report" ADD CONSTRAINT "tlsrpt_report_domainId_fkey"
    FOREIGN KEY ("domainId") REFERENCES "domain"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "tlsrpt_report" ADD CONSTRAINT "tlsrpt_report_ingestMailboxId_fkey"
    FOREIGN KEY ("ingestMailboxId") REFERENCES "ingest_mailbox"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "tlsrpt_failure" ADD CONSTRAINT "tlsrpt_failure_reportRowId_fkey"
    FOREIGN KEY ("reportRowId") REFERENCES "tlsrpt_report"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "tlsrpt_failure" ADD CONSTRAINT "tlsrpt_failure_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- The poller's bookmark. `lastUid` already exists; this records the highest
-- UID whose *parse* succeeded, which is not the same as the highest fetched:
-- a report we could not parse must not be skipped forever by a bookmark that
-- moved past it.
ALTER TABLE "ingest_mailbox" ADD COLUMN IF NOT EXISTS "lastParsedUid" INTEGER;

-- Unibox read-path performance.
--
-- Message direction was derived at read time with
--   lower("fromAddress") IN (SELECT lower("email") FROM "inbox" WHERE ...)
-- which is not indexable, so the Inbox view, the thread list's direction
-- column, and all four stats counters each sequentially scanned every row the
-- org had ever received. Store the direction at write time instead, and add
-- the composite indexes the read path actually needs.
--
-- Safe to run against a live table: the column has a default, the backfill is
-- batched by the caller, and the indexes are built CONCURRENTLY.

-- 1. Direction column. Default false so existing rows are valid immediately
--    and inserts from older code keep working.
ALTER TABLE "inbound_email"
  ADD COLUMN IF NOT EXISTS "isOutbound" BOOLEAN NOT NULL DEFAULT false;

-- 2. Backfill. Run this in batches on a large table - see
--    scripts/backfill-is-outbound.sql for the chunked version.
UPDATE "inbound_email" e
SET "isOutbound" = true
WHERE e."isOutbound" = false
  AND EXISTS (
    SELECT 1 FROM "inbox" i
    WHERE i."organizationId" = e."organizationId"
      AND lower(i."email") = lower(e."fromAddress")
  );

-- 3. Indexes for the unibox read path.
--    CONCURRENTLY cannot run inside a transaction block; if this migration is
--    applied by a tool that wraps it in one, run this section separately.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "inbound_email_thread_recent_idx"
  ON "inbound_email" ("threadId", "receivedAt" DESC, "createdAt" DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS "inbound_email_org_direction_thread_idx"
  ON "inbound_email" ("organizationId", "isOutbound", "isArchived", "threadId");

CREATE INDEX CONCURRENTLY IF NOT EXISTS "inbound_email_org_direction_read_idx"
  ON "inbound_email" ("organizationId", "isOutbound", "isArchived", "isRead");

CREATE INDEX CONCURRENTLY IF NOT EXISTS "email_thread_org_archived_recent_idx"
  ON "email_thread" ("organizationId", "isArchived", "lastEmailAt" DESC);

-- 4. Refresh planner statistics so the new indexes are used immediately.
ANALYZE "inbound_email";
ANALYZE "email_thread";

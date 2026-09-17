-- Unibox read-path indexes.
--
-- Message direction used to be derived at read time with
--   lower("fromAddress") IN (SELECT lower("email") FROM "inbox" WHERE ...)
-- which no index can serve, so the Inbox view, the thread list's direction
-- column, and every stats counter sequentially scanned the org's whole mail
-- history. The Inbox count query measured 2,351ms on production and ran twice
-- per page load.
--
-- `inbound_email.direction` already exists and is set from the IMAP folder the
-- message was read from, so this only needs the composite indexes that let the
-- read path use it, plus one for the per-thread "latest message" lateral.
--
-- Every statement is idempotent and non-blocking: these indexes were applied to
-- production on 2026-09-16 ahead of this migration, and CONCURRENTLY does not
-- take a write lock. CREATE INDEX CONCURRENTLY cannot run inside a transaction
-- block, so if the applying tool wraps migrations in one, run this file outside
-- it.

CREATE INDEX CONCURRENTLY IF NOT EXISTS "inbound_email_thread_recent_idx"
  ON "inbound_email" ("threadId", "receivedAt" DESC, "createdAt" DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS "inbound_email_org_dir_thread_idx"
  ON "inbound_email" ("organizationId", "direction", "isArchived", "threadId");

CREATE INDEX CONCURRENTLY IF NOT EXISTS "inbound_email_org_dir_read_idx"
  ON "inbound_email" ("organizationId", "direction", "isArchived", "isRead");

CREATE INDEX CONCURRENTLY IF NOT EXISTS "email_thread_org_archived_recent_idx"
  ON "email_thread" ("organizationId", "isArchived", "lastEmailAt" DESC);

-- Let the planner see the new indexes immediately rather than waiting for
-- autovacuum; without this the first queries still choose a sequential scan.
ANALYZE "inbound_email";
ANALYZE "email_thread";

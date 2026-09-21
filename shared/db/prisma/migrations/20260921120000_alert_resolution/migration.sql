-- Give alerts a way to close.
--
-- `reputation_alert` has `acknowledgedAt` and nothing else: a human can say "I
-- saw this", but neither a person nor a job can say "this is no longer true".
-- So nothing ever has. The panel is carrying 221 open alerts — 202
-- `auth_failure` and 19 `blacklist_added` — dating from April to August, for
-- conditions that were fixed months ago.
--
-- That is not a data cleanup problem. An alert list that only grows is an
-- alert list nobody reads, which is the same as having no alerting at all, and
-- deleting the 221 rows without adding this column would put the next 221
-- there by Christmas.
--
-- `resolvedBy` distinguishes the two ways one closes. A reconciler that sees
-- the condition gone closes it automatically; a human closes the ones no job
-- can observe. Conflating them hides whether the automation is actually
-- working.
ALTER TABLE "reputation_alert" ADD COLUMN IF NOT EXISTS "resolvedAt"  TIMESTAMP(3);
ALTER TABLE "reputation_alert" ADD COLUMN IF NOT EXISTS "resolvedBy"  TEXT;
ALTER TABLE "reputation_alert" ADD COLUMN IF NOT EXISTS "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Every query that matters asks for the open ones. Partial, because the closed
-- rows are history and grow without bound.
CREATE INDEX IF NOT EXISTS "reputation_alert_open_idx"
  ON "reputation_alert"("organizationId", "type", "resourceId")
  WHERE "resolvedAt" IS NULL;

CREATE INDEX IF NOT EXISTS "reputation_alert_resolvedAt_idx"
  ON "reputation_alert"("resolvedAt");

-- Index the two bounce_log.metadata keys that three services group by.
--
-- `infrastructure-alert.service.ts` (per-provider spike alerts, the daily
-- deliverability snapshot, and the 45-day timeseries) and
-- `bounce-attribution.service.ts` all filter and group on
-- metadata->>'receiver' and metadata->>'reason'. Until now those expressions
-- were unindexed, which did not matter because the column was always '{}' —
-- every row matched nothing and the planner never had work to do.
--
-- Now that the live path writes them, these become the hot path for the
-- alert panel that renders on every login.
CREATE INDEX IF NOT EXISTS "bounce_log_receiver_idx"
  ON "bounce_log" (("metadata"->>'receiver'));

CREATE INDEX IF NOT EXISTS "bounce_log_reason_idx"
  ON "bounce_log" (("metadata"->>'reason'));

-- The timeseries and snapshot queries are always time-bounded as well, so the
-- common shape is (createdAt, receiver). A composite covers the range scan and
-- the grouping together.
CREATE INDEX IF NOT EXISTS "bounce_log_createdAt_receiver_idx"
  ON "bounce_log" ("createdAt", ("metadata"->>'receiver'));

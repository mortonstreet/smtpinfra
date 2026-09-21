-- Cache which provider runs a recipient domain's mail.
--
-- Classifying a send by provider needs an MX lookup, because most recipients
-- are corporate domains on Workspace or Microsoft 365 and are indistinguishable
-- from anything else by suffix. Measured on this estate: a batch of 3,000 sends
-- names 2,630 distinct recipient domains — nearly one per recipient — so the
-- lookup count tracks the send count rather than being amortised across it.
--
-- Without this table the 96,848-row backfill spends over two hours in DNS, and
-- the daily job repeats a large share of that work forever. With it, a domain
-- is resolved once and every later send to it is free.
--
-- `receiver` is stored rather than the raw MX hosts because the classification
-- is what callers want, and `mxHosts` is kept beside it so a change to the
-- signature table can be re-applied to the cache without re-querying DNS.
CREATE TABLE IF NOT EXISTS "recipient_domain" (
  "domain"     TEXT PRIMARY KEY,
  -- Google | Microsoft | Yahoo/AOL | other | unknown
  "receiver"   TEXT NOT NULL,
  "mxHosts"    TEXT[],
  "resolvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- `unknown` rows are re-tried on a schedule; the rest are not. A domain whose
-- nameservers were down during the backfill should not be stuck as unknown
-- forever, but a domain confirmed on Workspace does not need re-asking.
CREATE INDEX IF NOT EXISTS "recipient_domain_unknown_idx"
  ON "recipient_domain"("resolvedAt")
  WHERE "receiver" = 'unknown';

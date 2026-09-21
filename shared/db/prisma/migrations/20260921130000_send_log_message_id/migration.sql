-- One send-log row per Message-ID.
--
-- `email_send_log` held zero rows, so nothing had ever inserted into it and
-- nothing had ever needed this. It is about to be backfilled from the 96,848
-- outbound messages the IMAP worker has mirrored into `inbound_email`, in
-- resumable batches — and every deliverability rate in the platform divides by
-- this table. Without a unique key, a retried batch or two overlapping runs
-- would double the denominator and halve every rate, silently.
--
-- Partial on `messageId IS NOT NULL` because the column is nullable: a future
-- real send path may write a row before it has a Message-ID, and those must not
-- all collide on NULL.
CREATE UNIQUE INDEX IF NOT EXISTS "email_send_log_org_messageId_key"
  ON "email_send_log"("organizationId", "messageId")
  WHERE "messageId" IS NOT NULL;

-- The projection asks "which outbound mirrors have no send-log row yet" once
-- per batch, as a NOT EXISTS on exactly this pair.
CREATE INDEX IF NOT EXISTS "inbound_email_outbound_messageId_idx"
  ON "inbound_email"("organizationId", "messageId")
  WHERE "direction" = 'outbound' AND "messageId" IS NOT NULL;

-- Bounce attribution looks up sends by recipient inside a time window.
CREATE INDEX IF NOT EXISTS "email_send_log_org_toEmail_sentAt_idx"
  ON "email_send_log"("organizationId", "toEmail", "sentAt");

-- And finds the bounces that have not been linked yet.
CREATE INDEX IF NOT EXISTS "bounce_log_unattributed_idx"
  ON "bounce_log"("organizationId", "createdAt")
  WHERE "emailSendLogId" IS NULL;

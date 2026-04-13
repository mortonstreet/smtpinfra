-- Allow multiple separate conversations with the same contact.
DROP INDEX IF EXISTS "email_thread_organizationId_contactEmail_key";

CREATE INDEX IF NOT EXISTS "email_thread_organizationId_contactEmail_idx"
  ON "email_thread"("organizationId", "contactEmail");

-- Repair threads that previously collapsed multiple standalone root emails
-- into one conversation only because the contact address matched.
CREATE TEMP TABLE "_unibox_thread_split" ON COMMIT DROP AS
WITH root_emails AS (
  SELECT
    e.*,
    row_number() OVER (
      PARTITION BY e."threadId"
      ORDER BY e."receivedAt", e."createdAt", e."id"
    ) AS root_number
  FROM "inbound_email" e
  WHERE e."inReplyTo" IS NULL
     OR NOT EXISTS (
      SELECT 1
      FROM "inbound_email" parent
      WHERE parent."organizationId" = e."organizationId"
        AND parent."messageId" IS NOT NULL
        AND parent."messageId" = e."inReplyTo"
    )
),
roots_to_split AS (
  SELECT *
  FROM root_emails
  WHERE root_number > 1
)
SELECT
  concat('thread_', md5(r."id" || ':' || r."threadId")) AS "newThreadId",
  r."id" AS "rootEmailId",
  r."messageId" AS "rootMessageId",
  r."organizationId",
  CASE
    WHEN lower(r."fromAddress") IN (
      SELECT lower(i."email")
      FROM "inbox" i
      WHERE i."organizationId" = r."organizationId"
    )
      THEN lower(coalesce(nullif(r."toAddress", ''), r."fromAddress"))
    ELSE lower(r."fromAddress")
  END AS "contactEmail",
  r."receivedAt" AS "lastEmailAt",
  r."leadId",
  CASE
    WHEN r."campaignId" IS NULL THEN ARRAY[]::TEXT[]
    ELSE ARRAY[r."campaignId"]
  END AS "campaignIds"
FROM roots_to_split r;

INSERT INTO "email_thread" (
  "id",
  "organizationId",
  "contactEmail",
  "contactName",
  "lastEmailAt",
  "emailCount",
  "unreadCount",
  "isStarred",
  "isArchived",
  "isImportant",
  "isSnoozed",
  "isTracked",
  "leadId",
  "campaignIds",
  "createdAt",
  "updatedAt"
)
SELECT
  s."newThreadId",
  s."organizationId",
  s."contactEmail",
  NULL,
  s."lastEmailAt",
  0,
  0,
  false,
  false,
  false,
  false,
  true,
  s."leadId",
  s."campaignIds",
  now(),
  now()
FROM "_unibox_thread_split" s
ON CONFLICT ("id") DO NOTHING;

UPDATE "inbound_email" e
SET "threadId" = s."newThreadId"
FROM "_unibox_thread_split" s
WHERE e."organizationId" = s."organizationId"
  AND (
    e."id" = s."rootEmailId"
    OR (
      s."rootMessageId" IS NOT NULL
      AND e."inReplyTo" = s."rootMessageId"
    )
  );

WITH thread_counts AS (
  SELECT
    e."threadId",
    count(*)::int AS "emailCount",
    count(*) FILTER (WHERE e."isRead" = false)::int AS "unreadCount",
    max(e."receivedAt") AS "lastEmailAt",
    array_remove(array_agg(DISTINCT e."campaignId"), NULL) AS "campaignIds",
    (array_remove(array_agg(DISTINCT e."leadId"), NULL))[1] AS "leadId"
  FROM "inbound_email" e
  GROUP BY e."threadId"
)
UPDATE "email_thread" t
SET
  "emailCount" = c."emailCount",
  "unreadCount" = c."unreadCount",
  "lastEmailAt" = c."lastEmailAt",
  "campaignIds" = coalesce(c."campaignIds", ARRAY[]::TEXT[]),
  "leadId" = coalesce(t."leadId", c."leadId"),
  "updatedAt" = now()
FROM thread_counts c
WHERE t."id" = c."threadId";

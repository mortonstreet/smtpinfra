-- Normalize server identity before enforcing uniqueness.
UPDATE "server"
SET
    "hostname" = lower(trim(trailing '.' from btrim("hostname"))),
    "ipAddress" = btrim("ipAddress"),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE
    "hostname" <> lower(trim(trailing '.' from btrim("hostname")))
    OR "ipAddress" <> btrim("ipAddress");

-- Merge existing duplicate server rows, preserving dependent records.
CREATE TEMP TABLE "_server_merge_map" ON COMMIT DROP AS
WITH RECURSIVE edges AS (
    SELECT
        s1.id AS source_id,
        s2.id AS target_id
    FROM "server" s1
    INNER JOIN "server" s2
        ON s1."organizationId" = s2."organizationId"
        AND (
            s1."hostname" = s2."hostname"
            OR s1."ipAddress" = s2."ipAddress"
        )
),
connected(root_id, id) AS (
    SELECT id, id
    FROM "server"

    UNION

    SELECT connected.root_id, edges.target_id
    FROM connected
    INNER JOIN edges ON edges.source_id = connected.id
),
components AS (
    SELECT
        id,
        min(root_id) AS component_id
    FROM connected
    GROUP BY id
),
server_scores AS (
    SELECT
        s.id,
        c.component_id,
        (
            SELECT count(*)::int
            FROM "domain" d
            WHERE d."serverId" = s.id
        ) + (
            SELECT count(*)::int
            FROM "inbox" i
            WHERE i."serverId" = s.id
        ) + (
            SELECT count(*)::int
            FROM "ip_address" ip
            WHERE ip."serverId" = s.id
        ) AS related_count,
        CASE s.status
            WHEN 'connected' THEN 4
            WHEN 'healthy' THEN 4
            WHEN 'warning' THEN 3
            WHEN 'degraded' THEN 2
            WHEN 'error' THEN 1
            ELSE 0
        END AS status_rank,
        s."createdAt"
    FROM "server" s
    INNER JOIN components c ON c.id = s.id
),
ranked AS (
    SELECT
        id,
        first_value(id) OVER (
            PARTITION BY component_id
            ORDER BY related_count DESC, status_rank DESC, "createdAt" ASC, id ASC
        ) AS keeper_id
    FROM server_scores
)
SELECT
    id AS duplicate_id,
    keeper_id
FROM ranked
WHERE id <> keeper_id;

UPDATE "ip_address" ip
SET
    "serverId" = m.keeper_id,
    "updatedAt" = CURRENT_TIMESTAMP
FROM "_server_merge_map" m
WHERE ip."serverId" = m.duplicate_id;

UPDATE "domain" d
SET
    "serverId" = m.keeper_id,
    "updatedAt" = CURRENT_TIMESTAMP
FROM "_server_merge_map" m
WHERE d."serverId" = m.duplicate_id;

UPDATE "inbox" i
SET
    "serverId" = m.keeper_id,
    "updatedAt" = CURRENT_TIMESTAMP
FROM "_server_merge_map" m
WHERE i."serverId" = m.duplicate_id;

UPDATE "provisioning_job" p
SET
    "serverId" = m.keeper_id,
    "updatedAt" = CURRENT_TIMESTAMP
FROM "_server_merge_map" m
WHERE p."serverId" = m.duplicate_id;

UPDATE "deliverability_signal" ds
SET "serverId" = m.keeper_id
FROM "_server_merge_map" m
WHERE ds."serverId" = m.duplicate_id;

DELETE FROM "server" s
USING "_server_merge_map" m
WHERE s.id = m.duplicate_id;

CREATE UNIQUE INDEX "server_organizationId_hostname_key" ON "server"("organizationId", "hostname");
CREATE UNIQUE INDEX "server_organizationId_ipAddress_key" ON "server"("organizationId", "ipAddress");

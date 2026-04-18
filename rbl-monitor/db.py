from __future__ import annotations

from collections import defaultdict
from datetime import datetime
import json
from typing import Any
from urllib.parse import quote

import asyncpg

from models import CheckResult, EventType, TargetCreate, TargetType

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS monitored_targets (
    id              SERIAL PRIMARY KEY,
    value           TEXT NOT NULL UNIQUE,
    type            TEXT NOT NULL CHECK (type IN ('ip', 'domain')),
    label           TEXT,
    active          BOOLEAN DEFAULT true,
    organization_id TEXT,
    client_id       TEXT,
    metadata        JSONB DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS blacklist_status (
    target          TEXT NOT NULL,
    target_type     TEXT NOT NULL CHECK (target_type IN ('ip', 'domain')),
    rbl             TEXT NOT NULL,
    listed          BOOLEAN NOT NULL,
    status          TEXT NOT NULL DEFAULT 'clean'
        CHECK (status IN ('listed', 'clean', 'error')),
    response        TEXT,
    error           TEXT,
    response_time_ms INTEGER,
    last_checked    TIMESTAMPTZ NOT NULL,
    first_listed_at TIMESTAMPTZ,
    PRIMARY KEY (target, rbl)
);

CREATE TABLE IF NOT EXISTS blacklist_events (
    id          SERIAL PRIMARY KEY,
    target      TEXT NOT NULL,
    target_type TEXT NOT NULL CHECK (target_type IN ('ip', 'domain')),
    rbl         TEXT NOT NULL,
    event       TEXT NOT NULL CHECK (event IN ('listed', 'delisted')),
    response    TEXT,
    detected_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS alert_log (
    id       SERIAL PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES blacklist_events(id),
    channel  TEXT NOT NULL,
    sent_at  TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE monitored_targets
    ADD COLUMN IF NOT EXISTS organization_id TEXT,
    ADD COLUMN IF NOT EXISTS client_id TEXT,
    ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;

ALTER TABLE blacklist_status
    ADD COLUMN IF NOT EXISTS target_type TEXT CHECK (target_type IN ('ip', 'domain')),
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'clean'
        CHECK (status IN ('listed', 'clean', 'error')),
    ADD COLUMN IF NOT EXISTS response_time_ms INTEGER,
    ADD COLUMN IF NOT EXISTS first_listed_at TIMESTAMPTZ;

ALTER TABLE blacklist_events
    ADD COLUMN IF NOT EXISTS target_type TEXT CHECK (target_type IN ('ip', 'domain'));

CREATE INDEX IF NOT EXISTS idx_mt_active ON monitored_targets(active);
CREATE INDEX IF NOT EXISTS idx_mt_org ON monitored_targets(organization_id);
CREATE INDEX IF NOT EXISTS idx_bs_target ON blacklist_status(target);
CREATE INDEX IF NOT EXISTS idx_bs_listed ON blacklist_status(listed) WHERE listed = true;
CREATE INDEX IF NOT EXISTS idx_be_target ON blacklist_events(target);
CREATE INDEX IF NOT EXISTS idx_be_detected ON blacklist_events(detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_be_event ON blacklist_events(event);
CREATE UNIQUE INDEX IF NOT EXISTS idx_alert_event_channel ON alert_log(event_id, channel);
"""


DELIST_URLS = {
    "Spamhaus ZEN": "https://www.spamhaus.org/lookup/?searchterm={target}",
    "Spamhaus SBL": "https://www.spamhaus.org/lookup/?searchterm={target}",
    "Spamhaus XBL": "https://www.spamhaus.org/lookup/?searchterm={target}",
    "Spamhaus PBL": "https://www.spamhaus.org/lookup/?searchterm={target}",
    "Spamhaus AuthBL": "https://www.spamhaus.org/lookup/?searchterm={target}",
    "Spamhaus DBL": "https://www.spamhaus.org/lookup/?searchterm={target}",
    "Spamhaus ZRD": "https://www.spamhaus.org/lookup/?searchterm={target}",
    "Barracuda": "https://www.barracudacentral.org/rbl/removal-request",
    "UCEPROTECT L1": "http://www.uceprotect.net/en/rblcheck.php?ipr={target}",
    "UCEPROTECT L2": "http://www.uceprotect.net/en/rblcheck.php?ipr={target}",
    "UCEPROTECT L3": "http://www.uceprotect.net/en/rblcheck.php?ipr={target}",
    "SpamCop": "https://www.spamcop.net/bl.shtml?{target}",
    "Blocklist.de": "https://www.blocklist.de/en/rbldns.html",
    "Mailspike BL": "https://mailspike.net/iplookup.html?ip={target}",
    "PSBL": "http://psbl.org/listing?ip={target}",
    "Lashback UBL": "https://www.lashback.com/unsubscribe/",
    "Backscatterer": "https://www.uceprotect.net/en/rblcheck.php?ipr={target}",
    "Abusix Black": "https://lookup.abusix.com/{target}",
    "Abusix Exploit": "https://lookup.abusix.com/{target}",
    "Abusix AuthBL": "https://lookup.abusix.com/{target}",
    "Abusix Domain Black": "https://lookup.abusix.com/{target}",
    "ivmSIP": "https://www.invaluement.com/lookup/?item={target}",
    "ivmSIP/24": "https://www.invaluement.com/lookup/?item={target}",
    "ivmURI": "https://www.invaluement.com/lookup/?item={target}",
    "URIBL Black": "https://uribl.com/lookup.shtml?domain={target}",
    "SURBL Multi": "https://www.surbl.org/surbl-analysis?d={target}",
}


async def run_schema(conn: asyncpg.Connection) -> None:
    await conn.execute(SCHEMA_SQL)


def get_delist_url(target: str, rbl: str) -> str | None:
    template = DELIST_URLS.get(rbl)
    if not template:
        return None
    return template.replace("{target}", quote(target, safe=""))


def event_for_transition(prev_listed: bool | None, status: str) -> EventType | None:
    if status == "error":
        return None
    if status == "listed" and prev_listed is not True:
        return "listed"
    if status == "clean" and prev_listed is True:
        return "delisted"
    return None


async def upsert_target(conn: asyncpg.Connection, target: TargetCreate) -> dict[str, Any]:
    row = await conn.fetchrow(
        """
        INSERT INTO monitored_targets
            (value, type, label, organization_id, client_id, metadata, active)
        VALUES ($1, $2, $3, $4, $5, $6::jsonb, true)
        ON CONFLICT (value) DO UPDATE SET
            type = EXCLUDED.type,
            label = COALESCE(EXCLUDED.label, monitored_targets.label),
            organization_id = COALESCE(monitored_targets.organization_id, EXCLUDED.organization_id),
            client_id = COALESCE(monitored_targets.client_id, EXCLUDED.client_id),
            metadata = monitored_targets.metadata || EXCLUDED.metadata,
            active = true
        RETURNING id, value, type, label, active, organization_id, client_id, metadata, created_at
        """,
        target.value,
        target.type,
        target.label,
        target.organization_id,
        target.client_id,
        json.dumps(target.metadata),
    )
    return dict(row)


async def bulk_upsert_targets(
    conn: asyncpg.Connection,
    targets: list[dict[str, Any]],
    organization_id: str | None = None,
    client_id: str | None = None,
) -> int:
    inserted = 0
    for target in targets:
        result = await conn.execute(
            """
            INSERT INTO monitored_targets
                (value, type, label, organization_id, client_id, metadata)
            VALUES ($1, $2, $3, $4, $5, $6::jsonb)
            ON CONFLICT (value) DO NOTHING
            """,
            target["value"],
            target["type"],
            target.get("label"),
            organization_id,
            client_id,
            "{}",
        )
        if result == "INSERT 0 1":
            inserted += 1
    return inserted


async def list_active_targets(
    conn: asyncpg.Connection,
    target_type: TargetType | None = None,
    organization_id: str | None = None,
) -> list[dict[str, Any]]:
    filters = ["active = true"]
    args: list[Any] = []
    if target_type:
        args.append(target_type)
        filters.append(f"type = ${len(args)}")
    if organization_id:
        args.append(organization_id)
        filters.append(
            f"(organization_id IS NULL OR organization_id = ${len(args)})"
        )

    where = " AND ".join(filters)
    rows = await conn.fetch(
        f"""
        SELECT id, value, type, label, active, organization_id, client_id, metadata, created_at
        FROM monitored_targets
        WHERE {where}
        ORDER BY type, value
        """,
        *args,
    )
    return [dict(row) for row in rows]


async def list_all_targets(
    conn: asyncpg.Connection,
    organization_id: str | None = None,
) -> list[dict[str, Any]]:
    args: list[Any] = []
    where = ""
    if organization_id:
        args.append(organization_id)
        where = "WHERE organization_id IS NULL OR organization_id = $1"

    rows = await conn.fetch(
        f"""
        SELECT id, value, type, label, active, organization_id, client_id, metadata, created_at
        FROM monitored_targets
        {where}
        ORDER BY active DESC, type, value
        """,
        *args,
    )
    return [dict(row) for row in rows]


async def deactivate_target(conn: asyncpg.Connection, target: str) -> bool:
    result = await conn.execute(
        """
        UPDATE monitored_targets
        SET active = false
        WHERE value = $1
        """,
        target,
    )
    return result == "UPDATE 1"


async def deactivate_organization_target(
    conn: asyncpg.Connection,
    target: str,
    organization_id: str,
) -> bool:
    result = await conn.execute(
        """
        UPDATE monitored_targets
        SET active = false
        WHERE value = $1
          AND (organization_id IS NULL OR organization_id = $2)
        """,
        target,
        organization_id,
    )
    return result == "UPDATE 1"


async def save_results_and_detect_changes(
    conn: asyncpg.Connection,
    results: list[CheckResult],
) -> list[dict[str, Any]]:
    new_events: list[dict[str, Any]] = []

    async with conn.transaction():
        for result in results:
            previous = await conn.fetchrow(
                """
                SELECT listed, status, response, first_listed_at
                FROM blacklist_status
                WHERE target = $1 AND rbl = $2
                """,
                result.target,
                result.rbl,
            )
            prev_listed = previous["listed"] if previous else None

            if result.status == "error":
                if previous:
                    await conn.execute(
                        """
                        UPDATE blacklist_status
                        SET error = $3, response_time_ms = $4, last_checked = $5
                        WHERE target = $1 AND rbl = $2
                        """,
                        result.target,
                        result.rbl,
                        result.error,
                        result.response_time_ms,
                        result.checked_at,
                    )
                else:
                    await conn.execute(
                        """
                        INSERT INTO blacklist_status
                            (target, target_type, rbl, listed, status, response, error, response_time_ms, last_checked)
                        VALUES ($1, $2, $3, false, 'error', null, $4, $5, $6)
                        """,
                        result.target,
                        result.target_type,
                        result.rbl,
                        result.error,
                        result.response_time_ms,
                        result.checked_at,
                    )
                continue

            first_listed_at = None
            if result.status == "listed":
                first_listed_at = (
                    previous["first_listed_at"]
                    if previous and previous["listed"]
                    else result.checked_at
                )

            await conn.execute(
                """
                INSERT INTO blacklist_status
                    (target, target_type, rbl, listed, status, response, error, response_time_ms, last_checked, first_listed_at)
                VALUES ($1, $2, $3, $4, $5, $6, null, $7, $8, $9)
                ON CONFLICT (target, rbl) DO UPDATE SET
                    target_type = EXCLUDED.target_type,
                    listed = EXCLUDED.listed,
                    status = EXCLUDED.status,
                    response = EXCLUDED.response,
                    error = null,
                    response_time_ms = EXCLUDED.response_time_ms,
                    last_checked = EXCLUDED.last_checked,
                    first_listed_at = EXCLUDED.first_listed_at
                """,
                result.target,
                result.target_type,
                result.rbl,
                result.listed,
                result.status,
                result.response,
                result.response_time_ms,
                result.checked_at,
                first_listed_at,
            )

            event_type = event_for_transition(prev_listed, result.status)
            if event_type:
                event_id = await conn.fetchval(
                    """
                    INSERT INTO blacklist_events
                        (target, target_type, rbl, event, response, detected_at)
                    VALUES ($1, $2, $3, $4, $5, $6)
                    RETURNING id
                    """,
                    result.target,
                    result.target_type,
                    result.rbl,
                    event_type,
                    result.response,
                    result.checked_at,
                )
                new_events.append(
                    {
                        "event_id": event_id,
                        "target": result.target,
                        "target_type": result.target_type,
                        "rbl": result.rbl,
                        "event": event_type,
                        "response": result.response,
                    }
                )

    return new_events


async def get_status(
    conn: asyncpg.Connection,
    abusix_enabled: bool,
    rbls_total: int,
    ip_rbls_total: int,
    domain_rbls_total: int,
    rbl_names: list[str],
    organization_id: str | None = None,
) -> dict[str, Any]:
    targets = await list_active_targets(conn, organization_id=organization_id)
    target_values = [target["value"] for target in targets]

    if not target_values:
        return {
            "summary": {
                "ips_clean": 0,
                "ips_total": 0,
                "ips_listed": 0,
                "domains_clean": 0,
                "domains_total": 0,
                "domains_listed": 0,
                "active_listings": 0,
                "last_checked": None,
                "abusix_enabled": abusix_enabled,
                "rbls_total": rbls_total,
                "ip_rbls_total": ip_rbls_total,
                "domain_rbls_total": domain_rbls_total,
            },
            "listings": [],
            "targets": [],
        }

    rows = await conn.fetch(
        """
        SELECT target, target_type, rbl, listed, status, response, error,
               last_checked, first_listed_at
        FROM blacklist_status
        WHERE target = ANY($1::text[])
          AND rbl = ANY($2::text[])
        """,
        target_values,
        rbl_names,
    )

    by_target: dict[str, list[asyncpg.Record]] = defaultdict(list)
    for row in rows:
        by_target[row["target"]].append(row)

    event_rows = await conn.fetch(
        """
        SELECT DISTINCT ON (target, rbl)
            target, rbl, detected_at
        FROM blacklist_events
        WHERE event = 'listed'
          AND target = ANY($1::text[])
          AND rbl = ANY($2::text[])
        ORDER BY target, rbl, detected_at DESC
        """,
        target_values,
        rbl_names,
    )
    detected_map = {
        (row["target"], row["rbl"]): row["detected_at"] for row in event_rows
    }

    target_summaries: list[dict[str, Any]] = []
    listings: list[dict[str, Any]] = []
    last_checked: datetime | None = None
    totals = {
        "ip": {"total": 0, "listed": 0},
        "domain": {"total": 0, "listed": 0},
    }

    for target in targets:
        target_rows = by_target[target["value"]]
        listed_rows = [row for row in target_rows if row["listed"]]
        error_count = sum(1 for row in target_rows if row["error"])
        target_last_checked = max(
            [row["last_checked"] for row in target_rows], default=None
        )
        if target_last_checked and (
            last_checked is None or target_last_checked > last_checked
        ):
            last_checked = target_last_checked

        totals[target["type"]]["total"] += 1
        if listed_rows:
            totals[target["type"]]["listed"] += 1

        target_summaries.append(
            {
                "value": target["value"],
                "type": target["type"],
                "label": target["label"],
                "listed_on": [row["rbl"] for row in listed_rows],
                "listed_count": len(listed_rows),
                "error_count": error_count,
                "clean": len(listed_rows) == 0,
                "last_checked": target_last_checked,
            }
        )

        for row in listed_rows:
            listings.append(
                {
                    "target": row["target"],
                    "type": row["target_type"],
                    "rbl": row["rbl"],
                    "response": row["response"],
                    "detected_at": detected_map.get((row["target"], row["rbl"]))
                    or row["first_listed_at"],
                    "delist_url": get_delist_url(row["target"], row["rbl"]),
                }
            )

    return {
        "summary": {
            "ips_clean": totals["ip"]["total"] - totals["ip"]["listed"],
            "ips_total": totals["ip"]["total"],
            "ips_listed": totals["ip"]["listed"],
            "domains_clean": totals["domain"]["total"] - totals["domain"]["listed"],
            "domains_total": totals["domain"]["total"],
            "domains_listed": totals["domain"]["listed"],
            "active_listings": len(listings),
            "last_checked": last_checked,
            "abusix_enabled": abusix_enabled,
            "rbls_total": rbls_total,
            "ip_rbls_total": ip_rbls_total,
            "domain_rbls_total": domain_rbls_total,
        },
        "listings": listings,
        "targets": target_summaries,
    }


async def get_target_status(
    conn: asyncpg.Connection,
    target: str,
    rbl_names: list[str],
    organization_id: str | None = None,
) -> dict[str, Any] | None:
    if organization_id:
        target_row = await conn.fetchrow(
            """
            SELECT value, type, label
            FROM monitored_targets
            WHERE value = $1
              AND active = true
              AND (organization_id IS NULL OR organization_id = $2)
            """,
            target,
            organization_id,
        )
    else:
        target_row = await conn.fetchrow(
            """
            SELECT value, type, label
            FROM monitored_targets
            WHERE value = $1 AND active = true
            """,
            target,
        )
    if not target_row:
        return None

    rows = await conn.fetch(
        """
        SELECT rbl, listed, status, response, error, response_time_ms, last_checked
        FROM blacklist_status
        WHERE target = $1
        """,
        target,
    )
    row_map = {row["rbl"]: row for row in rows}
    rbls = []
    last_checked = None
    listed_count = 0
    error_count = 0

    for rbl in rbl_names:
        row = row_map.get(rbl)
        if not row:
            rbls.append(
                {
                    "rbl": rbl,
                    "status": "unknown",
                    "listed": False,
                    "response": None,
                    "error": None,
                    "last_checked": None,
                    "response_time_ms": None,
                    "delist_url": get_delist_url(target, rbl),
                }
            )
            continue

        if row["listed"]:
            listed_count += 1
        if row["error"]:
            error_count += 1
        if row["last_checked"] and (
            last_checked is None or row["last_checked"] > last_checked
        ):
            last_checked = row["last_checked"]

        rbls.append(
            {
                "rbl": rbl,
                "status": row["status"],
                "listed": row["listed"],
                "response": row["response"],
                "error": row["error"],
                "last_checked": row["last_checked"],
                "response_time_ms": row["response_time_ms"],
                "delist_url": get_delist_url(target, rbl),
            }
        )

    return {
        "target": target_row["value"],
        "type": target_row["type"],
        "label": target_row["label"],
        "clean": listed_count == 0,
        "listed_count": listed_count,
        "error_count": error_count,
        "last_checked": last_checked,
        "rbls": rbls,
    }


async def get_events(
    conn: asyncpg.Connection,
    limit: int = 50,
    event_type: EventType | None = None,
    organization_id: str | None = None,
) -> list[dict[str, Any]]:
    organization_filter = """
      AND target IN (
          SELECT value
          FROM monitored_targets
          WHERE active = true
            AND (organization_id IS NULL OR organization_id = $3)
      )
    """

    if event_type and organization_id:
        rows = await conn.fetch(
            f"""
            SELECT id, target, target_type, rbl, event, response, detected_at
            FROM blacklist_events
            WHERE event = $1
            {organization_filter}
            ORDER BY detected_at DESC
            LIMIT $2
            """,
            event_type,
            limit,
            organization_id,
        )
    elif event_type:
        rows = await conn.fetch(
            """
            SELECT id, target, target_type, rbl, event, response, detected_at
            FROM blacklist_events
            WHERE event = $1
            ORDER BY detected_at DESC
            LIMIT $2
            """,
            event_type,
            limit,
        )
    elif organization_id:
        rows = await conn.fetch(
            f"""
            SELECT id, target, target_type, rbl, event, response, detected_at
            FROM blacklist_events
            WHERE true
            {organization_filter.replace('$3', '$2')}
            ORDER BY detected_at DESC
            LIMIT $1
            """,
            limit,
            organization_id,
        )
    else:
        rows = await conn.fetch(
            """
            SELECT id, target, target_type, rbl, event, response, detected_at
            FROM blacklist_events
            ORDER BY detected_at DESC
            LIMIT $1
            """,
            limit,
        )
    return [dict(row) for row in rows]

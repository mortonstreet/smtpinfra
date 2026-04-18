from __future__ import annotations

import asyncio
import ipaddress
import logging
import os
import time
from typing import Literal

import asyncpg
from fastapi import FastAPI, HTTPException, Query, Request

from alerter import send_alerts
from checker import check_target, rbl_catalog
from db import (
    deactivate_target,
    deactivate_organization_target,
    get_delist_url,
    get_events,
    get_status,
    get_target_status,
    list_active_targets,
    list_all_targets,
    run_schema,
    save_results_and_detect_changes,
    upsert_target,
)
from discovery import run_discovery
from models import (
    CheckSummary,
    DiscoverResponse,
    MonitorStatusResponse,
    SeedDomainsRequest,
    TargetCreate,
    TargetStatusResponse,
)

app = FastAPI(title="RBL Monitor")

pool: asyncpg.Pool | None = None
dqs_key = ""
abusix_key: str | None = None
logger = logging.getLogger("rbl_monitor.main")


def configure_logging() -> None:
    level_name = os.environ.get("LOG_LEVEL", "INFO").upper()
    level = getattr(logging, level_name, logging.INFO)
    logging.basicConfig(
        level=level,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )


def _pool() -> asyncpg.Pool:
    if pool is None:
        raise RuntimeError("Database pool is not initialized")
    return pool


def _catalog_total() -> int:
    return _ip_catalog_total() + _domain_catalog_total()


def _catalog_names() -> list[str]:
    return [
        rbl.name
        for target_type in ("ip", "domain")
        for rbl in rbl_catalog(target_type, dqs_key, abusix_key)
    ]


def _ip_catalog_total() -> int:
    return len(rbl_catalog("ip", dqs_key, abusix_key))


def _domain_catalog_total() -> int:
    return len(rbl_catalog("domain", dqs_key, abusix_key))


def _infer_target_type(target: str) -> Literal["ip", "domain"]:
    try:
        ipaddress.ip_address(target)
        return "ip"
    except ValueError:
        return "domain"


async def _save_check_results(results) -> list[dict]:
    async with _pool().acquire() as conn:
        events = await save_results_and_detect_changes(conn, results)
    await send_alerts(_pool(), events)
    return events


async def _check_target_rows(target_rows: list[dict], concurrency: int = 80) -> CheckSummary:
    all_results = []
    events: list[dict] = []
    started_at = time.perf_counter()

    logger.info(
        "Starting RBL check batch target_count=%s concurrency=%s",
        len(target_rows),
        concurrency,
    )

    for target in target_rows:
        results = await check_target(
            target["value"],
            target["type"],
            dqs_key=dqs_key,
            abusix_key=abusix_key,
            concurrency=concurrency,
        )
        all_results.extend(results)
        events.extend(await _save_check_results(results))

    summary = CheckSummary(
        checked_targets=len(target_rows),
        checked_rbls=len(all_results),
        listed=sum(1 for result in all_results if result.listed),
        errors=sum(1 for result in all_results if result.error),
        new_events=len(events),
        events=events,
        results=[
            {
                "target": result.target,
                "type": result.target_type,
                "rbl": result.rbl,
                "status": result.status,
                "listed": result.listed,
                "response": result.response,
                "error": result.error,
                "last_checked": result.checked_at,
                "response_time_ms": result.response_time_ms,
                "delist_url": get_delist_url(result.target, result.rbl),
            }
            for result in all_results
        ],
    )
    logger.info(
        "Finished RBL check batch target_count=%s checked_rbls=%s listed=%s errors=%s new_events=%s duration_ms=%s",
        summary.checked_targets,
        summary.checked_rbls,
        summary.listed,
        summary.errors,
        summary.new_events,
        round((time.perf_counter() - started_at) * 1000),
    )
    return summary


@app.middleware("http")
async def log_request(request: Request, call_next):
    started_at = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        logger.exception(
            "RBL monitor request failed method=%s path=%s organization_id=%s target_type=%s duration_ms=%s",
            request.method,
            request.url.path,
            request.query_params.get("organization_id"),
            request.query_params.get("target_type"),
            round((time.perf_counter() - started_at) * 1000),
        )
        raise

    logger.info(
        "RBL monitor request completed method=%s path=%s status_code=%s organization_id=%s target_type=%s duration_ms=%s",
        request.method,
        request.url.path,
        response.status_code,
        request.query_params.get("organization_id"),
        request.query_params.get("target_type"),
        round((time.perf_counter() - started_at) * 1000),
    )
    return response


@app.on_event("startup")
async def startup() -> None:
    global pool, dqs_key, abusix_key

    configure_logging()
    database_url = os.environ["DATABASE_URL"]
    dqs_key = os.environ["SPAMHAUS_DQS_KEY"]
    abusix_key = os.environ.get("ABUSIX_KEY") or None

    pool = await asyncpg.create_pool(database_url)
    async with pool.acquire() as conn:
        await run_schema(conn)

    logger.info(
        "RBL monitor started dqs_configured=%s abusix_enabled=%s ip_rbls=%s domain_rbls=%s",
        bool(dqs_key),
        abusix_key is not None,
        len(rbl_catalog("ip", dqs_key, abusix_key)),
        len(rbl_catalog("domain", dqs_key, abusix_key)),
    )

    seed = os.environ.get("SEED_DOMAINS", "")
    if seed:
        domains = [domain.strip() for domain in seed.split(",") if domain.strip()]
        async with pool.acquire() as conn:
            existing = await conn.fetchval(
                "SELECT COUNT(*) FROM monitored_targets WHERE active = true"
            )
        if existing == 0 and domains:
            logger.info("Running startup discovery seed_domain_count=%s", len(domains))
            await run_discovery(domains, _pool())


@app.on_event("shutdown")
async def shutdown() -> None:
    if pool is not None:
        await pool.close()


@app.get("/health")
async def health() -> dict:
    return {
        "ok": True,
        "dqs_configured": bool(dqs_key),
        "abusix_enabled": abusix_key is not None,
        "rbls_total": _catalog_total(),
        "ip_rbls_total": _ip_catalog_total(),
        "domain_rbls_total": _domain_catalog_total(),
    }


@app.post("/check", response_model=CheckSummary)
async def run_check(
    target: str | None = None,
    organization_id: str | None = None,
) -> CheckSummary:
    async with _pool().acquire() as conn:
        if target:
            target_row = await conn.fetchrow(
                """
                SELECT value, type
                FROM monitored_targets
                WHERE value = $1 AND active = true
                """,
                target,
            )
            target_rows = [
                dict(target_row)
                if target_row
                else {"value": target, "type": _infer_target_type(target)}
            ]
        else:
            target_rows = await list_active_targets(conn, organization_id=organization_id)

    logger.info(
        "Manual RBL check requested target=%s organization_id=%s resolved_target_count=%s",
        target,
        organization_id,
        len(target_rows),
    )
    return await _check_target_rows(target_rows)


@app.post("/check/infrastructure", response_model=CheckSummary)
async def check_infrastructure(
    target_type: Literal["ip", "domain", "all"] = Query(default="all"),
    organization_id: str | None = None,
) -> CheckSummary:
    selected_type = None if target_type == "all" else target_type
    async with _pool().acquire() as conn:
        target_rows = await list_active_targets(
            conn,
            target_type=selected_type,
            organization_id=organization_id,
        )
    logger.info(
        "Infrastructure RBL check requested target_type=%s organization_id=%s resolved_target_count=%s",
        target_type,
        organization_id,
        len(target_rows),
    )
    return await _check_target_rows(target_rows)


@app.post("/check/infrastructure/ips", response_model=CheckSummary)
async def check_infrastructure_ips(
    organization_id: str | None = None,
) -> CheckSummary:
    return await check_infrastructure(target_type="ip", organization_id=organization_id)


@app.post("/check/infrastructure/all", response_model=CheckSummary)
async def check_infrastructure_all(
    organization_id: str | None = None,
) -> CheckSummary:
    return await check_infrastructure(target_type="all", organization_id=organization_id)


@app.get("/status", response_model=MonitorStatusResponse)
async def status(organization_id: str | None = None) -> dict:
    async with _pool().acquire() as conn:
        return await get_status(
            conn,
            abusix_enabled=abusix_key is not None,
            rbls_total=_catalog_total(),
            ip_rbls_total=_ip_catalog_total(),
            domain_rbls_total=_domain_catalog_total(),
            rbl_names=_catalog_names(),
            organization_id=organization_id,
        )


@app.get("/status/{target}", response_model=TargetStatusResponse)
async def target_status(target: str, organization_id: str | None = None) -> dict:
    target_type = _infer_target_type(target)
    rbl_names = [rbl.name for rbl in rbl_catalog(target_type, dqs_key, abusix_key)]
    async with _pool().acquire() as conn:
        result = await get_target_status(
            conn,
            target,
            rbl_names,
            organization_id=organization_id,
        )
    if not result:
        raise HTTPException(status_code=404, detail="Target not found")
    return result


@app.get("/events")
async def events(
    limit: int = Query(default=50, ge=1, le=500),
    event_type: Literal["listed", "delisted"] | None = None,
    organization_id: str | None = None,
) -> dict:
    async with _pool().acquire() as conn:
        result = await get_events(
            conn,
            limit=limit,
            event_type=event_type,
            rbl_names=_catalog_names(),
            organization_id=organization_id,
        )
    return {"data": result}


@app.get("/targets")
async def targets(organization_id: str | None = None) -> dict:
    async with _pool().acquire() as conn:
        result = await list_all_targets(conn, organization_id=organization_id)
    return {"data": result}


@app.post("/targets")
async def add_target(body: TargetCreate) -> dict:
    async with _pool().acquire() as conn:
        result = await upsert_target(conn, body)
    logger.info(
        "RBL target upserted target=%s target_type=%s organization_id=%s",
        body.value,
        body.type,
        body.organization_id,
    )
    return {"data": result}


@app.delete("/targets/{target}")
async def remove_target(target: str, organization_id: str | None = None) -> dict:
    async with _pool().acquire() as conn:
        success = (
            await deactivate_organization_target(conn, target, organization_id)
            if organization_id
            else await deactivate_target(conn, target)
        )
    if not success:
        raise HTTPException(status_code=404, detail="Target not found")
    return {"success": True}


@app.post("/discover", response_model=DiscoverResponse)
async def discover(body: SeedDomainsRequest) -> dict:
    logger.info(
        "RBL discovery requested domain_count=%s organization_id=%s",
        len(body.domains),
        body.organization_id,
    )
    result = await run_discovery(
        body.domains,
        _pool(),
        organization_id=body.organization_id,
        client_id=body.client_id,
    )
    logger.info(
        "RBL discovery completed discovered=%s inserted=%s organization_id=%s",
        result["discovered"],
        result["inserted"],
        body.organization_id,
    )
    asyncio.create_task(check_infrastructure_all(organization_id=body.organization_id))
    return result


@app.get("/delist/{target}/{rbl}")
async def delist(target: str, rbl: str) -> dict:
    return {"url": get_delist_url(target, rbl)}

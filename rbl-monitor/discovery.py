from __future__ import annotations

import asyncio
import ipaddress
import re
from typing import Any

import aiodns
import asyncpg

from db import bulk_upsert_targets


def _normalize_domain(domain: str) -> str:
    return domain.strip().rstrip(".").lower()


def _txt_value(record: Any) -> str:
    value = getattr(record, "text", record)
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="ignore")
    if isinstance(value, (list, tuple)):
        return "".join(
            part.decode("utf-8", errors="ignore") if isinstance(part, bytes) else str(part)
            for part in value
        )
    return str(value).strip('"')


async def discover_targets_from_domain(
    domain: str,
    resolver: Any,
) -> list[dict[str, str]]:
    domain = _normalize_domain(domain)
    targets: list[dict[str, str]] = []
    seen_ips: set[str] = set()
    seen_domains: set[str] = set()

    async def resolve_a(host: str) -> list[str]:
        try:
            result = await resolver.query(host, "A")
            ips = []
            for item in result:
                ip = item.host
                try:
                    parsed = ipaddress.ip_address(ip)
                    if parsed.version == 4:
                        ips.append(str(parsed))
                except ValueError:
                    continue
            return ips
        except Exception:
            return []

    async def resolve_ptr(ip: str) -> str | None:
        try:
            rev = ".".join(reversed(ip.split("."))) + ".in-addr.arpa"
            result = await resolver.query(rev, "PTR")
            if not result:
                return None
            return _normalize_domain(result[0].name)
        except Exception:
            return None

    async def resolve_txt(host: str) -> list[str]:
        try:
            result = await resolver.query(host, "TXT")
            return [_txt_value(record) for record in result]
        except Exception:
            return []

    def add_ip(ip: str, label: str) -> None:
        if ip not in seen_ips:
            seen_ips.add(ip)
            targets.append({"value": ip, "type": "ip", "label": label})

    def add_domain(value: str, label: str) -> None:
        normalized = _normalize_domain(value)
        if normalized and normalized not in seen_domains:
            seen_domains.add(normalized)
            targets.append({"value": normalized, "type": "domain", "label": label})

    async def add_host_ips(host: str, label_prefix: str) -> None:
        for ip in await resolve_a(host):
            ptr = await resolve_ptr(ip)
            add_ip(ip, f"{label_prefix}: {host} -> {ip} (PTR: {ptr or 'MISSING'})")

    async def parse_spf(host: str, include_depth: int = 0) -> None:
        txt_records = await resolve_txt(host)
        for txt in txt_records:
            if "v=spf1" not in txt.lower():
                continue
            for ip4 in re.findall(r"ip4:([\d./]+)", txt, flags=re.IGNORECASE):
                ip = ip4.split("/")[0]
                try:
                    add_ip(str(ipaddress.ip_address(ip)), f"SPF ip4: {host}")
                except ValueError:
                    continue
            if include_depth >= 1:
                continue
            for include in re.findall(r"include:([^\s]+)", txt, flags=re.IGNORECASE):
                include = _normalize_domain(include)
                add_domain(include, f"SPF include: {host}")
                await parse_spf(include, include_depth + 1)

    add_domain(domain, f"Root domain: {domain}")
    await add_host_ips(domain, "A record")

    try:
        mx_records = await resolver.query(domain, "MX")
        for mx in mx_records:
            host = _normalize_domain(mx.host)
            add_domain(host, f"MX: {domain}")
            await add_host_ips(host, "MX IP")
    except Exception:
        pass

    try:
        ns_records = await resolver.query(domain, "NS")
        for ns in ns_records:
            host = _normalize_domain(ns.host)
            add_domain(host, f"NS: {domain}")
            await add_host_ips(host, "NS IP")
    except Exception:
        pass

    await parse_spf(domain)

    return targets


async def run_discovery(
    seed_domains: list[str],
    pool: asyncpg.Pool,
    organization_id: str | None = None,
    client_id: str | None = None,
) -> dict:
    resolver = aiodns.DNSResolver()
    try:
        discovered_batches = await asyncio.gather(
            *(discover_targets_from_domain(domain, resolver) for domain in seed_domains)
        )
    finally:
        if hasattr(resolver, "cancel"):
            resolver.cancel()

    all_targets = [target for batch in discovered_batches for target in batch]

    async with pool.acquire() as conn:
        inserted = await bulk_upsert_targets(
            conn,
            all_targets,
            organization_id=organization_id,
            client_id=client_id,
        )

    return {
        "discovered": len(all_targets),
        "inserted": inserted,
        "targets": all_targets,
    }

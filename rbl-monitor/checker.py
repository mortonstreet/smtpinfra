from __future__ import annotations

import asyncio
import ipaddress
import logging
import time
from datetime import datetime, timezone
from typing import Any

import aiodns

from models import CheckResult, LookupResult, RblDefinition, TargetType

SPAMHAUS_ERROR_PREFIX = "127.255.255."
DNSBL_RESPONSE_PREFIX = "127."
DNSBL_BLOCKED_RESPONSE = "127.0.0.1"
logger = logging.getLogger("rbl_monitor.checker")


def _with_optional_abusix(
    rbls: list[tuple[str, str]],
    abusix_key: str | None,
) -> list[tuple[str, str]]:
    if not abusix_key:
        return [
            (host, name)
            for host, name in rbls
            if "ABUSIX_KEY_PLACEHOLDER" not in host
        ]

    return [
        (host.replace("ABUSIX_KEY_PLACEHOLDER", abusix_key), name)
        for host, name in rbls
    ]


def build_ip_rbls(
    dqs_key: str,
    abusix_key: str | None = None,
) -> list[RblDefinition]:
    rbls = [
        (f"{{rev}}.{dqs_key}.zen.dq.spamhaus.net", "Spamhaus ZEN"),
        (f"{{rev}}.{dqs_key}.sbl.dq.spamhaus.net", "Spamhaus SBL"),
        (f"{{rev}}.{dqs_key}.xbl.dq.spamhaus.net", "Spamhaus XBL"),
        (f"{{rev}}.{dqs_key}.pbl.dq.spamhaus.net", "Spamhaus PBL"),
        (f"{{rev}}.{dqs_key}.authbl.dq.spamhaus.net", "Spamhaus AuthBL"),
        ("{rev}.ABUSIX_KEY_PLACEHOLDER.black.mail.abusix.zone", "Abusix Black"),
        (
            "{rev}.ABUSIX_KEY_PLACEHOLDER.exploit.mail.abusix.zone",
            "Abusix Exploit",
        ),
        (
            "{rev}.ABUSIX_KEY_PLACEHOLDER.authbl.mail.abusix.zone",
            "Abusix AuthBL",
        ),
        ("{rev}.b.barracudacentral.org", "Barracuda"),
        ("{rev}.bl.spamcop.net", "SpamCop"),
        ("{rev}.dnsbl-1.uceprotect.net", "UCEPROTECT L1"),
        ("{rev}.dnsbl-2.uceprotect.net", "UCEPROTECT L2"),
        ("{rev}.dnsbl-3.uceprotect.net", "UCEPROTECT L3"),
        ("{rev}.ips.backscatterer.org", "Backscatterer"),
        ("{rev}.bl.blocklist.de", "Blocklist.de"),
        ("{rev}.bl.mailspike.net", "Mailspike BL"),
        ("{rev}.z.mailspike.net", "Mailspike Z"),
        ("{rev}.psbl.surriel.com", "PSBL"),
        ("{rev}.bl.spameatingmonkey.net", "SEM Black"),
        ("{rev}.backscatter.spameatingmonkey.net", "SEM Backscatter"),
        ("{rev}.truncate.gbudb.net", "Truncate"),
        ("{rev}.dnsbl.spfbl.net", "SPFBL"),
        ("{rev}.ubl.lashback.com", "Lashback UBL"),
        ("{rev}.b.hostkarma.junkemailfilter.com", "Hostkarma Black"),
        ("{rev}.bogons.cymru.com", "Cymru Bogons"),
        ("{rev}.drone.abuse.ch", "Drone BL"),
        ("{rev}.torexit.dan.me.uk", "DAN Tor"),
        ("{rev}.dnsbl.zapbl.net", "ZapBL"),
        ("{rev}.dnsbl.cobion.com", "IBM DNS BL"),
        ("{rev}.bl.nordspam.com", "Nordspam BL"),
    ]

    return [
        RblDefinition(host_template=host, name=name, target_type="ip")
        for host, name in _with_optional_abusix(rbls, abusix_key)
    ]


def build_domain_rbls(
    dqs_key: str,
    abusix_key: str | None = None,
) -> list[RblDefinition]:
    rbls = [
        (f"{{domain}}.{dqs_key}.dbl.dq.spamhaus.net", "Spamhaus DBL"),
        (f"{{domain}}.{dqs_key}.zrd.dq.spamhaus.net", "Spamhaus ZRD"),
        (
            "{domain}.ABUSIX_KEY_PLACEHOLDER.dblack.mail.abusix.zone",
            "Abusix Domain Black",
        ),
        ("{domain}.black.uribl.com", "URIBL Black"),
        ("{domain}.grey.uribl.com", "URIBL Grey"),
        ("{domain}.red.uribl.com", "URIBL Red"),
        ("{domain}.multi.uribl.com", "URIBL Multi"),
        ("{domain}.multi.surbl.org", "SURBL Multi"),
        ("{domain}.jp.surbl.org", "SURBL JP"),
        ("{domain}.ab.surbl.org", "SURBL AB"),
        ("{domain}.cr.surbl.org", "SURBL CR"),
        ("{domain}.dbl.nordspam.com", "Nordspam DBL"),
        ("{domain}.fresh.spameatingmonkey.net", "SEM FRESH"),
        ("{domain}.uribl.spameatingmonkey.net", "SEM URI"),
        ("{domain}.urired.spameatingmonkey.net", "SEM URIRED"),
        # SORBS RHSBL (badconf / nomail) removed 2026-09-21. Proofpoint shut
        # SORBS down on 2024-06-05 and emptied the zones, so every query
        # returned NXDOMAIN -- which this checker reads as "clean". A dead zone
        # can only ever contribute a false pass, so it is worse than absent.
        ("{domain}.b.hostkarma.junkemailfilter.com", "Hostkarma Domain"),
        ("{domain}.dnsbl.spfbl.net", "SPFBL Domain"),
    ]

    return [
        RblDefinition(host_template=host, name=name, target_type="domain")
        for host, name in _with_optional_abusix(rbls, abusix_key)
    ]


def reverse_ip(ip: str) -> str:
    parsed = ipaddress.ip_address(ip)
    if parsed.version != 4:
        raise ValueError("Only IPv4 RBL lookups are supported")
    return ".".join(reversed(ip.split(".")))


async def dns_lookup(
    resolver: Any,
    fqdn: str,
    rbl: RblDefinition | None = None,
) -> LookupResult:
    started_at = time.perf_counter()

    def elapsed_ms() -> int:
        return max(0, round((time.perf_counter() - started_at) * 1000))

    try:
        result = await resolver.query(fqdn, "A")
        addresses = [answer.host for answer in result]

        if any(address.startswith(SPAMHAUS_ERROR_PREFIX) for address in addresses):
            error_code = next(
                address
                for address in addresses
                if address.startswith(SPAMHAUS_ERROR_PREFIX)
            )
            return LookupResult(
                status="error",
                error=f"ratelimit:{error_code}",
                response_time_ms=elapsed_ms(),
            )

        if (
            rbl
            and rbl.target_type == "domain"
            and DNSBL_BLOCKED_RESPONSE in addresses
        ):
            source_name = f":{rbl.name}" if rbl else ""
            return LookupResult(
                status="error",
                error=f"access_blocked{source_name}:{DNSBL_BLOCKED_RESPONSE}",
                response_time_ms=elapsed_ms(),
            )

        invalid = next(
            (
                address
                for address in addresses
                if not address.startswith(DNSBL_RESPONSE_PREFIX)
            ),
            None,
        )
        if invalid:
            return LookupResult(
                status="error",
                error=f"invalid_response:{invalid}",
                response_time_ms=elapsed_ms(),
            )

        return LookupResult(
            status="listed",
            response=addresses[0],
            error=None,
            response_time_ms=elapsed_ms(),
        )

    except aiodns.error.DNSError as exc:
        if exc.args and exc.args[0] == 4:
            return LookupResult(
                status="clean",
                response=None,
                error=None,
                response_time_ms=elapsed_ms(),
            )
        code = exc.args[0] if exc.args else "unknown"
        return LookupResult(
            status="error",
            response=None,
            error=f"dns_error:{code}",
            response_time_ms=elapsed_ms(),
        )
    except Exception as exc:
        return LookupResult(
            status="error",
            response=None,
            error=f"error:{exc}",
            response_time_ms=elapsed_ms(),
        )


def _make_lookup_host(target: str, target_type: TargetType, rbl: RblDefinition) -> str:
    if target_type == "ip":
        return rbl.host_template.replace("{rev}", reverse_ip(target))
    return rbl.host_template.replace("{domain}", target.rstrip(".").lower())


def redact_lookup_host(
    fqdn: str,
    dqs_key: str,
    abusix_key: str | None = None,
) -> str:
    redacted = fqdn
    if dqs_key:
        redacted = redacted.replace(dqs_key, "REDACTED")
    if abusix_key:
        redacted = redacted.replace(abusix_key, "REDACTED")
    return redacted


def rbl_catalog(
    target_type: TargetType,
    dqs_key: str,
    abusix_key: str | None,
) -> list[RblDefinition]:
    if target_type == "ip":
        return build_ip_rbls(dqs_key, abusix_key)
    return build_domain_rbls(dqs_key, abusix_key)


async def check_target(
    target: str,
    target_type: TargetType,
    dqs_key: str,
    abusix_key: str | None = None,
    concurrency: int = 80,
    resolver: Any | None = None,
) -> list[CheckResult]:
    if target_type == "ip":
        target = str(ipaddress.ip_address(target))
    else:
        target = target.rstrip(".").lower()

    owns_resolver = resolver is None
    resolver = resolver or aiodns.DNSResolver()
    sem = asyncio.Semaphore(concurrency)
    checked_at = datetime.now(timezone.utc)
    rbls = rbl_catalog(target_type, dqs_key, abusix_key)
    logger.info(
        "Starting RBL target check target=%s target_type=%s rbl_count=%s abusix_enabled=%s",
        target,
        target_type,
        len(rbls),
        abusix_key is not None,
    )

    async def check_one(rbl: RblDefinition) -> CheckResult:
        fqdn = _make_lookup_host(target, target_type, rbl)
        async with sem:
            lookup = await dns_lookup(resolver, fqdn, rbl)
        log_level = logging.DEBUG
        if lookup.status == "error":
            log_level = logging.WARNING
        elif lookup.status == "listed":
            log_level = logging.INFO
        logger.log(
            log_level,
            "RBL lookup completed target=%s target_type=%s rbl=%s status=%s listed=%s response=%s error=%s response_time_ms=%s lookup_host=%s",
            target,
            target_type,
            rbl.name,
            lookup.status,
            lookup.listed,
            lookup.response,
            lookup.error,
            lookup.response_time_ms,
            redact_lookup_host(fqdn, dqs_key, abusix_key),
        )
        return CheckResult(
            target=target,
            target_type=target_type,
            rbl=rbl.name,
            status=lookup.status,
            listed=lookup.listed,
            response=lookup.response,
            error=lookup.error,
            response_time_ms=lookup.response_time_ms,
            checked_at=checked_at,
        )

    try:
        results = await asyncio.gather(*(check_one(rbl) for rbl in rbls))
        logger.info(
            "Finished RBL target check target=%s target_type=%s checked_rbls=%s listed=%s errors=%s",
            target,
            target_type,
            len(results),
            sum(1 for result in results if result.listed),
            sum(1 for result in results if result.error),
        )
        return results
    finally:
        if owns_resolver and hasattr(resolver, "cancel"):
            resolver.cancel()

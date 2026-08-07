import aiodns
import pytest

from checker import (
    build_domain_rbls,
    build_ip_rbls,
    dns_lookup,
    reverse_ip,
)
from models import RblDefinition


class Answer:
    def __init__(self, host: str):
        self.host = host


class FakeResolver:
    def __init__(self, response):
        self.response = response

    async def query(self, fqdn: str, record_type: str):
        if isinstance(self.response, Exception):
            raise self.response
        return [Answer(self.response)]


@pytest.mark.asyncio
async def test_dns_lookup_classifies_listing():
    result = await dns_lookup(FakeResolver("127.0.0.2"), "listed.example")

    assert result.status == "listed"
    assert result.listed is True
    assert result.response == "127.0.0.2"
    assert isinstance(result.response_time_ms, int)


@pytest.mark.asyncio
async def test_dns_lookup_classifies_nxdomain_as_clean():
    result = await dns_lookup(
        FakeResolver(aiodns.error.DNSError(4, "Domain name not found")),
        "clean.example",
    )

    assert result.status == "clean"
    assert result.listed is False
    assert result.error is None
    assert isinstance(result.response_time_ms, int)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "code",
    ["127.255.255.1", "127.255.255.254", "127.255.255.255"],
)
async def test_dns_lookup_classifies_spamhaus_error_codes_as_errors(code):
    result = await dns_lookup(FakeResolver(code), "ratelimit.example")

    assert result.status == "error"
    assert result.listed is False
    assert result.response is None
    assert result.error == f"ratelimit:{code}"
    assert isinstance(result.response_time_ms, int)


@pytest.mark.asyncio
async def test_dns_lookup_rejects_non_dnsbl_response_ips():
    result = await dns_lookup(FakeResolver("10.0.0.1"), "polluted.example")

    assert result.status == "error"
    assert result.listed is False
    assert result.response is None
    assert result.error == "invalid_response:10.0.0.1"
    assert isinstance(result.response_time_ms, int)


@pytest.mark.asyncio
async def test_dns_lookup_classifies_blocked_dnsbl_response_as_error():
    rbl = RblDefinition(
        host_template="{domain}.multi.uribl.com",
        name="URIBL Multi",
        target_type="domain",
    )
    result = await dns_lookup(FakeResolver("127.0.0.1"), "blocked.example", rbl)

    assert result.status == "error"
    assert result.listed is False
    assert result.response is None
    assert result.error == "access_blocked:URIBL Multi:127.0.0.1"
    assert isinstance(result.response_time_ms, int)


@pytest.mark.asyncio
@pytest.mark.parametrize("response", ["127.0.0.2", "127.0.0.64"])
async def test_dns_lookup_keeps_real_dnsbl_listing_responses(response):
    result = await dns_lookup(FakeResolver(response), "listed.example")

    assert result.status == "listed"
    assert result.listed is True
    assert result.response == response
    assert isinstance(result.response_time_ms, int)


@pytest.mark.asyncio
async def test_dns_lookup_classifies_other_dns_errors_as_errors():
    result = await dns_lookup(
        FakeResolver(aiodns.error.DNSError(11, "Could not contact DNS servers")),
        "timeout.example",
    )

    assert result.status == "error"
    assert result.listed is False
    assert result.error == "dns_error:11"
    assert isinstance(result.response_time_ms, int)


def test_reverse_ip_uses_normal_ip_storage_shape():
    assert reverse_ip("87.99.137.177") == "177.137.99.87"


def test_abusix_is_skipped_without_key():
    ip_names = {rbl.name for rbl in build_ip_rbls("dqs-key", None)}
    domain_names = {rbl.name for rbl in build_domain_rbls("dqs-key", None)}

    assert "Abusix Black" not in ip_names
    assert "Abusix Exploit" not in ip_names
    assert "Abusix AuthBL" not in ip_names
    assert "Abusix Domain Black" not in domain_names
    assert "ivmSIP" not in ip_names
    assert "ivmSIP/24" not in ip_names
    assert "ivmURI" not in domain_names
    assert "RATS Spam" not in ip_names
    assert "RATS Dyna" not in ip_names
    assert "RATS NoPtr" not in ip_names
    assert "Sender Score" not in ip_names
    assert "NiX Spam" not in ip_names
    assert "Nordspam DBL" in domain_names
    assert "SEM FRESH" in domain_names
    assert "SEM URI" in domain_names
    assert "SEM URIRED" in domain_names
    assert "SORBS RHSBL BADCONF" in domain_names
    assert "SORBS RHSBL NOMAIL" in domain_names


def test_abusix_key_is_injected_when_present():
    ip_hosts = [rbl.host_template for rbl in build_ip_rbls("dqs-key", "abusix-key")]

    assert any("abusix-key.black.mail.abusix.zone" in host for host in ip_hosts)
    assert all("ABUSIX_KEY_PLACEHOLDER" not in host for host in ip_hosts)

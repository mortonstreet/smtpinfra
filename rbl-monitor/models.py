from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


TargetType = Literal["ip", "domain"]
LookupStatus = Literal["listed", "clean", "error"]
EventType = Literal["listed", "delisted"]


@dataclass(frozen=True)
class RblDefinition:
    host_template: str
    name: str
    target_type: TargetType


@dataclass(frozen=True)
class LookupResult:
    status: LookupStatus
    response: str | None = None
    error: str | None = None
    response_time_ms: int | None = None

    @property
    def listed(self) -> bool:
        return self.status == "listed"


@dataclass(frozen=True)
class CheckResult:
    target: str
    target_type: TargetType
    rbl: str
    status: LookupStatus
    listed: bool
    response: str | None
    error: str | None
    response_time_ms: int | None
    checked_at: datetime


class TargetCreate(BaseModel):
    value: str
    type: TargetType
    label: str | None = None
    organization_id: str | None = None
    client_id: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class SeedDomainsRequest(BaseModel):
    domains: list[str]
    organization_id: str | None = None
    client_id: str | None = None


class StatusSummary(BaseModel):
    ips_clean: int
    ips_total: int
    ips_listed: int
    domains_clean: int
    domains_total: int
    domains_listed: int
    active_listings: int
    last_checked: datetime | None
    abusix_enabled: bool
    rbls_total: int
    ip_rbls_total: int
    domain_rbls_total: int


class ListingResponse(BaseModel):
    target: str
    type: TargetType
    rbl: str
    response: str | None = None
    detected_at: datetime | None = None
    delist_url: str | None = None


class TargetStatusSummary(BaseModel):
    value: str
    type: TargetType
    label: str | None = None
    listed_on: list[str]
    listed_count: int
    error_count: int
    clean: bool
    last_checked: datetime | None = None


class MonitorStatusResponse(BaseModel):
    summary: StatusSummary
    listings: list[ListingResponse]
    targets: list[TargetStatusSummary]


class TargetRblStatus(BaseModel):
    rbl: str
    status: LookupStatus | Literal["unknown"]
    listed: bool
    response: str | None = None
    error: str | None = None
    last_checked: datetime | None = None
    response_time_ms: int | None = None
    delist_url: str | None = None


class TargetStatusResponse(BaseModel):
    target: str
    type: TargetType
    label: str | None = None
    clean: bool
    listed_count: int
    error_count: int
    last_checked: datetime | None
    rbls: list[TargetRblStatus]


class CheckResultResponse(BaseModel):
    target: str
    type: TargetType
    rbl: str
    status: LookupStatus
    listed: bool
    response: str | None = None
    error: str | None = None
    last_checked: datetime
    response_time_ms: int | None = None
    delist_url: str | None = None


class CheckSummary(BaseModel):
    checked_targets: int
    checked_rbls: int
    listed: int
    errors: int
    new_events: int
    events: list[dict[str, Any]]
    results: list[CheckResultResponse] = Field(default_factory=list)


class DiscoverResponse(BaseModel):
    discovered: int
    inserted: int
    targets: list[dict[str, Any]]

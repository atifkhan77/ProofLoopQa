from datetime import datetime
from typing import Annotated, Any, Literal, Self
from uuid import UUID

from pydantic import Field, StringConstraints, model_validator

from app.db.models import ExecutionStatus, GateDecision
from app.schemas.common import Milliseconds, Name, RecordRead, RequestModel, Timestamp

HttpMethod = Literal["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]
HttpStatus = Annotated[int, Field(ge=100, le=599)]


class ApiAssertionCreate(RequestModel):
    endpoint: Annotated[str, StringConstraints(min_length=1, max_length=2048)]
    method: HttpMethod
    expected_status: HttpStatus
    actual_status: HttpStatus | None = None
    """null: there was no response, e.g. a timeout."""
    passed: bool
    latency_ms: Milliseconds | None = None
    error_message: Annotated[str, StringConstraints(max_length=10_000)] | None = None


class ApiAssertionRead(RecordRead):
    execution_id: UUID
    endpoint: str
    method: str
    expected_status: int
    actual_status: int | None
    passed: bool
    latency_ms: int | None
    error_message: str | None


class ReleaseGateCreate(RequestModel):
    """An empty body {} evaluates the strictest gate: every assertion must have passed."""

    name: Name = "Release gate"
    min_pass_rate: Annotated[float, Field(ge=0, le=100)] = 100
    """Percent."""


class ReleaseGateRead(RecordRead):
    project_id: UUID
    execution_id: UUID
    name: str
    min_pass_rate: float
    actual_pass_rate: float
    decision: GateDecision
    evaluated_at: datetime


class ExecutionCreate(RequestModel):
    project_id: UUID
    environment_id: UUID
    triggered_by_user_id: UUID | None = None
    """Default: the caller. Otherwise a user of the same organization."""
    status: ExecutionStatus = ExecutionStatus.PENDING
    duration_ms: Milliseconds | None = None
    summary_json: dict[str, Any] | None = None
    started_at: Timestamp | None = None
    completed_at: Timestamp | None = None
    api_assertions: Annotated[list[ApiAssertionCreate], Field(max_length=1000)] = []

    @model_validator(mode="after")
    def refuse_negative_duration(self) -> Self:
        if self.started_at and self.completed_at and self.completed_at < self.started_at:
            raise ValueError("completed_at cannot be before started_at")
        return self


class ExecutionRead(RecordRead):
    project_id: UUID
    environment_id: UUID
    triggered_by_user_id: UUID | None
    status: ExecutionStatus
    duration_ms: int | None
    summary_json: dict[str, Any] | None
    started_at: datetime | None
    completed_at: datetime | None


class ExecutionDetail(ExecutionRead):
    api_assertions: list[ApiAssertionRead]
    release_gate: ReleaseGateRead | None
    """The latest evaluation; null if the gate was never evaluated."""

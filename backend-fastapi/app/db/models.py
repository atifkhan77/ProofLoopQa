"""The core ProofLoop entities.

Deleting an organization or project deletes everything below it. An environment or execution that
history still refers to cannot be deleted on its own: those two foreign keys have no cascade. They are
deferred to the commit, because an immediate check would also block deleting the whole project.
"""

import enum
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, Enum, ForeignKey, Index, String, Text, UniqueConstraint, func, true
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


class UserRole(enum.StrEnum):
    ADMIN = "admin"
    EDITOR = "editor"
    VIEWER = "viewer"


class ExecutionStatus(enum.StrEnum):
    PENDING = "pending"
    RUNNING = "running"
    PASSED = "passed"
    FAILED = "failed"


class DeliveryStatus(enum.StrEnum):
    SUCCESS = "success"
    FAILED = "failed"


class GateDecision(enum.StrEnum):
    APPROVED = "approved"
    BLOCKED = "blocked"


def pg_enum(cls: type[enum.StrEnum], name: str) -> Enum:
    """Stores the values ("admin"). SQLAlchemy's default is the member names ("ADMIN")."""
    return Enum(cls, name=name, values_callable=lambda members: [member.value for member in members])


def kept_history(target: str) -> ForeignKey:
    """No cascade: the referenced row cannot be deleted while this one exists (see module docstring)."""
    return ForeignKey(target, deferrable=True, initially="DEFERRED")


class RecordMixin:
    """Primary key and timestamps of every table. updated_at is set by the ORM, not by a trigger."""

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4, server_default=func.gen_random_uuid())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class Organization(RecordMixin, Base):
    __tablename__ = "organizations"

    name: Mapped[str] = mapped_column(String(100))
    slug: Mapped[str] = mapped_column(String(100), unique=True, index=True)


class User(RecordMixin, Base):
    __tablename__ = "users"

    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(200))
    hashed_password: Mapped[str] = mapped_column(String(255))
    role: Mapped[UserRole] = mapped_column(pg_enum(UserRole, "user_role"), server_default=UserRole.VIEWER.value)
    is_active: Mapped[bool] = mapped_column(server_default=true())


class Project(RecordMixin, Base):
    __tablename__ = "projects"
    # Keys such as CORE identify a project within its organization; other organizations may reuse them.
    __table_args__ = (UniqueConstraint("organization_id", "key", name="uq_projects_organization_key"),)

    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    key: Mapped[str] = mapped_column(String(20), index=True)
    description: Mapped[str | None] = mapped_column(Text)


class Environment(RecordMixin, Base):
    __tablename__ = "environments"

    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    base_url: Mapped[str] = mapped_column(String(2048))


class TestExecution(RecordMixin, Base):
    __test__ = False  # not a test class, despite the name: pytest would try to collect it
    __tablename__ = "test_executions"
    __table_args__ = (Index(None, "project_id", "status"),)

    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    environment_id: Mapped[uuid.UUID] = mapped_column(kept_history("environments.id"), index=True)
    triggered_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    status: Mapped[ExecutionStatus] = mapped_column(
        pg_enum(ExecutionStatus, "execution_status"), server_default=ExecutionStatus.PENDING.value
    )
    duration_ms: Mapped[int | None]
    summary_json: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ApiAssertion(RecordMixin, Base):
    __tablename__ = "api_assertions"

    execution_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("test_executions.id", ondelete="CASCADE"), index=True)
    endpoint: Mapped[str] = mapped_column(String(2048))
    method: Mapped[str] = mapped_column(String(10))
    expected_status: Mapped[int]
    actual_status: Mapped[int | None]  # NULL: no response, e.g. a timeout
    passed: Mapped[bool]
    latency_ms: Mapped[int | None]
    error_message: Mapped[str | None] = mapped_column(Text)


class ReleaseGate(RecordMixin, Base):
    __tablename__ = "release_gates"
    __table_args__ = (Index(None, "project_id", "decision"),)

    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    execution_id: Mapped[uuid.UUID] = mapped_column(kept_history("test_executions.id"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    min_pass_rate: Mapped[float]  # percent, 0-100
    actual_pass_rate: Mapped[float]  # percent, 0-100
    decision: Mapped[GateDecision] = mapped_column(pg_enum(GateDecision, "gate_decision"))
    evaluated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class WebhookEndpoint(RecordMixin, Base):
    __tablename__ = "webhook_endpoints"

    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    url: Mapped[str] = mapped_column(String(2048))
    secret: Mapped[str] = mapped_column(String(1000))  # encrypted, see app/core/security.py
    event_type: Mapped[str] = mapped_column(String(100), server_default="release_gate.failed")
    is_active: Mapped[bool] = mapped_column(server_default=true())


class WebhookDelivery(RecordMixin, Base):
    """One event for one webhook, with the result of its last attempt."""

    __tablename__ = "webhook_deliveries"

    webhook_endpoint_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("webhook_endpoints.id", ondelete="CASCADE"), index=True
    )
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    execution_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("test_executions.id", ondelete="SET NULL"), index=True
    )
    event_type: Mapped[str] = mapped_column(String(100))
    payload_json: Mapped[dict[str, Any]] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(String(20))  # a DeliveryStatus
    attempt_count: Mapped[int]
    response_status_code: Mapped[int | None]  # NULL: no response, e.g. a timeout
    last_error: Mapped[str | None] = mapped_column(Text)

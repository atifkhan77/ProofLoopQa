"""Test executions with their API assertions and release gates."""

from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import DbSession, Page, error_docs, get_or_404, not_found, paginate
from app.db.models import (
    ApiAssertion,
    Environment,
    ExecutionStatus,
    GateDecision,
    Project,
    ReleaseGate,
    TestExecution,
    User,
)
from app.schemas.common import PaginatedResponse
from app.schemas.execution import (
    ApiAssertionRead,
    ExecutionCreate,
    ExecutionDetail,
    ExecutionRead,
    ReleaseGateCreate,
    ReleaseGateRead,
)

router = APIRouter(prefix="/executions", tags=["executions"])


def check_references(db: Session, body: ExecutionCreate) -> None:
    """The foreign keys only prove that the rows exist, not that they belong to the same tenant."""
    project = get_or_404(db, Project, body.project_id)
    environment = db.get(Environment, body.environment_id)
    if environment is None or environment.project_id != project.id:
        raise not_found("Environment")
    if body.triggered_by_user_id is not None:
        user = db.get(User, body.triggered_by_user_id)
        if user is None or user.organization_id != project.organization_id:
            raise not_found("User")


def load_detail(db: Session, execution: TestExecution) -> ExecutionDetail:
    assertions = db.scalars(
        select(ApiAssertion)
        .where(ApiAssertion.execution_id == execution.id)
        .order_by(ApiAssertion.endpoint, ApiAssertion.method, ApiAssertion.id)
    )
    gate = db.scalar(
        select(ReleaseGate)
        .where(ReleaseGate.execution_id == execution.id)
        .order_by(ReleaseGate.evaluated_at.desc(), ReleaseGate.id)
        .limit(1)
    )
    return ExecutionDetail(
        **ExecutionRead.model_validate(execution).model_dump(),
        api_assertions=[ApiAssertionRead.model_validate(assertion) for assertion in assertions],
        release_gate=ReleaseGateRead.model_validate(gate) if gate else None,
    )


@router.post("", response_model=ExecutionDetail, status_code=status.HTTP_201_CREATED, responses=error_docs(400, 404))
def create_execution(body: ExecutionCreate, db: DbSession) -> ExecutionDetail:
    """Stores the execution and its assertions together, or nothing."""
    check_references(db, body)
    execution = TestExecution(**body.model_dump(exclude={"api_assertions"}))
    db.add(execution)
    db.flush()
    db.add_all(ApiAssertion(execution_id=execution.id, **item.model_dump()) for item in body.api_assertions)
    db.commit()
    return load_detail(db, execution)


@router.get("", response_model=PaginatedResponse[ExecutionRead])
def list_executions(
    project_id: UUID, db: DbSession, page: Page, status: ExecutionStatus | None = None
) -> dict[str, Any]:
    query = select(TestExecution).where(TestExecution.project_id == project_id)
    if status is not None:
        query = query.where(TestExecution.status == status)
    return paginate(db, query, TestExecution, page)


@router.get("/{execution_id}", response_model=ExecutionDetail, responses=error_docs(404))
def get_execution(execution_id: UUID, db: DbSession) -> ExecutionDetail:
    return load_detail(db, get_or_404(db, TestExecution, execution_id))


@router.post(
    "/{execution_id}/release-gate",
    response_model=ReleaseGateRead,
    status_code=status.HTTP_201_CREATED,
    responses=error_docs(404, 409),
)
def evaluate_release_gate(execution_id: UUID, body: ReleaseGateCreate, db: DbSession) -> ReleaseGate:
    """Approves if the share of passed assertions reaches min_pass_rate. Every call adds an evaluation."""
    execution = get_or_404(db, TestExecution, execution_id)
    total, passed = db.execute(
        select(func.count(), func.count().filter(ApiAssertion.passed)).where(ApiAssertion.execution_id == execution.id)
    ).one()
    if total == 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "The execution has no assertions to evaluate")
    pass_rate = 100 * passed / total
    gate = ReleaseGate(
        project_id=execution.project_id,
        execution_id=execution.id,
        name=body.name,
        min_pass_rate=body.min_pass_rate,
        actual_pass_rate=pass_rate,
        decision=GateDecision.APPROVED if pass_rate >= body.min_pass_rate else GateDecision.BLOCKED,
        evaluated_at=datetime.now(UTC),
    )
    db.add(gate)
    db.commit()
    return gate

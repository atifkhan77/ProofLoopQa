"""Test executions with their API assertions and release gates."""

from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, DbSession, Editor, Page, error_docs, get_or_404, not_found, owned, paginate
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
from app.services.webhooks import RELEASE_GATE_FAILED, Event, Webhooks

router = APIRouter(prefix="/executions", tags=["executions"])


def check_references(db: Session, user: User, body: ExecutionCreate) -> None:
    """The foreign keys only prove that the rows exist, not that they belong to the same tenant."""
    project = get_or_404(db, user, Project, body.project_id)
    environment = get_or_404(db, user, Environment, body.environment_id)
    if environment.project_id != project.id:
        raise not_found("Environment")
    if body.triggered_by_user_id is not None:
        get_or_404(db, user, User, body.triggered_by_user_id)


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


@router.post(
    "", response_model=ExecutionDetail, status_code=status.HTTP_201_CREATED, responses=error_docs(400, 403, 404)
)
def create_execution(body: ExecutionCreate, db: DbSession, user: Editor) -> ExecutionDetail:
    """Stores the execution and its assertions together, or nothing."""
    check_references(db, user, body)
    execution = TestExecution(**body.model_dump(exclude={"api_assertions"}))
    execution.triggered_by_user_id = body.triggered_by_user_id or user.id
    db.add(execution)
    db.flush()
    db.add_all(ApiAssertion(execution_id=execution.id, **item.model_dump()) for item in body.api_assertions)
    db.commit()
    return load_detail(db, execution)


@router.get("", response_model=PaginatedResponse[ExecutionRead], responses=error_docs(404))
def list_executions(
    project_id: UUID, db: DbSession, user: CurrentUser, page: Page, status: ExecutionStatus | None = None
) -> dict[str, Any]:
    project = get_or_404(db, user, Project, project_id)
    query = owned(user, TestExecution).where(TestExecution.project_id == project.id)
    if status is not None:
        query = query.where(TestExecution.status == status)
    return paginate(db, query, TestExecution, page)


@router.get("/{execution_id}", response_model=ExecutionDetail, responses=error_docs(404))
def get_execution(execution_id: UUID, db: DbSession, user: CurrentUser) -> ExecutionDetail:
    return load_detail(db, get_or_404(db, user, TestExecution, execution_id))


@router.post(
    "/{execution_id}/release-gate",
    response_model=ReleaseGateRead,
    status_code=status.HTTP_201_CREATED,
    responses=error_docs(403, 404, 409),
)
def evaluate_release_gate(
    execution_id: UUID,
    body: ReleaseGateCreate,
    db: DbSession,
    user: Editor,
    background: BackgroundTasks,
    webhooks: Webhooks,
) -> ReleaseGate:
    """Approves if the share of passed assertions reaches min_pass_rate. Every call adds an evaluation.

    A blocked gate notifies the organization's webhooks after the response.
    """
    execution = get_or_404(db, user, TestExecution, execution_id)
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
    if gate.decision is GateDecision.BLOCKED:
        event = Event(
            type=RELEASE_GATE_FAILED,
            organization_id=user.organization_id,
            project_id=execution.project_id,
            execution_id=execution.id,
            summary={"passed": passed, "failed": total - passed, "decision": gate.decision.value},
        )
        background.add_task(webhooks.dispatch, event)
    return gate

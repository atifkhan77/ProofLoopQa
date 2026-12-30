from typing import Any
from uuid import UUID

from fastapi import APIRouter, status

from app.api.deps import CurrentUser, DbSession, Editor, Page, error_docs, get_or_404, owned, paginate
from app.db.models import Environment, Project
from app.schemas.common import PaginatedResponse
from app.schemas.environment import EnvironmentCreate, EnvironmentRead

router = APIRouter(prefix="/environments", tags=["environments"])


@router.post("", response_model=EnvironmentRead, status_code=status.HTTP_201_CREATED, responses=error_docs(403, 404))
def create_environment(body: EnvironmentCreate, db: DbSession, user: Editor) -> Environment:
    get_or_404(db, user, Project, body.project_id)
    environment = Environment(project_id=body.project_id, name=body.name, base_url=str(body.base_url))
    db.add(environment)
    db.commit()
    return environment


@router.get("", response_model=PaginatedResponse[EnvironmentRead], responses=error_docs(404))
def list_environments(project_id: UUID, db: DbSession, user: CurrentUser, page: Page) -> dict[str, Any]:
    project = get_or_404(db, user, Project, project_id)
    return paginate(db, owned(user, Environment).where(Environment.project_id == project.id), Environment, page)

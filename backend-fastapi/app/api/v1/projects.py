from typing import Any
from uuid import UUID

from fastapi import APIRouter, status
from sqlalchemy import delete

from app.api.deps import (
    Admin,
    CurrentUser,
    DbSession,
    Editor,
    Page,
    error_docs,
    get_or_404,
    owned,
    paginate,
    refuse_other_organization,
)
from app.db.models import Project
from app.schemas.common import PaginatedResponse
from app.schemas.project import ProjectCreate, ProjectRead, ProjectUpdate

router = APIRouter(prefix="/projects", tags=["projects"])


@router.post("", response_model=ProjectRead, status_code=status.HTTP_201_CREATED, responses=error_docs(403, 404, 409))
def create_project(body: ProjectCreate, db: DbSession, user: Editor) -> Project:
    refuse_other_organization(user, body.organization_id)
    project = Project(**body.model_dump(exclude={"organization_id"}), organization_id=user.organization_id)
    db.add(project)
    db.commit()
    return project


@router.get("", response_model=PaginatedResponse[ProjectRead], responses=error_docs(404))
def list_projects(db: DbSession, user: CurrentUser, page: Page, organization_id: UUID | None = None) -> dict[str, Any]:
    """The projects of the caller's organization. organization_id is optional; another one gets 404."""
    refuse_other_organization(user, organization_id)
    return paginate(db, owned(user, Project), Project, page)


@router.get("/{project_id}", response_model=ProjectRead, responses=error_docs(404))
def get_project(project_id: UUID, db: DbSession, user: CurrentUser) -> Project:
    return get_or_404(db, user, Project, project_id)


@router.patch("/{project_id}", response_model=ProjectRead, responses=error_docs(403, 404, 409))
def update_project(project_id: UUID, body: ProjectUpdate, db: DbSession, user: Editor) -> Project:
    project = get_or_404(db, user, Project, project_id, for_update=True)
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(project, field, value)
    db.flush()
    db.refresh(project)  # the database sets updated_at
    db.commit()
    return project


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT, responses=error_docs(403, 404))
def delete_project(project_id: UUID, db: DbSession, user: Admin) -> None:
    """Also deletes the project's environments, executions, assertions and release gates."""
    project = get_or_404(db, user, Project, project_id, for_update=True)
    db.execute(delete(Project).where(Project.id == project.id))
    db.commit()

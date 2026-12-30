from typing import Any
from uuid import UUID

from fastapi import APIRouter, status
from sqlalchemy import delete, select

from app.api.deps import DbSession, Page, error_docs, get_or_404, not_found, paginate
from app.db.models import Organization, Project
from app.schemas.common import PaginatedResponse
from app.schemas.project import ProjectCreate, ProjectRead, ProjectUpdate

router = APIRouter(prefix="/projects", tags=["projects"])


@router.post("", response_model=ProjectRead, status_code=status.HTTP_201_CREATED, responses=error_docs(404, 409))
def create_project(body: ProjectCreate, db: DbSession) -> Project:
    get_or_404(db, Organization, body.organization_id)
    project = Project(**body.model_dump())
    db.add(project)
    db.commit()
    return project


@router.get("", response_model=PaginatedResponse[ProjectRead])
def list_projects(organization_id: UUID, db: DbSession, page: Page) -> dict[str, Any]:
    return paginate(db, select(Project).where(Project.organization_id == organization_id), Project, page)


@router.get("/{project_id}", response_model=ProjectRead, responses=error_docs(404))
def get_project(project_id: UUID, db: DbSession) -> Project:
    return get_or_404(db, Project, project_id)


@router.patch("/{project_id}", response_model=ProjectRead, responses=error_docs(404, 409))
def update_project(project_id: UUID, body: ProjectUpdate, db: DbSession) -> Project:
    project = get_or_404(db, Project, project_id, for_update=True)
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(project, field, value)
    db.flush()
    db.refresh(project)  # the database sets updated_at
    db.commit()
    return project


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT, responses=error_docs(404))
def delete_project(project_id: UUID, db: DbSession) -> None:
    """Also deletes the project's environments, executions, assertions and release gates."""
    deleted = db.scalar(delete(Project).where(Project.id == project_id).returning(Project.id))
    if deleted is None:
        raise not_found("Project")
    db.commit()

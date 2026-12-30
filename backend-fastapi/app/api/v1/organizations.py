from typing import Any
from uuid import UUID

from fastapi import APIRouter, status

from app.api.deps import Admin, CurrentUser, DbSession, Page, error_docs, get_or_404, owned, paginate
from app.db.models import Organization
from app.schemas.common import PaginatedResponse
from app.schemas.organization import OrganizationCreate, OrganizationRead

router = APIRouter(prefix="/organizations", tags=["organizations"])


@router.post("", response_model=OrganizationRead, status_code=status.HTTP_201_CREATED, responses=error_docs(403, 409))
def create_organization(body: OrganizationCreate, db: DbSession, _: Admin) -> Organization:
    """The new organization has no users, and the caller does not get access to it."""
    organization = Organization(**body.model_dump())
    db.add(organization)
    db.commit()
    return organization


@router.get("", response_model=PaginatedResponse[OrganizationRead])
def list_organizations(db: DbSession, user: CurrentUser, page: Page) -> dict[str, Any]:
    """Only the caller's own organization."""
    return paginate(db, owned(user, Organization), Organization, page)


@router.get("/{org_id}", response_model=OrganizationRead, responses=error_docs(404))
def get_organization(org_id: UUID, db: DbSession, user: CurrentUser) -> Organization:
    return get_or_404(db, user, Organization, org_id)

"""What the v1 routes share: the database session, the current user, tenant scoping and pagination."""

from collections.abc import Callable
from typing import Annotated, Any
from uuid import UUID

from fastapi import Depends, HTTPException, Query, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel
from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from app.core.security import read_access_token
from app.db.models import Organization, Project, User, UserRole
from app.db.session import Base, get_db
from app.schemas.common import ErrorResponse

DbSession = Annotated[Session, Depends(get_db)]


def error_docs(*codes: int) -> dict[int | str, dict[str, Any]]:
    """Documents error responses in OpenAPI."""
    return {code: {"model": ErrorResponse} for code in codes}


# --- Who is calling

# auto_error is off so that a missing header gets the same response as a bad token.
bearer = HTTPBearer(auto_error=False, description="The access_token from POST /api/v1/auth/login")


def unauthorized(detail: str) -> HTTPException:
    return HTTPException(status.HTTP_401_UNAUTHORIZED, detail, headers={"WWW-Authenticate": "Bearer"})


def get_current_user(
    db: DbSession, credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]
) -> User:
    user_id = read_access_token(credentials.credentials) if credentials else None
    user = db.get(User, user_id) if user_id else None
    if user is None or not user.is_active:
        raise unauthorized("Not authenticated")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def require_role(*roles: UserRole) -> Callable[[User], User]:
    def check_role(user: CurrentUser) -> User:
        if user.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Your role does not allow this")
        return user

    return check_role


Editor = Annotated[User, Depends(require_role(UserRole.ADMIN, UserRole.EDITOR))]
Admin = Annotated[User, Depends(require_role(UserRole.ADMIN))]


# --- What the caller may see


def owned(user: User, model: type[Any]) -> Select[Any]:
    """The rows of the user's organization. Every read of tenant data starts here."""
    organization_id = user.organization_id
    if model is Organization:
        return select(model).where(model.id == organization_id)
    if hasattr(model, "organization_id"):
        return select(model).where(model.organization_id == organization_id)
    return select(model).where(
        model.project_id.in_(select(Project.id).where(Project.organization_id == organization_id))
    )


def not_found(what: str) -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, f"{what} not found")


def get_or_404[M: Base](db: Session, user: User, model: type[M], record_id: UUID, *, for_update: bool = False) -> M:
    """A record of another organization gets the same 404 as one that does not exist."""
    query = owned(user, model).where(model.id == record_id)
    record = db.scalar(query.with_for_update() if for_update else query)
    if record is None:
        raise not_found(model.__name__)
    return record


def refuse_other_organization(user: User, organization_id: UUID | None) -> None:
    """Clients may name their organization, but the token decides which one it is."""
    if organization_id not in (None, user.organization_id):
        raise not_found("Organization")


# --- Pagination


class Pagination(BaseModel):
    limit: int = Query(default=20, ge=1, le=100)
    offset: int = Query(default=0, ge=0, le=1_000_000)


Page = Annotated[Pagination, Depends()]


def paginate(db: Session, query: Select[Any], model: type[Any], page: Pagination) -> dict[str, Any]:
    """Newest first. The id breaks ties, so that no row is on two pages or on none."""
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    rows = db.scalars(query.order_by(model.created_at.desc(), model.id).limit(page.limit).offset(page.offset))
    return {"items": rows.all(), "total": total, "limit": page.limit, "offset": page.offset}

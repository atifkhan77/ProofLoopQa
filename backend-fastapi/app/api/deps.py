"""What the v1 routes share: the database session, pagination and lookups."""

from typing import Annotated, Any
from uuid import UUID

from fastapi import Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from app.db.session import Base, get_db
from app.schemas.common import ErrorResponse

DbSession = Annotated[Session, Depends(get_db)]


class Pagination(BaseModel):
    limit: int = Query(default=20, ge=1, le=100)
    offset: int = Query(default=0, ge=0, le=1_000_000)


Page = Annotated[Pagination, Depends()]


def error_docs(*codes: int) -> dict[int | str, dict[str, Any]]:
    """Documents error responses in OpenAPI."""
    return {code: {"model": ErrorResponse} for code in codes}


def not_found(what: str) -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, f"{what} not found")


def get_or_404[M: Base](db: Session, model: type[M], record_id: UUID, *, for_update: bool = False) -> M:
    record = db.get(model, record_id, with_for_update=for_update)
    if record is None:
        raise not_found(model.__name__)
    return record


def paginate(db: Session, query: Select[Any], model: type[Any], page: Pagination) -> dict[str, Any]:
    """Newest first. The id breaks ties, so that no row is on two pages or on none."""
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    rows = db.scalars(query.order_by(model.created_at.desc(), model.id).limit(page.limit).offset(page.offset))
    return {"items": rows.all(), "total": total, "limit": page.limit, "offset": page.offset}

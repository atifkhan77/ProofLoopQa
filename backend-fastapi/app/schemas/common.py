"""Building blocks shared by all request and response models."""

from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints

INT32_MAX = 2_147_483_647  # PostgreSQL integer

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Milliseconds = Annotated[int, Field(ge=0, le=INT32_MAX)]
# PostgreSQL stores years that Python cannot read back; one such row would break every list containing it.
Timestamp = Annotated[AwareDatetime, Field(ge=datetime(1970, 1, 1, tzinfo=UTC), lt=datetime(2200, 1, 1, tzinfo=UTC))]


class RequestModel(BaseModel):
    """Unknown fields are refused, so a misspelled field is an error and not silently lost."""

    model_config = ConfigDict(extra="forbid")


def refuse_null[M: BaseModel](body: M, *fields: str) -> M:
    """For updates, where None as the default means "not sent" but a sent null would be stored."""
    for field in fields:
        if field in body.model_fields_set and getattr(body, field) is None:
            raise ValueError(f"{field} cannot be null")
    return body


class RecordRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    created_at: datetime
    updated_at: datetime


class PaginatedResponse[T](BaseModel):
    items: list[T]
    total: int
    """Number of matches on all pages."""
    limit: int
    offset: int


class FieldError(BaseModel):
    field: str
    message: str


class ErrorResponse(BaseModel):
    """The body of every error response."""

    detail: str
    request_id: str
    errors: list[FieldError] = []
    """The invalid fields; only filled for status 422."""

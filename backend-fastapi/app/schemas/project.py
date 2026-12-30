from typing import Annotated, Self
from uuid import UUID

from pydantic import StringConstraints, model_validator

from app.schemas.common import Name, RecordRead, RequestModel, refuse_null

# Uppercase only: otherwise "core" and "CORE" would be two projects of one organization.
ProjectKey = Annotated[str, StringConstraints(pattern=r"^[A-Z][A-Z0-9_-]{0,19}$")]
Description = Annotated[str, StringConstraints(max_length=10_000)]


class ProjectCreate(RequestModel):
    organization_id: UUID | None = None
    """Default, and the only accepted value: the caller's organization."""
    name: Name
    key: ProjectKey
    description: Description | None = None


class ProjectUpdate(RequestModel):
    """Only the fields that are sent change. null clears the description; name and key cannot be null."""

    name: Name | None = None
    key: ProjectKey | None = None
    description: Description | None = None

    @model_validator(mode="after")
    def check_nulls(self) -> Self:
        return refuse_null(self, "name", "key")


class ProjectRead(RecordRead):
    organization_id: UUID
    name: str
    key: str
    description: str | None

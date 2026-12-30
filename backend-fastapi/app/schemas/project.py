from typing import Annotated, Self
from uuid import UUID

from pydantic import StringConstraints, model_validator

from app.schemas.common import Name, RecordRead, RequestModel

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
    def refuse_null(self) -> Self:
        for field in ("name", "key"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


class ProjectRead(RecordRead):
    organization_id: UUID
    name: str
    key: str
    description: str | None

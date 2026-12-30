from typing import Annotated
from uuid import UUID

from pydantic import HttpUrl, StringConstraints, UrlConstraints

from app.schemas.common import RecordRead, RequestModel


class EnvironmentCreate(RequestModel):
    project_id: UUID
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    base_url: Annotated[HttpUrl, UrlConstraints(max_length=2048)]


class EnvironmentRead(RecordRead):
    project_id: UUID
    name: str
    base_url: str

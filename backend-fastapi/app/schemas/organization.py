from typing import Annotated

from pydantic import StringConstraints

from app.schemas.common import RecordRead, RequestModel


class OrganizationCreate(RequestModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    slug: Annotated[str, StringConstraints(max_length=100, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$")]
    """Lowercase letters, digits and single hyphens, e.g. "acme-corp"."""


class OrganizationRead(RecordRead):
    name: str
    slug: str

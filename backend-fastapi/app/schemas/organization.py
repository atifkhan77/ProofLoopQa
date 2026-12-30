from typing import Annotated

from pydantic import StringConstraints

from app.schemas.common import RecordRead, RequestModel

OrganizationName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
# Lowercase letters, digits and single hyphens, e.g. "acme-corp".
OrganizationSlug = Annotated[str, StringConstraints(max_length=100, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$")]


class OrganizationCreate(RequestModel):
    name: OrganizationName
    slug: OrganizationSlug


class OrganizationRead(RecordRead):
    name: str
    slug: str

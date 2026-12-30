from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, BaseModel, EmailStr, Field, SecretStr

from app.db.models import UserRole
from app.schemas.common import Name, RecordRead, RequestModel
from app.schemas.organization import OrganizationName, OrganizationRead, OrganizationSlug

# Lowercase, so that one address cannot have two accounts and login ignores the case.
Email = Annotated[EmailStr, AfterValidator(str.lower)]


class RegisterRequest(RequestModel):
    organization_name: OrganizationName
    organization_slug: OrganizationSlug
    email: Email
    password: Annotated[SecretStr, Field(min_length=8, max_length=128)]
    full_name: Name | None = None
    """Default: the part of the email before the @."""


class LoginRequest(RequestModel):
    email: Email
    password: Annotated[SecretStr, Field(max_length=128)]


class TokenResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"


class UserOut(RecordRead):
    organization_id: UUID
    email: str
    full_name: str
    role: UserRole


class RegisterResponse(BaseModel):
    user: UserOut
    organization: OrganizationRead

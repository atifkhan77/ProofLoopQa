from typing import Annotated, Any, Literal, Self
from uuid import UUID

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    Field,
    HttpUrl,
    SecretStr,
    UrlConstraints,
    model_validator,
)

from app.db.models import DeliveryStatus
from app.schemas.common import RecordRead, RequestModel, refuse_null


def refuse_credentials(url: HttpUrl) -> HttpUrl:
    if url.username or url.password:
        raise ValueError("The URL must not contain a user name or password")
    return url


WebhookUrl = Annotated[HttpUrl, UrlConstraints(max_length=2048), AfterValidator(refuse_credentials)]

# Replaces whatever the record holds, so that not even the encrypted secret leaves the service.
Masked = Annotated[str, BeforeValidator(lambda _: "********")]


class WebhookCreate(RequestModel):
    url: WebhookUrl
    secret: Annotated[SecretStr, Field(min_length=32, max_length=128)] | None = None
    """Default: 64 random hex digits."""
    event_type: Literal["release_gate.failed"] = "release_gate.failed"
    is_active: bool = True


class WebhookUpdate(RequestModel):
    url: WebhookUrl | None = None
    is_active: bool | None = None

    @model_validator(mode="after")
    def check_nulls(self) -> Self:
        return refuse_null(self, "url", "is_active")


class WebhookOut(RecordRead):
    url: str
    secret: Masked
    """Only the response to the creation contains the secret."""
    event_type: str
    is_active: bool


class WebhookCreated(RecordRead):
    url: str
    secret: str
    """Shown only this once."""
    event_type: str
    is_active: bool


class WebhookPing(BaseModel):
    event_id: UUID
    """Find the result in the webhook's deliveries, as payload_json.event_id."""


class DeliveryOut(RecordRead):
    webhook_endpoint_id: UUID
    execution_id: UUID | None
    event_type: str
    payload_json: dict[str, Any]
    status: DeliveryStatus
    attempt_count: int
    response_status_code: int | None
    last_error: str | None

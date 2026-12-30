import secrets
from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, status
from fastapi.exceptions import RequestValidationError
from sqlalchemy import delete

from app.api.deps import Admin, CurrentUser, DbSession, Page, error_docs, get_or_404, owned, paginate
from app.core.security import encrypt_secret
from app.db.models import WebhookDelivery, WebhookEndpoint
from app.schemas.common import PaginatedResponse
from app.schemas.webhook import DeliveryOut, WebhookCreate, WebhookCreated, WebhookOut, WebhookPing, WebhookUpdate
from app.services.webhooks import PING, Event, UnsafeUrlError, Webhooks, WebhookSender

router = APIRouter(prefix="/webhooks", tags=["webhooks"])


def check_url(webhooks: WebhookSender, url: str) -> None:
    """One message for all reasons: different ones would let a caller explore the internal DNS."""
    try:
        webhooks.safe_address(url)
    except (UnsafeUrlError, OSError) as exc:
        message = "The URL must point to a public internet address"
        raise RequestValidationError([{"type": "unsafe_url", "loc": ("body", "url"), "msg": message}]) from exc


@router.post("", response_model=WebhookCreated, status_code=status.HTTP_201_CREATED, responses=error_docs(403))
def create_webhook(body: WebhookCreate, db: DbSession, user: Admin, webhooks: Webhooks) -> dict[str, Any]:
    """The only response that contains the signing secret."""
    url = str(body.url)
    check_url(webhooks, url)
    secret = body.secret.get_secret_value() if body.secret else secrets.token_hex(32)
    webhook = WebhookEndpoint(
        organization_id=user.organization_id,
        url=url,
        secret=encrypt_secret(secret),
        event_type=body.event_type,
        is_active=body.is_active,
    )
    db.add(webhook)
    db.commit()
    return WebhookOut.model_validate(webhook, from_attributes=True).model_dump() | {"secret": secret}


@router.get("", response_model=PaginatedResponse[WebhookOut])
def list_webhooks(db: DbSession, user: CurrentUser, page: Page) -> dict[str, Any]:
    return paginate(db, owned(user, WebhookEndpoint), WebhookEndpoint, page)


@router.patch("/{webhook_id}", response_model=WebhookOut, responses=error_docs(403, 404))
def update_webhook(
    webhook_id: UUID, body: WebhookUpdate, db: DbSession, user: Admin, webhooks: Webhooks
) -> WebhookEndpoint:
    if body.url is not None:
        check_url(webhooks, str(body.url))  # before the row is locked, because DNS can be slow
    webhook = get_or_404(db, user, WebhookEndpoint, webhook_id, for_update=True)
    if body.url is not None:
        webhook.url = str(body.url)
    if body.is_active is not None:
        webhook.is_active = body.is_active
    db.flush()
    db.refresh(webhook)  # the database sets updated_at
    db.commit()
    return webhook


@router.delete("/{webhook_id}", status_code=status.HTTP_204_NO_CONTENT, responses=error_docs(403, 404))
def delete_webhook(webhook_id: UUID, db: DbSession, user: Admin) -> None:
    """Also deletes the webhook's delivery log."""
    webhook = get_or_404(db, user, WebhookEndpoint, webhook_id, for_update=True)
    db.execute(delete(WebhookEndpoint).where(WebhookEndpoint.id == webhook.id))
    db.commit()


@router.post(
    "/{webhook_id}/ping",
    response_model=WebhookPing,
    status_code=status.HTTP_202_ACCEPTED,
    responses=error_docs(403, 404),
)
def ping_webhook(
    webhook_id: UUID, db: DbSession, user: Admin, background: BackgroundTasks, webhooks: Webhooks
) -> dict[str, UUID]:
    """Sends a test event, also to an inactive webhook."""
    webhook = get_or_404(db, user, WebhookEndpoint, webhook_id)
    event = Event(type=PING, organization_id=user.organization_id)
    db.commit()  # returns the connection; otherwise the session keeps it until the delivery has ended
    background.add_task(webhooks.dispatch, event, webhook.id)
    return {"event_id": event.id}


@router.get("/{webhook_id}/deliveries", response_model=PaginatedResponse[DeliveryOut], responses=error_docs(404))
def list_deliveries(webhook_id: UUID, db: DbSession, user: CurrentUser, page: Page) -> dict[str, Any]:
    webhook = get_or_404(db, user, WebhookEndpoint, webhook_id)
    query = owned(user, WebhookDelivery).where(WebhookDelivery.webhook_endpoint_id == webhook.id)
    return paginate(db, query, WebhookDelivery, page)

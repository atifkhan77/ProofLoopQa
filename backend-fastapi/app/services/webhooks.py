"""Signed webhook delivery with retries.

Webhook URLs come from users, so the server must not be made to call its own network (SSRF). The host is
resolved and checked before every attempt, and the request goes to the checked address: a DNS name that
changes its answer after the check gains nothing.
"""

import asyncio
import hashlib
import hmac
import ipaddress
import json
import logging
import socket
import ssl
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from functools import lru_cache
from typing import Annotated, Any
from uuid import UUID, uuid4

import httpx
from fastapi import Depends
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import DecryptionError, decrypt_secret
from app.db.models import DeliveryStatus, WebhookDelivery, WebhookEndpoint
from app.db.session import SessionLocal

logger = logging.getLogger("app.webhooks")

RELEASE_GATE_FAILED = "release_gate.failed"
PING = "ping"

FIRST_RETRY_SECONDS = 0.5  # doubles with every retry: 0.5, 1, 2
UNFINISHED = "The delivery was interrupted"

# IPv6 ranges that carry an IPv4 address, which may be a private one. Python counts NAT64 as global.
TRANSLATED = [ipaddress.ip_network(network) for network in ("64:ff9b::/96", "2002::/16", "::ffff:0:0/96")]


class UnsafeUrlError(Exception):
    """The host has an address that is not on the public internet."""


@dataclass(frozen=True)
class Event:
    type: str
    organization_id: UUID
    project_id: UUID | None = None
    execution_id: UUID | None = None
    summary: dict[str, Any] | None = None
    id: UUID = field(default_factory=uuid4)
    timestamp: datetime = field(default_factory=lambda: datetime.now(UTC))

    def payload(self) -> dict[str, Any]:
        return {
            "event_id": str(self.id),
            "event_type": self.type,
            "timestamp": self.timestamp.isoformat(),
            "organization_id": str(self.organization_id),
            "project_id": str(self.project_id) if self.project_id else None,
            "execution_id": str(self.execution_id) if self.execution_id else None,
            "summary": self.summary,
        }


@dataclass(frozen=True)
class Outgoing:
    delivery_id: UUID
    url: str
    encrypted_secret: str


@dataclass(frozen=True)
class Outcome:
    """Of one attempt. error is None if the receiver accepted the event."""

    error: str | None
    status_code: int | None = None
    retry: bool = False


def sign(secret: str, body: bytes) -> str:
    """The value of X-ProofLoop-Signature. The key is the secret as text, not decoded from hex."""
    return "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


@lru_cache
def tls_context() -> ssl.SSLContext:
    """Shared, because loading the trusted certificates takes over half a second."""
    return httpx.create_ssl_context(trust_env=False)


def resolve_host(host: str) -> list[str]:
    return [str(info[4][0]) for info in socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)]


def is_allowed(address: str, allow_loopback: bool) -> bool:
    ip = ipaddress.ip_address(address)
    if any(ip in network for network in TRANSLATED):
        return False
    return (ip.is_global and not ip.is_multicast) or (allow_loopback and ip.is_loopback)


@dataclass(frozen=True)
class WebhookSender:
    session_factory: Callable[[], Session]
    timeout: float
    max_retries: int
    allow_loopback: bool = False
    # Replaced in tests.
    transport: httpx.AsyncBaseTransport | None = None
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep
    resolve: Callable[[str], list[str]] = resolve_host

    def safe_address(self, url: str) -> str:
        """An address of the host. Raises UnsafeUrlError, or OSError if the name cannot be resolved."""
        try:
            addresses = self.resolve(httpx.URL(url).host)
        except UnicodeError as exc:  # a name that DNS cannot express, e.g. a label over 63 characters
            raise UnsafeUrlError from exc
        if not addresses or not all(is_allowed(address, self.allow_loopback) for address in addresses):
            raise UnsafeUrlError
        # Only one address is tried, and IPv4 works from more networks.
        return min(addresses, key=lambda address: ipaddress.ip_address(address).version)

    async def dispatch(self, event: Event, webhook_id: UUID | None = None) -> None:
        """Sends the event to the organization's active webhooks for it, or only to webhook_id.

        Runs after the response. Nobody could handle an exception there, so it is logged. Database calls
        run in threads because they would block all other requests.
        """
        try:
            deliveries = await asyncio.to_thread(self._record, event, webhook_id)
            if not deliveries:
                return
            body = json.dumps(event.payload()).encode()
            tls = await asyncio.to_thread(tls_context)
            # The environment could name a proxy, which would resolve the host again.
            async with httpx.AsyncClient(verify=tls, transport=self.transport, timeout=None, trust_env=False) as client:
                running = [self._deliver(client, delivery, event.type, body) for delivery in deliveries]
                for finished in asyncio.as_completed(running):
                    try:
                        await asyncio.to_thread(self._save, *await finished)
                    except Exception:  # the other deliveries go on
                        logger.exception("Webhook delivery failed for event %s", event.id)
        except Exception:
            logger.exception("Webhook dispatch failed for event %s", event.id)

    def _record(self, event: Event, webhook_id: UUID | None) -> list[Outgoing]:
        """Stored before sending and as failed, so that a restart in between leaves a trace."""
        query = select(WebhookEndpoint).where(WebhookEndpoint.organization_id == event.organization_id)
        if webhook_id:
            query = query.where(WebhookEndpoint.id == webhook_id)
        else:
            query = query.where(WebhookEndpoint.is_active, WebhookEndpoint.event_type == event.type)
        with self.session_factory() as db:
            # The lock keeps the webhooks from being deleted before their deliveries are stored.
            webhooks = db.scalars(query.with_for_update(read=True, key_share=True)).all()
            deliveries = [
                WebhookDelivery(
                    id=uuid4(),
                    webhook_endpoint_id=webhook.id,
                    organization_id=event.organization_id,
                    execution_id=event.execution_id,
                    event_type=event.type,
                    payload_json=event.payload(),
                    status=DeliveryStatus.FAILED,
                    attempt_count=0,
                    last_error=UNFINISHED,
                )
                for webhook in webhooks
            ]
            db.add_all(deliveries)
            db.commit()
            return [Outgoing(d.id, w.url, w.secret) for d, w in zip(deliveries, webhooks, strict=True)]

    def _save(self, delivery_id: UUID, attempts: int, outcome: Outcome) -> None:
        status = DeliveryStatus.FAILED if outcome.error else DeliveryStatus.SUCCESS
        with self.session_factory() as db:
            db.execute(
                update(WebhookDelivery)
                .where(WebhookDelivery.id == delivery_id)
                .values(
                    status=status,
                    attempt_count=attempts,
                    response_status_code=outcome.status_code,
                    last_error=outcome.error,
                )
            )
            db.commit()
        # Without the URL: many receivers put a secret into it.
        logger.info("Webhook delivery %s: %s after %d attempt(s)", delivery_id, status, attempts)

    async def _deliver(
        self, client: httpx.AsyncClient, delivery: Outgoing, event_type: str, body: bytes
    ) -> tuple[UUID, int, Outcome]:
        try:
            signature = sign(decrypt_secret(delivery.encrypted_secret), body)
        except DecryptionError:
            return delivery.delivery_id, 0, Outcome("The signing secret cannot be decrypted; create the webhook again")
        headers = {
            "Content-Type": "application/json",
            "User-Agent": "ProofLoop-Webhook",
            "X-ProofLoop-Signature": signature,
            "X-ProofLoop-Event": event_type,
            "X-ProofLoop-Delivery": str(delivery.delivery_id),
        }
        attempts = 0
        while True:
            attempts += 1
            outcome = await self._attempt(client, delivery.url, headers, body)
            if not outcome.retry or attempts > self.max_retries:
                return delivery.delivery_id, attempts, outcome
            await self.sleep(FIRST_RETRY_SECONDS * 2 ** (attempts - 1))

    async def _attempt(self, client: httpx.AsyncClient, url: str, headers: dict[str, str], body: bytes) -> Outcome:
        try:
            # Limits the whole attempt. httpx limits only each read, so a slow trickle could last forever.
            async with asyncio.timeout(self.timeout):
                status_code = await self._post(client, httpx.URL(url), headers, body)
        except UnsafeUrlError:
            return Outcome("The URL does not point to a public internet address")
        except TimeoutError:
            return Outcome(f"No response within {self.timeout:g} seconds", retry=True)
        except (httpx.HTTPError, OSError) as exc:
            return Outcome(f"{type(exc).__name__}: {exc}"[:500], retry=True)
        if 200 <= status_code < 300:
            return Outcome(None, status_code)
        return Outcome(f"HTTP {status_code}", status_code, retry=status_code >= 500 or status_code == 429)

    async def _post(self, client: httpx.AsyncClient, url: httpx.URL, headers: dict[str, str], body: bytes) -> int:
        address = await asyncio.to_thread(self.safe_address, str(url))
        request = client.stream(
            "POST",
            url.copy_with(host=address),
            content=body,
            headers=headers | {"Host": url.netloc.decode("ascii")},
            extensions={"sni_hostname": url.raw_host.decode("ascii")},  # the name the certificate is checked for
        )
        # Leaves the response body unread, and does not follow redirects: their target is not checked.
        async with request as response:
            return response.status_code


def get_webhook_sender() -> WebhookSender:
    settings = get_settings()
    return WebhookSender(
        session_factory=SessionLocal,
        timeout=settings.webhook_timeout_seconds,
        max_retries=settings.webhook_max_retries,
        allow_loopback=settings.webhook_allow_loopback,
    )


Webhooks = Annotated[WebhookSender, Depends(get_webhook_sender)]

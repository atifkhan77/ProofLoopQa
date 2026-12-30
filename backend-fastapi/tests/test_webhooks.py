import asyncio
import hashlib
import hmac
import json
import logging
import ssl
import threading
from dataclasses import replace
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import select

from app.db.models import WebhookEndpoint
from app.services.webhooks import PING, Event, is_allowed, tls_context

URL = "/api/v1/webhooks"
TARGET = "https://hooks.example.com/release?team=qa"


def assertion(passed: bool) -> dict:
    return {
        "endpoint": "/users",
        "method": "GET",
        "expected_status": 200,
        "actual_status": 200 if passed else 500,
        "passed": passed,
    }


@pytest.fixture
def webhook(create) -> dict:
    return create("webhooks", url=TARGET)


@pytest.fixture
def execution(create, project, environment) -> dict:
    return create(
        "executions",
        project_id=project["id"],
        environment_id=environment["id"],
        api_assertions=[assertion(True), assertion(True), assertion(False)],
    )


@pytest.fixture
def block_gate(client, execution):
    """Evaluates a gate that blocks. The test client returns after the background tasks have ended."""

    def block_gate() -> httpx.Response:
        return client.post(f"/api/v1/executions/{execution['id']}/release-gate", json={})

    return block_gate


@pytest.fixture
def deliveries_of(client):
    return lambda webhook: client.get(f"{URL}/{webhook['id']}/deliveries").json()["items"]


# --- What is sent


def test_blocked_gate_sends_a_signed_event(receiver, organization, project, execution, webhook, block_gate):
    response = block_gate()

    assert response.status_code == 201
    [request] = receiver.requests
    expected = hmac.new(webhook["secret"].encode(), request.content, hashlib.sha256).hexdigest()
    assert request.headers["X-ProofLoop-Signature"] == f"sha256={expected}"
    assert request.headers["X-ProofLoop-Event"] == "release_gate.failed"
    assert request.headers["Content-Type"] == "application/json"
    payload = json.loads(request.content)
    assert UUID(payload.pop("event_id"))
    assert payload.pop("timestamp").endswith("+00:00")
    assert payload == {
        "event_type": "release_gate.failed",
        "organization_id": organization["id"],
        "project_id": project["id"],
        "execution_id": execution["id"],
        "summary": {"passed": 2, "failed": 1, "decision": "blocked"},
    }


def test_successful_delivery_is_logged(receiver, execution, webhook, block_gate, deliveries_of):
    block_gate()

    [delivery] = deliveries_of(webhook)
    [request] = receiver.requests
    assert request.headers["X-ProofLoop-Delivery"] == delivery["id"]
    assert delivery["payload_json"] == json.loads(request.content)
    assert delivery["execution_id"] == execution["id"]
    assert (delivery["status"], delivery["attempt_count"]) == ("success", 1)
    assert (delivery["response_status_code"], delivery["last_error"]) == (200, None)


def test_request_goes_to_the_checked_address_under_the_original_name(receiver, webhook, block_gate):
    block_gate()

    [request] = receiver.requests
    assert request.url == "https://93.184.215.14/release?team=qa"
    assert request.headers["Host"] == "hooks.example.com"
    assert request.extensions["sni_hostname"] == "hooks.example.com"


def test_approved_gate_sends_nothing(client, receiver, execution, webhook):
    response = client.post(f"/api/v1/executions/{execution['id']}/release-gate", json={"min_pass_rate": 50})

    assert response.json()["decision"] == "approved"
    assert receiver.requests == []


def test_only_active_webhooks_of_the_organization_get_the_event(
    client, client_of, create_user, create_organization, create, receiver, block_gate
):
    create("webhooks", url="https://one.example.com")
    create("webhooks", url="https://two.example.com")
    create("webhooks", url="https://inactive.example.com", is_active=False)
    other_client = client_of(create_user(create_organization()))
    other_client.post(URL, json={"url": "https://other-organization.example.com"})

    block_gate()

    assert {request.headers["Host"] for request in receiver.requests} == {"one.example.com", "two.example.com"}


# --- Retries


@pytest.mark.parametrize("reply", [500, 503, 429, httpx.ConnectError("refused"), httpx.ReadTimeout("slow")])
def test_temporary_failure_is_retried_until_it_succeeds(receiver, webhook, block_gate, deliveries_of, reply):
    receiver.replies = [reply, reply]

    block_gate()

    [delivery] = deliveries_of(webhook)
    assert (delivery["status"], delivery["attempt_count"], delivery["last_error"]) == ("success", 3, None)
    assert receiver.waits == [0.5, 1]
    assert len({request.content for request in receiver.requests}) == 1
    assert len({request.headers["X-ProofLoop-Delivery"] for request in receiver.requests}) == 1


@pytest.mark.parametrize(
    ("reply", "status_code", "error"),
    [(500, 500, "HTTP 500"), (httpx.ConnectError("refused"), None, "ConnectError: refused")],
)
def test_lasting_failure_stops_after_the_last_retry(
    receiver, webhook, block_gate, deliveries_of, reply, status_code, error
):
    receiver.replies = [reply] * 10

    response = block_gate()

    assert response.status_code == 201
    assert response.json()["decision"] == "blocked"
    [delivery] = deliveries_of(webhook)
    assert (delivery["status"], delivery["attempt_count"]) == ("failed", 4)
    assert (delivery["response_status_code"], delivery["last_error"]) == (status_code, error)
    assert len(receiver.requests) == 4
    assert receiver.waits == [0.5, 1, 2]


@pytest.mark.parametrize("status_code", [400, 401, 404, 410, 302])
def test_permanent_failure_is_not_retried(receiver, webhook, block_gate, deliveries_of, status_code):
    receiver.replies = [status_code]

    block_gate()

    [delivery] = deliveries_of(webhook)
    assert (delivery["status"], delivery["attempt_count"]) == ("failed", 1)
    assert (delivery["response_status_code"], delivery["last_error"]) == (status_code, f"HTTP {status_code}")
    assert len(receiver.requests) == 1


def test_receiver_that_does_not_answer_times_out(webhook_sender, webhook, organization, deliveries_of):
    async def hang(_: httpx.Request) -> httpx.Response:
        await asyncio.Event().wait()

    sender = replace(webhook_sender, timeout=0.05, max_retries=1, transport=httpx.MockTransport(hang))

    asyncio.run(sender.dispatch(Event(type=PING, organization_id=UUID(organization["id"])), UUID(webhook["id"])))

    [delivery] = deliveries_of(webhook)
    assert (delivery["status"], delivery["attempt_count"]) == ("failed", 2)
    assert delivery["last_error"] == "No response within 0.05 seconds"


def test_one_failing_webhook_does_not_affect_another(create, receiver, webhook_sender, block_gate, deliveries_of):
    good, bad = create("webhooks", url="https://good.example.com"), create("webhooks", url="https://bad.example.com")

    async def answer(request: httpx.Request) -> httpx.Response:
        if request.headers["Host"] == "bad.example.com":
            raise RuntimeError("a bug, not a network error")
        return httpx.Response(204)

    webhook_sender.transport.handler = answer

    response = block_gate()

    assert response.status_code == 201
    assert deliveries_of(good)[0]["status"] == "success"
    assert (deliveries_of(bad)[0]["status"], deliveries_of(bad)[0]["last_error"]) == (
        "failed",
        "The delivery was interrupted",
    )


def test_broken_dispatch_is_logged_and_does_not_affect_the_gate(
    webhook_sender, webhook, block_gate, monkeypatch, caplog
):
    def fail():
        raise RuntimeError("no database")

    monkeypatch.setitem(webhook_sender.__dict__, "session_factory", fail)

    response = block_gate()

    assert response.status_code == 201
    assert "Webhook dispatch failed" in caplog.text
    assert "Unhandled exception" not in caplog.text


def test_certificates_are_loaded_once_and_not_on_the_event_loop(
    receiver, webhook_sender, webhook, organization, monkeypatch
):
    # Loading takes over half a second, in which the API would answer nobody.
    threads = []

    def create_ssl_context(verify: ssl.SSLContext | bool = True, **_) -> ssl.SSLContext:
        if isinstance(verify, ssl.SSLContext):
            return verify  # as httpx does: nothing to load
        threads.append(threading.current_thread())
        return ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)

    monkeypatch.setattr(httpx, "create_ssl_context", create_ssl_context)
    monkeypatch.setattr("httpx._transports.default.create_ssl_context", create_ssl_context)
    tls_context.cache_clear()
    receiver.addresses["hooks.example.com"] = ["10.0.0.1"]  # refused, so that nothing is sent
    sender = replace(webhook_sender, transport=None)
    event = Event(type=PING, organization_id=UUID(organization["id"]))

    for _ in range(2):
        asyncio.run(sender.dispatch(event, UUID(webhook["id"])))

    tls_context.cache_clear()
    assert len(threads) == 1
    assert threads[0] is not threading.current_thread()


def test_undecryptable_secret_fails_without_sending(db, receiver, webhook, block_gate, deliveries_of):
    db.scalar(select(WebhookEndpoint).where(WebhookEndpoint.id == UUID(webhook["id"]))).secret = "other key"
    db.commit()

    block_gate()

    [delivery] = deliveries_of(webhook)
    assert (delivery["status"], delivery["attempt_count"]) == ("failed", 0)
    assert "cannot be decrypted" in delivery["last_error"]
    assert receiver.requests == []


# --- SSRF


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1:8000",
        "http://localhost",
        "http://169.254.169.254/latest/meta-data",
        "http://10.0.0.1",
        "http://172.16.0.1",
        "http://172.31.255.255",
        "http://192.168.1.1",
        "http://0.0.0.0",
        "http://2130706433",  # 127.0.0.1 as one number
        "http://0x7f.1",
        "http://[::1]",
        "http://[::ffff:127.0.0.1]",
        "http://[64:ff9b::7f00:1]",  # 127.0.0.1 behind NAT64
        "http://[fd00::1]",
        "http://internal.example.com",
        "http://mixed.example.com",
        "http://unknown.example.com",
        "ftp://hooks.example.com",
        "file:///etc/passwd",
        "https://user:password@hooks.example.com",
    ],
)
def test_unsafe_url_is_refused_on_create_and_update(client, receiver, webhook, url):
    receiver.addresses |= {
        "internal.example.com": ["10.1.2.3"],
        "mixed.example.com": ["93.184.215.14", "127.0.0.1"],
        "unknown.example.com": [],
    }

    responses = [client.post(URL, json={"url": url}), client.patch(f"{URL}/{webhook['id']}", json={"url": url})]

    for response in responses:
        assert response.status_code == 422
        assert [error["field"] for error in response.json()["errors"]] == ["body.url"]
    assert client.get(URL).json()["items"][0]["url"] == TARGET


def test_host_that_becomes_private_later_is_not_called(receiver, webhook, block_gate, deliveries_of):
    receiver.addresses["hooks.example.com"] = ["169.254.169.254"]

    block_gate()

    [delivery] = deliveries_of(webhook)
    assert (delivery["status"], delivery["attempt_count"]) == ("failed", 1)
    assert delivery["last_error"] == "The URL does not point to a public internet address"
    assert receiver.requests == []


@pytest.mark.parametrize(
    ("address", "allowed"),
    [("127.0.0.1", True), ("::1", True), ("8.8.8.8", True), ("10.0.0.1", False), ("169.254.169.254", False)],
)
def test_development_flag_allows_only_loopback(address, allowed):
    result = is_allowed(address, allow_loopback=True)

    assert result is allowed


# --- Management


def test_secret_is_shown_only_on_creation_and_stored_encrypted(client, db, webhook):
    listed = client.get(URL)
    updated = client.patch(f"{URL}/{webhook['id']}", json={"is_active": False})

    assert len(bytes.fromhex(webhook["secret"])) == 32
    assert listed.json()["items"][0]["secret"] == updated.json()["secret"] == "********"
    assert webhook["secret"] not in listed.text + updated.text
    stored = db.scalar(select(WebhookEndpoint.secret).where(WebhookEndpoint.id == UUID(webhook["id"])))
    assert webhook["secret"] not in stored


def test_own_secret_is_used_for_the_signature(create, receiver, block_gate):
    secret = "test-fake-secret-" + "ü" * 111  # 128 characters, the longest one allowed
    create("webhooks", url=TARGET, secret=secret)

    block_gate()

    [request] = receiver.requests
    expected = hmac.new(secret.encode(), request.content, hashlib.sha256).hexdigest()
    assert request.headers["X-ProofLoop-Signature"] == f"sha256={expected}"


@pytest.mark.parametrize(
    "change", [{"secret": "too short"}, {"secret": "x" * 129}, {"event_type": "other"}, {"url": None}]
)
def test_create_webhook_with_invalid_body_returns_422(client, change):
    response = client.post(URL, json={"url": TARGET} | change)

    assert response.status_code == 422


@pytest.mark.parametrize("body", [{"url": None}, {"is_active": None}, {"secret": "x" * 32}])
def test_update_webhook_with_invalid_body_returns_422(client, webhook, body):
    response = client.patch(f"{URL}/{webhook['id']}", json=body)

    assert response.status_code == 422


def test_update_webhook_changes_url_and_state(client, receiver, webhook, block_gate):
    response = client.patch(f"{URL}/{webhook['id']}", json={"url": "https://new.example.com/x", "is_active": False})
    block_gate()

    assert response.status_code == 200
    assert (response.json()["url"], response.json()["is_active"]) == ("https://new.example.com/x", False)
    assert receiver.requests == []


def test_delete_webhook_removes_it_with_its_deliveries(client, webhook, block_gate):
    block_gate()

    response = client.delete(f"{URL}/{webhook['id']}")

    assert response.status_code == 204
    assert client.get(URL).json()["total"] == 0
    assert client.get(f"{URL}/{webhook['id']}/deliveries").status_code == 404


def test_ping_sends_a_test_event_even_to_an_inactive_webhook(client, create, receiver, deliveries_of):
    webhook = create("webhooks", url=TARGET, is_active=False)

    response = client.post(f"{URL}/{webhook['id']}/ping")

    assert response.status_code == 202
    [request] = receiver.requests
    assert request.headers["X-ProofLoop-Event"] == "ping"
    [delivery] = deliveries_of(webhook)
    assert delivery["payload_json"]["event_id"] == response.json()["event_id"]
    assert delivery["status"] == "success"


@pytest.mark.parametrize(("method", "path"), [("PATCH", ""), ("DELETE", ""), ("GET", "/deliveries"), ("POST", "/ping")])
def test_unknown_webhook_returns_404(client, method, path):
    response = client.request(method, f"{URL}/{uuid4()}{path}", json={} if method == "PATCH" else None)

    assert response.status_code == 404


# --- Logs


def test_logs_contain_neither_url_nor_secret(caplog, webhook, block_gate):
    caplog.set_level(logging.INFO)

    block_gate()

    assert "Webhook delivery" in caplog.text
    assert "team=qa" not in caplog.text
    assert webhook["secret"] not in caplog.text


def test_request_is_logged_before_its_background_tasks_run(client, webhook_sender, webhook, execution, caplog):
    caplog.set_level(logging.INFO)
    logged = []

    async def answer(_: httpx.Request) -> httpx.Response:
        logged.extend(record.path for record in caplog.records if record.message == "Request finished")
        return httpx.Response(200)

    webhook_sender.transport.handler = answer
    path = f"/api/v1/executions/{execution['id']}/release-gate"

    client.post(path, json={})

    assert logged[-1] == path
    assert [record.path for record in caplog.records if record.message == "Request finished"].count(path) == 1

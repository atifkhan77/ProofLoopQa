"""What every response and log line has in common."""

import json
import logging
from uuid import UUID, uuid4

import pytest

from app.core.logging import JsonFormatter


@pytest.fixture
def log_lines():
    """The JSON lines the application logs during the test."""
    lines = []

    class Collector(logging.Handler):
        def emit(self, record):
            lines.append(json.loads(self.format(record)))

    collector = Collector()
    collector.setFormatter(JsonFormatter())
    app_logger = logging.getLogger("app")
    app_logger.addHandler(collector)
    app_logger.setLevel(logging.INFO)
    yield lines
    app_logger.removeHandler(collector)
    app_logger.setLevel(logging.NOTSET)


def test_request_id_is_returned_and_logged(client, log_lines):
    response = client.get("/health?token=secret", headers={"X-Request-ID": "abc-123"})

    assert response.headers["X-Request-ID"] == "abc-123"
    [line] = log_lines
    assert line["duration_ms"] >= 0
    expected = {"request_id": "abc-123", "method": "GET", "path": "/health", "status_code": 200, "level": "INFO"}
    assert line | expected == line
    assert "secret" not in json.dumps(line)


@pytest.mark.parametrize("sent", [None, "", "has space", 'quote"', "x" * 129])
def test_missing_or_unsafe_request_id_is_replaced_by_uuid4(client, sent):
    response = client.get("/health", headers={} if sent is None else {"X-Request-ID": sent})

    assert UUID(response.headers["X-Request-ID"]).version == 4


def test_unhandled_exception_returns_generic_500_and_logs_traceback(app, client, log_lines):
    def fail():
        raise RuntimeError("password=hunter2")

    app.add_api_route("/fail", fail)

    response = client.get("/fail", headers={"X-Request-ID": "abc-123"})

    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error", "request_id": "abc-123", "errors": []}
    assert response.headers["X-Request-ID"] == "abc-123"
    error, finished = log_lines
    assert "Traceback" in error["exception"] and "RuntimeError: password=hunter2" in error["exception"]
    assert (error["request_id"], finished["request_id"], finished["status_code"]) == ("abc-123", "abc-123", 500)


@pytest.mark.parametrize(("method", "path", "status"), [("GET", "/nothing", 404), ("DELETE", "/health", 405)])
def test_routing_errors_use_the_common_error_body(client, method, path, status):
    response = client.request(method, path)

    assert response.status_code == status
    assert response.json().keys() == {"detail", "request_id", "errors"}
    assert response.json()["request_id"] == response.headers["X-Request-ID"]


def test_validation_error_does_not_repeat_the_input(client):
    response = client.post("/api/v1/organizations", json={"name": "Acme", "slug": "My Secret"})

    assert response.status_code == 422
    assert "My Secret" not in response.text


@pytest.mark.parametrize("raw", ['{"a": "\\u0000"}', '{"a": NaN}', '{"a": "\\ud800"}'])
def test_value_postgres_cannot_store_returns_400(client, project, environment, raw):
    body = f'{{"project_id": "{project["id"]}", "environment_id": "{environment["id"]}", "summary_json": {raw}}}'

    response = client.post("/api/v1/executions", content=body, headers={"Content-Type": "application/json"})

    assert response.status_code == 400
    assert response.json()["detail"] == "The request contains a value that cannot be stored"


def test_malformed_json_returns_422(client):
    response = client.post("/api/v1/organizations", content='{"name": ', headers={"Content-Type": "application/json"})

    assert response.status_code == 422
    assert response.json()["errors"]


def test_nul_character_in_name_returns_400(client):
    response = client.post("/api/v1/organizations", json={"name": "a\0b", "slug": f"test-{uuid4().hex}"})

    assert response.status_code == 400

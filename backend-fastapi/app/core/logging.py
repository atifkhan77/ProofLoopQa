"""One JSON object per log line, each with the ID of the request that caused it."""

import json
import logging
import re
import sys
from collections.abc import Callable
from contextvars import ContextVar
from datetime import UTC, datetime
from time import perf_counter
from uuid import uuid4

from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send

logger = logging.getLogger("app.request")

request_id_var: ContextVar[str | None] = ContextVar("request_id", default=None)

# Callers choose the ID, so it is only accepted if it is safe to store and to send back.
VALID_REQUEST_ID = re.compile(r"[A-Za-z0-9._-]{1,128}")
REQUEST_FIELDS = ("method", "path", "status_code", "duration_ms")


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        line = {
            "timestamp": datetime.fromtimestamp(record.created, UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "request_id": request_id_var.get(),
        }
        line |= {field: getattr(record, field) for field in REQUEST_FIELDS if hasattr(record, field)}
        if record.exc_info:
            line["exception"] = self.formatException(record.exc_info)
        return json.dumps(line, default=str)


def configure_logging(level: str) -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    logging.basicConfig(level=level, handlers=[handler])
    # Uvicorn installs its own plain-text handlers. Its access log would repeat ours without the ID.
    for name in ("uvicorn", "uvicorn.error"):
        logging.getLogger(name).handlers.clear()
        logging.getLogger(name).propagate = True
    logging.getLogger("uvicorn.access").disabled = True
    # Logs the full URL of every call, and webhook URLs may contain secrets.
    logging.getLogger("httpx").setLevel(logging.WARNING)


class RequestContextMiddleware:
    """Sets the request ID, logs every request and turns unhandled exceptions into on_error's response.

    An exception handler for Exception would run outside all middleware, where the ID is already gone.
    """

    def __init__(self, app: ASGIApp, on_error: Callable[[], Response]) -> None:
        self.app = app
        self.on_error = on_error

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        sent_id = Headers(scope=scope).get("x-request-id", "")
        request_id = sent_id if VALID_REQUEST_ID.fullmatch(sent_id) else str(uuid4())
        token = request_id_var.set(request_id)
        # Without the query string, which may hold personal data.
        fields = {"method": scope["method"], "path": scope["path"], "status_code": None}
        start = perf_counter()
        finished = False

        def finish() -> None:
            nonlocal finished
            finished = True
            duration_ms = round((perf_counter() - start) * 1000, 2)
            logger.info("Request finished", extra={**fields, "duration_ms": duration_ms})

        async def send_with_id(message: Message) -> None:
            if message["type"] == "http.response.start":
                fields["status_code"] = message["status"]
                MutableHeaders(scope=message)["X-Request-ID"] = request_id
            await send(message)
            # Here and not at the end: background tasks run after the response and do not count.
            if message["type"] == "http.response.body" and not message.get("more_body"):
                finish()

        try:
            await self.app(scope, receive, send_with_id)
        except Exception:
            logger.exception("Unhandled exception", extra=fields)
            if fields["status_code"] is None:
                await self.on_error()(scope, receive, send_with_id)
            elif not finished:
                raise  # part of the response is already sent: only closing the connection shows the failure
        finally:
            if not finished:
                finish()
            request_id_var.reset(token)

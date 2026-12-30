"""Application factory, error responses and the health endpoints."""

import logging
from collections.abc import Mapping

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import DataError, IntegrityError, SQLAlchemyError
from starlette.exceptions import HTTPException

from app.api.deps import DbSession
from app.api.v1.router import router as v1_router
from app.core.config import get_settings
from app.core.logging import RequestContextMiddleware, configure_logging, request_id_var
from app.schemas.common import ErrorResponse, FieldError

logger = logging.getLogger("app")

# Constraint names are internal, so a violation is described in the API's own words.
CONFLICTS = {
    "ix_organizations_slug": "An organization with this slug already exists",
    "ix_users_email": "A user with this email already exists",
    "uq_projects_organization_key": "The organization already has a project with this key",
}


def error_response(
    status_code: int, detail: str, errors: list[FieldError] | None = None, headers: Mapping[str, str] | None = None
) -> JSONResponse:
    body = ErrorResponse(detail=detail, request_id=request_id_var.get() or "", errors=errors or [])
    return JSONResponse(body.model_dump(), status_code, headers)


def internal_error() -> JSONResponse:
    return error_response(status.HTTP_500_INTERNAL_SERVER_ERROR, "Internal server error")


async def handle_http_error(_: Request, exc: HTTPException) -> JSONResponse:
    return error_response(exc.status_code, exc.detail, headers=exc.headers)


async def handle_validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    # The rejected input is left out: it may be a secret, or a value such as NaN that JSON cannot hold.
    errors = [FieldError(field=".".join(map(str, e["loc"])), message=e["msg"]) for e in exc.errors()]
    return error_response(status.HTTP_422_UNPROCESSABLE_CONTENT, "The request is invalid", errors)


async def handle_integrity_error(_: Request, exc: IntegrityError) -> JSONResponse:
    constraint = getattr(getattr(exc.orig, "diag", None), "constraint_name", None)
    logger.warning("Constraint violated: %s", constraint)
    detail = CONFLICTS.get(constraint, "The request conflicts with existing data")
    return error_response(status.HTTP_409_CONFLICT, detail)


async def handle_data_error(_: Request, exc: DataError) -> JSONResponse:
    """Values that are valid JSON but that PostgreSQL cannot store, such as text with a NUL character."""
    logger.warning("PostgreSQL refused a value: %s", type(exc.orig).__name__)
    return error_response(status.HTTP_400_BAD_REQUEST, "The request contains a value that cannot be stored")


def health() -> dict[str, str]:
    """Liveness: the process answers. Does not use the database."""
    return {"status": "ok"}


def ready(db: DbSession) -> JSONResponse:
    """Readiness: the database answers too."""
    try:
        db.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        logger.error("Database unreachable: %s", type(exc).__name__)
        return JSONResponse({"status": "unavailable", "database": "unreachable"}, status.HTTP_503_SERVICE_UNAVAILABLE)
    return JSONResponse({"status": "ready", "database": "ok"})


def create_app() -> FastAPI:
    configure_logging(get_settings().log_level)
    app = FastAPI(title="ProofLoop API")
    app.add_middleware(RequestContextMiddleware, on_error=internal_error)
    app.add_exception_handler(HTTPException, handle_http_error)
    app.add_exception_handler(RequestValidationError, handle_validation_error)
    app.add_exception_handler(IntegrityError, handle_integrity_error)
    app.add_exception_handler(DataError, handle_data_error)
    app.add_api_route("/health", health, tags=["health"])
    app.add_api_route("/ready", ready, tags=["health"], responses={503: {"description": "Database unreachable"}})
    app.include_router(v1_router)
    return app


app = create_app()

"""Engine, session factory and the declarative base of all models."""

from collections.abc import Generator

from sqlalchemy import MetaData, create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings

# Fixed names, so that every migration can refer to a constraint without guessing.
NAMING_CONVENTION = {
    "ix": "ix_%(table_name)s_%(column_0_N_name)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


# Connects on first use, not on import. pre_ping replaces connections lost in a database restart.
# hide_parameters keeps row values out of logged exceptions. Without the timeout, an unreachable host blocks requests.
engine = create_engine(
    get_settings().database_url, pool_pre_ping=True, hide_parameters=True, connect_args={"connect_timeout": 5}
)
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)


def get_db() -> Generator[Session]:
    """FastAPI dependency: one session per request. The route commits; anything else is rolled back."""
    with SessionLocal() as session:
        yield session

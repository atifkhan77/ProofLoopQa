"""Settings from environment variables, with backend-fastapi/.env as the local fallback."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    # "ignore": the same .env also holds settings that other parts read.
    model_config = SettingsConfigDict(env_file=ENV_FILE, extra="ignore")

    database_url: str
    """Used by the application. Inside Docker the host is fastapi-db:5432."""

    alembic_database_url: str | None = None
    """Set only where migrations need another address, e.g. 127.0.0.1:5434 on the Docker host."""

    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    @property
    def migration_url(self) -> str:
        return self.alembic_database_url or self.database_url


@lru_cache
def get_settings() -> Settings:
    return Settings()

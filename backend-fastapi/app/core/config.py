"""Settings from environment variables, with backend-fastapi/.env as the local fallback."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    # "ignore": the same .env also holds settings that other parts read.
    # hide_input: a refused value may be a real secret, and startup errors end up in logs.
    model_config = SettingsConfigDict(env_file=ENV_FILE, extra="ignore", hide_input_in_errors=True)

    database_url: str
    """Used by the application. Inside Docker the host is fastapi-db:5432."""

    alembic_database_url: str | None = None
    """Set only where migrations need another address, e.g. 127.0.0.1:5434 on the Docker host."""

    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    jwt_secret_key: SecretStr = Field(min_length=32)
    """Whoever knows it can sign in as any user."""

    jwt_algorithm: Literal["HS256", "HS384", "HS512"] = "HS256"
    access_token_expire_minutes: int = Field(default=60, ge=1, le=1440)

    webhook_encryption_key: SecretStr = Field(min_length=32)
    """Encrypts the signing secrets in the database. After a change, every webhook has to be created again."""

    webhook_timeout_seconds: float = Field(default=5, gt=0, le=30)
    webhook_max_retries: int = Field(default=3, ge=0, le=10)
    """Retries after the first attempt, so 3 means up to 4 attempts."""

    webhook_allow_loopback: bool = False
    """Development only: lets webhooks call services on this machine."""

    @field_validator("jwt_secret_key", "webhook_encryption_key")
    @classmethod
    def refuse_placeholder(cls, value: SecretStr) -> SecretStr:
        """The placeholder of .env.example is public."""
        if value.get_secret_value().startswith("change_me"):
            raise ValueError('set a random value, e.g. from: python -c "import secrets; print(secrets.token_hex(32))"')
        return value

    @property
    def migration_url(self) -> str:
        return self.alembic_database_url or self.database_url


@lru_cache
def get_settings() -> Settings:
    return Settings()

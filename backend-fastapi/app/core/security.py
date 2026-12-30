"""Password hashing, access tokens and encryption of stored secrets."""

import base64
import hashlib
from datetime import UTC, datetime, timedelta
from uuid import UUID

import jwt
from cryptography.fernet import Fernet, InvalidToken
from pwdlib import PasswordHash

from app.core.config import get_settings
from app.db.models import User

password_hash = PasswordHash.recommended()  # Argon2id

# Checked when the email is unknown, so that the response takes as long as for a wrong password.
UNKNOWN_USER_HASH = password_hash.hash("no user has this hash")


def hash_password(password: str) -> str:
    return password_hash.hash(password)


def verify_password(password: str, hashed_password: str | None) -> bool:
    """hashed_password is None for an unknown user; the result is then always False."""
    matches = password_hash.verify(password, hashed_password or UNKNOWN_USER_HASH)
    return matches and hashed_password is not None


def create_access_token(user: User) -> str:
    settings = get_settings()
    now = datetime.now(UTC)
    claims = {
        "sub": str(user.id),
        "org_id": str(user.organization_id),
        "role": user.role.value,
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_expire_minutes),
    }
    return jwt.encode(claims, settings.jwt_secret_key.get_secret_value(), settings.jwt_algorithm)


def read_access_token(token: str) -> UUID | None:
    """The user ID of a valid token, None for any other. Role and organization are for clients to read:
    the API takes them from the database, so that a changed role applies at once.
    """
    settings = get_settings()
    try:
        claims = jwt.decode(
            token,
            settings.jwt_secret_key.get_secret_value(),
            algorithms=[settings.jwt_algorithm],
            options={"require": ["sub", "exp"]},
        )
        return UUID(claims["sub"])
    except (jwt.InvalidTokenError, ValueError):
        return None


class DecryptionError(Exception):
    """The value was encrypted with another key."""


def _fernet() -> Fernet:
    # Fernet needs exactly 32 bytes. A plain hash is enough because the key is random, not a password.
    key = get_settings().webhook_encryption_key.get_secret_value()
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(key.encode()).digest()))


def encrypt_secret(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt_secret(value: str) -> str:
    try:
        return _fernet().decrypt(value).decode()
    except InvalidToken as exc:
        raise DecryptionError from exc

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import jwt
import pytest
from sqlalchemy import func, select

from app.core.config import get_settings
from app.core.security import create_access_token
from app.db.models import Organization, User, UserRole

PASSWORD = "test-fake-password-1"


@pytest.fixture
def registration() -> dict:
    unique = uuid4().hex
    return {
        "organization_name": "Acme",
        "organization_slug": f"test-{unique}",
        "email": f"{unique}@example.com",
        "password": PASSWORD,
    }


@pytest.fixture
def registered(anonymous, registration) -> dict:
    response = anonymous.post("/api/v1/auth/register", json=registration)
    assert response.status_code == 201, response.text
    return registration


def login(client, email: str, password: str = PASSWORD):
    return client.post("/api/v1/auth/login", json={"email": email, "password": password})


def get_me(client, token: str):
    return client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})


def sign(claims: dict, key: str | None = None) -> str:
    settings = get_settings()
    return jwt.encode(claims, key or settings.jwt_secret_key.get_secret_value(), settings.jwt_algorithm)


# --- Register


def test_register_creates_organization_with_admin(anonymous, registration):
    response = anonymous.post("/api/v1/auth/register", json=registration)

    assert response.status_code == 201
    user, organization = response.json()["user"], response.json()["organization"]
    assert organization["slug"] == registration["organization_slug"]
    assert (user["role"], user["organization_id"]) == ("admin", organization["id"])
    assert user["full_name"] == registration["email"].split("@")[0]


def test_register_stores_only_a_hash_and_returns_neither(anonymous, db, registration):
    response = anonymous.post("/api/v1/auth/register", json=registration)

    stored = db.scalar(select(User.hashed_password).where(User.email == registration["email"]))
    assert stored.startswith("$argon2id$")
    assert PASSWORD not in response.text
    assert "password" not in response.text


@pytest.mark.parametrize(
    ("same", "detail"),
    [
        ("email", "A user with this email already exists"),
        ("organization_slug", "An organization with this slug already exists"),
    ],
)
def test_register_with_used_value_returns_409_and_creates_nothing(anonymous, db, registered, same, detail):
    unique = uuid4().hex
    second = registered | {"organization_slug": f"test-{unique}", "email": f"{unique}@example.com"}
    second[same] = registered[same]
    count = select(func.count()).select_from(Organization)
    before = db.scalar(count)

    response = anonymous.post("/api/v1/auth/register", json=second)

    assert response.status_code == 409
    assert response.json()["detail"] == detail
    assert db.scalar(count) == before


def test_register_treats_email_case_as_the_same_address(anonymous, registered):
    second = registered | {"organization_slug": f"test-{uuid4().hex}", "email": registered["email"].upper()}

    response = anonymous.post("/api/v1/auth/register", json=second)

    assert response.status_code == 409


@pytest.mark.parametrize(
    ("change", "field"),
    [
        ({"password": "short-1"}, "body.password"),
        ({"password": "x" * 129}, "body.password"),
        ({"email": "not-an-email"}, "body.email"),
        ({"role": "admin"}, "body.role"),
    ],
)
def test_register_with_invalid_body_returns_422(anonymous, registration, change, field):
    response = anonymous.post("/api/v1/auth/register", json=registration | change)

    assert response.status_code == 422
    assert [error["field"] for error in response.json()["errors"]] == [field]


@pytest.mark.parametrize("slug", ["", "Acme", "a b", "-a", "a--b", "a\n", "x" * 101])
def test_register_with_invalid_slug_returns_422(anonymous, registration, slug):
    response = anonymous.post("/api/v1/auth/register", json=registration | {"organization_slug": slug})

    assert response.status_code == 422
    assert [error["field"] for error in response.json()["errors"]] == ["body.organization_slug"]


# --- Login


def test_login_returns_token_with_the_documented_claims(anonymous, registered):
    response = login(anonymous, registered["email"].upper())

    assert response.status_code == 200
    assert response.json().keys() == {"access_token", "token_type"}
    assert response.json()["token_type"] == "bearer"
    token = response.json()["access_token"]
    me = get_me(anonymous, token).json()
    claims = jwt.decode(token, options={"verify_signature": False})
    assert (claims["sub"], claims["org_id"], claims["role"]) == (me["id"], me["organization_id"], "admin")
    assert claims["exp"] - claims["iat"] == get_settings().access_token_expire_minutes * 60


def test_login_failures_are_indistinguishable(anonymous, db, registered):
    wrong_password = login(anonymous, registered["email"], "test-wrong-password")
    unknown_email = login(anonymous, f"{uuid4().hex}@example.com")
    db.scalar(select(User).where(User.email == registered["email"])).is_active = False
    db.commit()

    inactive = login(anonymous, registered["email"])

    for response in (wrong_password, unknown_email, inactive):
        assert response.status_code == 401
        assert response.json()["detail"] == "Invalid email or password"
        assert response.headers["WWW-Authenticate"] == "Bearer"


def test_login_with_unknown_email_still_verifies_a_hash(anonymous, monkeypatch):
    # Without it the faster response would reveal that the email is unknown.
    verified = []
    monkeypatch.setattr("pwdlib.PasswordHash.verify", lambda self, password, hash: verified.append(hash) or True)

    response = login(anonymous, f"{uuid4().hex}@example.com")

    assert response.status_code == 401
    assert len(verified) == 1 and verified[0].startswith("$argon2id$")


# --- Tokens


def test_me_returns_the_profile_without_the_hash(client, user):
    response = client.get("/api/v1/auth/me")

    assert response.status_code == 200
    assert response.json().keys() == {
        "id",
        "created_at",
        "updated_at",
        "organization_id",
        "email",
        "full_name",
        "role",
    }
    assert (response.json()["email"], response.json()["role"]) == (user.email, "admin")


@pytest.mark.parametrize("header", [None, "Bearer", "Bearer ", "Bearer not.a.token", "Basic dXNlcjpwYXNz"])
def test_missing_or_malformed_token_returns_401(anonymous, header):
    response = anonymous.get("/api/v1/auth/me", headers={"Authorization": header} if header else {})

    assert response.status_code == 401
    assert response.json()["detail"] == "Not authenticated"
    assert response.headers["WWW-Authenticate"] == "Bearer"


def test_forged_or_expired_tokens_return_401(anonymous, user):
    later, earlier = datetime.now(UTC) + timedelta(hours=1), datetime.now(UTC) - timedelta(seconds=1)
    valid = {"sub": str(user.id), "exp": later}
    header, payload, signature = create_access_token(user).split(".")
    other_payload = sign(valid | {"role": "admin"}).split(".")[1]
    tokens = {
        "expired": sign(valid | {"exp": earlier}),
        "other key": sign(valid, key="test-fake-key-" + "x" * 32),
        "changed payload": f"{header}.{other_payload}.{signature}",
        "unsigned": jwt.encode(valid, None, algorithm="none"),
        "no expiry": sign({"sub": str(user.id)}),
        "no subject": sign({"exp": later}),
        "subject not an ID": sign(valid | {"sub": "admin"}),
        "unknown user": sign(valid | {"sub": str(uuid4())}),
    }

    statuses = {name: get_me(anonymous, token).status_code for name, token in tokens.items()}

    assert statuses == dict.fromkeys(tokens, 401)
    assert get_me(anonymous, sign(valid)).status_code == 200  # the tokens above fail for the named reason


def test_deactivated_user_loses_access_at_once(client, db, user):
    before = client.get("/api/v1/auth/me").status_code
    user.is_active = False
    db.commit()

    response = client.get("/api/v1/auth/me")

    assert (before, response.status_code) == (200, 401)


def test_role_comes_from_the_database_not_from_the_token(client, db, user):
    user.role = UserRole.VIEWER  # the client still sends the token issued to the admin
    db.commit()

    response = client.post("/api/v1/projects", json={"name": "Core", "key": "CORE"})

    assert response.status_code == 403

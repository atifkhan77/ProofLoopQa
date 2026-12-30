"""Fixtures. The tests use the real PostgreSQL of fastapi-db and leave nothing in it."""

from collections.abc import Callable, Generator
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Connection, create_engine
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import create_access_token
from app.db.models import Organization, User, UserRole
from app.db.session import get_db
from app.main import create_app
from app.schemas.organization import OrganizationRead

Record = dict[str, Any]
Create = Callable[..., Record]


@pytest.fixture(scope="session")
def engine():
    engine = create_engine(get_settings().migration_url, connect_args={"connect_timeout": 5})
    yield engine
    engine.dispose()


@pytest.fixture
def connection(engine) -> Generator[Connection]:
    """One transaction per test, rolled back at the end."""
    with engine.connect() as connection:
        transaction = connection.begin()
        yield connection
        transaction.rollback()


@pytest.fixture
def app(connection: Connection) -> FastAPI:
    """Every request gets its own session, as in production, but a commit only releases a savepoint."""

    def get_test_db() -> Generator[Session]:
        with Session(connection, join_transaction_mode="create_savepoint", expire_on_commit=False) as session:
            yield session

    app = create_app()
    app.dependency_overrides[get_db] = get_test_db
    return app


@pytest.fixture
def anonymous(app: FastAPI) -> TestClient:
    return TestClient(app)


@pytest.fixture
def db(connection: Connection) -> Generator[Session]:
    """For what the API has no route for, such as adding a second user."""
    with Session(connection, join_transaction_mode="create_savepoint", expire_on_commit=False) as session:
        yield session


@pytest.fixture
def create_organization(db: Session) -> Callable[[], Record]:
    def create_organization() -> Record:
        # Slugs are unique in the whole database, which may hold development data.
        organization = Organization(name="Acme", slug=f"test-{uuid4().hex}")
        db.add(organization)
        db.commit()
        return OrganizationRead.model_validate(organization).model_dump(mode="json")

    return create_organization


@pytest.fixture
def organization(create_organization: Callable[[], Record]) -> Record:
    return create_organization()


@pytest.fixture
def create_user(db: Session) -> Callable[..., User]:
    def create_user(organization: Record, role: UserRole = UserRole.ADMIN, **fields: Any) -> User:
        user = User(
            organization_id=UUID(organization["id"]),
            email=f"{uuid4().hex}@example.com",
            full_name="Test User",
            hashed_password="not a hash: this user cannot log in",
            role=role,
            **fields,
        )
        db.add(user)
        db.commit()
        return user

    return create_user


@pytest.fixture
def client_of(app: FastAPI) -> Callable[[User], TestClient]:
    """A client that sends the user's access token."""
    return lambda user: TestClient(app, headers={"Authorization": f"Bearer {create_access_token(user)}"})


@pytest.fixture
def user(create_user: Callable[..., User], organization: Record) -> User:
    return create_user(organization)


@pytest.fixture
def client(client_of: Callable[[User], TestClient], user: User) -> TestClient:
    """Signed in as an admin of the organization fixture."""
    return client_of(user)


@pytest.fixture
def create(client: TestClient) -> Create:
    """Creates a record through the API: create("projects", organization_id=..., name=..., key=...)."""

    def create(resource: str, **body: Any) -> Record:
        response = client.post(f"/api/v1/{resource}", json=body)
        assert response.status_code == 201, response.text
        return response.json()

    return create


@pytest.fixture
def project(create: Create) -> Record:
    return create("projects", name="Core", key="CORE")


@pytest.fixture
def environment(create: Create, project: Record) -> Record:
    return create("environments", project_id=project["id"], name="staging", base_url="https://staging.example.com")

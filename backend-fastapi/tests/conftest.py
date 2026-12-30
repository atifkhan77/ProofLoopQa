"""Fixtures. The tests use the real PostgreSQL of fastapi-db and leave nothing in it."""

from collections.abc import Callable, Generator
from ipaddress import ip_address
from typing import Any
from uuid import UUID, uuid4

import httpx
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
from app.services.webhooks import WebhookSender, get_webhook_sender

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
def session_factory(connection: Connection) -> Callable[[], Session]:
    """Sessions in the test's transaction: a commit only releases a savepoint."""
    return lambda: Session(connection, join_transaction_mode="create_savepoint", expire_on_commit=False)


class FakeReceiver:
    """The internet as webhooks see it: DNS and one server that answers everything."""

    def __init__(self) -> None:
        self.addresses = {"localhost": ["127.0.0.1", "::1"]}
        self.replies: list[int | Exception] = []
        """For the next requests: a status or a network error. Then always 200."""
        self.requests: list[httpx.Request] = []
        self.waits: list[float] = []

    def resolve(self, host: str) -> list[str]:
        try:
            return [str(ip_address(host))]
        except ValueError:
            return self.addresses.get(host, ["93.184.215.14"])

    async def answer(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        reply = self.replies.pop(0) if self.replies else 200
        if isinstance(reply, Exception):
            raise reply
        return httpx.Response(reply)

    async def sleep(self, seconds: float) -> None:
        self.waits.append(seconds)


@pytest.fixture
def receiver() -> FakeReceiver:
    return FakeReceiver()


@pytest.fixture
def webhook_sender(session_factory: Callable[[], Session], receiver: FakeReceiver) -> WebhookSender:
    return WebhookSender(
        session_factory=session_factory,
        timeout=5,
        max_retries=3,
        transport=httpx.MockTransport(receiver.answer),
        sleep=receiver.sleep,
        resolve=receiver.resolve,
    )


@pytest.fixture
def app(session_factory: Callable[[], Session], webhook_sender: WebhookSender) -> FastAPI:
    """Every request gets its own session, as in production."""

    def get_test_db() -> Generator[Session]:
        with session_factory() as session:
            yield session

    app = create_app()
    app.dependency_overrides[get_db] = get_test_db
    app.dependency_overrides[get_webhook_sender] = lambda: webhook_sender
    return app


@pytest.fixture
def anonymous(app: FastAPI) -> TestClient:
    return TestClient(app)


@pytest.fixture
def db(session_factory: Callable[[], Session]) -> Generator[Session]:
    """For what the API has no route for, such as adding a second user."""
    with session_factory() as session:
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

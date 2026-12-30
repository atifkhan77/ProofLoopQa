from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.db.session import get_db


def use_unreachable_database(app: FastAPI) -> None:
    # Nothing listens on port 1, so this is a real connection failure.
    engine = create_engine("postgresql+psycopg://nobody@127.0.0.1:1/none", connect_args={"connect_timeout": 2})

    def get_broken_db():
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_db] = get_broken_db


def test_ready_with_database_returns_200(anonymous: TestClient):
    response = anonymous.get("/ready")

    assert response.status_code == 200
    assert response.json() == {"status": "ready", "database": "ok"}


def test_ready_with_unreachable_database_returns_503(app: FastAPI, anonymous: TestClient):
    use_unreachable_database(app)

    response = anonymous.get("/ready")

    assert response.status_code == 503
    assert response.json() == {"status": "unavailable", "database": "unreachable"}


def test_health_with_unreachable_database_returns_200(app: FastAPI, anonymous: TestClient):
    use_unreachable_database(app)

    response = anonymous.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}

from uuid import uuid4

import pytest
from sqlalchemy import text

URL = "/api/v1/executions"


def assertion(passed: bool = True, endpoint: str = "/users") -> dict:
    return {
        "endpoint": endpoint,
        "method": "GET",
        "expected_status": 200,
        "actual_status": 200 if passed else 500,
        "passed": passed,
    }


@pytest.fixture
def create_execution(create, project, environment):
    def create_execution(**body):
        return create("executions", project_id=project["id"], environment_id=environment["id"], **body)

    return create_execution


def test_create_execution_with_assertions_can_be_read_back(client, create_execution):
    created = create_execution(
        status="failed",
        summary_json={"browser": "chromium"},
        started_at="2026-12-30T10:00:00Z",
        completed_at="2026-12-30T10:01:00Z",
        api_assertions=[assertion(endpoint="/a"), assertion(passed=False, endpoint="/b")],
    )

    response = client.get(f"{URL}/{created['id']}")

    assert response.status_code == 200
    assert response.json() == created
    assert [(item["endpoint"], item["passed"]) for item in created["api_assertions"]] == [("/a", True), ("/b", False)]
    assert created["release_gate"] is None


def test_create_execution_without_optional_fields_uses_defaults(connection, create_execution):
    created = create_execution()

    assert (created["status"], created["api_assertions"]) == ("pending", [])
    query = text("SELECT summary_json IS NULL FROM test_executions WHERE id = :id")
    assert connection.scalar(query, {"id": created["id"]}) is True


def test_create_execution_with_environment_of_other_project_returns_404(client, create, organization, environment):
    other = create("projects", organization_id=organization["id"], name="Auth", key="AUTH")

    response = client.post(URL, json={"project_id": other["id"], "environment_id": environment["id"]})

    assert response.status_code == 404
    assert response.json()["detail"] == "Environment not found"


def test_create_execution_checks_that_user_belongs_to_the_organization(
    client, connection, create_organization, organization, project, environment
):
    insert = text(
        "INSERT INTO users (organization_id, email, full_name) VALUES (:org, :email, 'Test User') RETURNING id::text"
    )
    member, stranger = (
        connection.scalar(insert, {"org": org["id"], "email": f"{uuid4().hex}@example.com"})
        for org in (organization, create_organization())
    )
    body = {"project_id": project["id"], "environment_id": environment["id"]}

    responses = [client.post(URL, json=body | {"triggered_by_user_id": user}) for user in (member, stranger)]

    assert [response.status_code for response in responses] == [201, 404]
    assert responses[1].json()["detail"] == "User not found"


@pytest.mark.parametrize(
    "change",
    [
        {"status": "done"},
        {"duration_ms": -1},
        {"duration_ms": 2**31},
        {"started_at": "2026-12-30T10:00:00"},
        {"started_at": "0001-01-01T00:00:00+14:00"},
        {"started_at": "2026-12-30T10:00:00Z", "completed_at": "2026-12-30T09:00:00Z"},
        {"api_assertions": [assertion() | {"method": "FETCH"}]},
        {"api_assertions": [assertion()] * 1001},
    ],
)
def test_create_execution_with_invalid_body_returns_422(client, project, environment, change):
    body = {"project_id": project["id"], "environment_id": environment["id"]} | change

    response = client.post(URL, json=body)

    assert response.status_code == 422


def test_list_executions_filters_by_status(client, project, create_execution):
    failed = create_execution(status="failed")
    create_execution(status="passed")

    response = client.get(URL, params={"project_id": project["id"], "status": "failed"})
    everything = client.get(URL, params={"project_id": project["id"]})

    assert [item["id"] for item in response.json()["items"]] == [failed["id"]]
    assert response.json()["total"] == 1
    assert everything.json()["total"] == 2


def test_get_unknown_execution_returns_404(client):
    response = client.get(f"{URL}/{uuid4()}")

    assert response.status_code == 404


@pytest.mark.parametrize(
    ("min_pass_rate", "decision"),
    [(75, "approved"), (75.1, "blocked"), (100, "blocked"), (0, "approved")],
)
def test_release_gate_compares_pass_rate_with_threshold(client, create_execution, min_pass_rate, decision):
    execution = create_execution(api_assertions=[assertion(), assertion(), assertion(), assertion(passed=False)])

    response = client.post(f"{URL}/{execution['id']}/release-gate", json={"min_pass_rate": min_pass_rate})

    assert response.status_code == 201
    assert response.json()["actual_pass_rate"] == 75
    assert response.json()["decision"] == decision


def test_release_gate_with_empty_body_requires_every_assertion_to_pass(client, create_execution):
    execution = create_execution(api_assertions=[assertion()])

    response = client.post(f"{URL}/{execution['id']}/release-gate", json={})

    assert (response.json()["min_pass_rate"], response.json()["decision"]) == (100, "approved")


def test_get_execution_returns_the_latest_release_gate(client, create, create_execution):
    execution = create_execution(api_assertions=[assertion(), assertion(passed=False)])
    create(f"executions/{execution['id']}/release-gate", min_pass_rate=100)
    latest = create(f"executions/{execution['id']}/release-gate", min_pass_rate=50)

    response = client.get(f"{URL}/{execution['id']}")

    assert response.json()["release_gate"] == latest


def test_release_gate_without_assertions_returns_409(client, create_execution):
    execution = create_execution()

    response = client.post(f"{URL}/{execution['id']}/release-gate", json={})

    assert response.status_code == 409
    assert response.json()["detail"] == "The execution has no assertions to evaluate"


@pytest.mark.parametrize("min_pass_rate", [-1, 100.5, "high"])
def test_release_gate_with_invalid_threshold_returns_422(client, create_execution, min_pass_rate):
    execution = create_execution(api_assertions=[assertion()])

    response = client.post(f"{URL}/{execution['id']}/release-gate", json={"min_pass_rate": min_pass_rate})

    assert response.status_code == 422


def test_release_gate_of_unknown_execution_returns_404(client):
    response = client.post(f"{URL}/{uuid4()}/release-gate", json={})

    assert response.status_code == 404

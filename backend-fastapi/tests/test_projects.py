from uuid import uuid4

import pytest
from sqlalchemy import text

URL = "/api/v1/projects"


def test_create_project_can_be_read_back(client, project):
    response = client.get(f"{URL}/{project['id']}")

    assert response.status_code == 200
    assert response.json() == project


def test_create_project_with_used_key_returns_409(client, organization, project):
    body = {"organization_id": organization["id"], "name": "Other", "key": project["key"]}

    response = client.post(URL, json=body, headers={"X-Request-ID": "duplicate-1"})

    assert response.status_code == 409
    assert response.json() == {
        "detail": "The organization already has a project with this key",
        "request_id": "duplicate-1",
        "errors": [],
    }


def test_create_project_with_key_of_other_organization_succeeds(client_of, create_user, create_organization, project):
    other_client = client_of(create_user(create_organization()))

    response = other_client.post(URL, json={"name": "Core", "key": project["key"]})

    assert response.status_code == 201


def test_create_project_in_unknown_organization_returns_404(client):
    response = client.post(URL, json={"organization_id": str(uuid4()), "name": "Core", "key": "CORE"})

    assert response.status_code == 404
    assert response.json()["detail"] == "Organization not found"


@pytest.mark.parametrize(
    ("change", "field"),
    [({"key": "core"}, "body.key"), ({"name": "  "}, "body.name"), ({"nmae": "typo"}, "body.nmae")],
)
def test_create_project_with_invalid_body_returns_422(client, organization, change, field):
    body = {"organization_id": organization["id"], "name": "Core", "key": "CORE"} | change

    response = client.post(URL, json=body)

    assert response.status_code == 422
    assert [error["field"] for error in response.json()["errors"]] == [field]


def test_list_projects_pages_contain_every_project_once(client, create, organization):
    ids = {create("projects", organization_id=organization["id"], name="P", key=f"P{n}")["id"] for n in range(5)}
    params = {"organization_id": organization["id"], "limit": 2}

    pages = [client.get(URL, params=params | {"offset": offset}).json() for offset in (0, 2, 4)]

    assert [len(page["items"]) for page in pages] == [2, 2, 1]
    assert {item["id"] for page in pages for item in page["items"]} == ids
    assert {page["total"] for page in pages} == {5}


def test_list_projects_excludes_other_organizations(client_of, create_user, create_organization, project):
    other_client = client_of(create_user(create_organization()))

    response = other_client.get(URL)

    assert response.json() == {"items": [], "total": 0, "limit": 20, "offset": 0}


@pytest.mark.parametrize("params", [{"limit": 0}, {"limit": 101}, {"offset": -1}, {"organization_id": "x"}])
def test_list_projects_with_invalid_parameter_returns_422(client, params):
    response = client.get(URL, params=params)

    assert response.status_code == 422


def test_list_projects_without_organization_uses_the_own_one(client, project):
    response = client.get(URL)

    assert response.json()["items"] == [project]


def test_update_project_changes_only_sent_fields(client, project):
    response = client.patch(f"{URL}/{project['id']}", json={"description": "Payments core"})

    assert response.status_code == 200
    ignored = {"updated_at": None}
    assert response.json() | ignored == project | {"description": "Payments core"} | ignored
    assert client.get(f"{URL}/{project['id']}").json() == response.json()


def test_update_project_with_null_description_clears_it(client, project):
    client.patch(f"{URL}/{project['id']}", json={"description": "Old"})

    response = client.patch(f"{URL}/{project['id']}", json={"description": None})

    assert response.json()["description"] is None


@pytest.mark.parametrize("body", [{"name": None}, {"key": None}, {"organization_id": str(uuid4())}])
def test_update_project_with_invalid_body_returns_422(client, project, body):
    response = client.patch(f"{URL}/{project['id']}", json=body)

    assert response.status_code == 422


def test_update_project_to_used_key_returns_409_and_changes_nothing(client, create, organization, project):
    other = create("projects", organization_id=organization["id"], name="Auth", key="AUTH")

    response = client.patch(f"{URL}/{other['id']}", json={"key": project["key"]})

    assert response.status_code == 409
    assert client.get(f"{URL}/{other['id']}").json() == other


def test_delete_project_removes_it_with_its_history(client, create, connection, project, environment):
    assertion = {"endpoint": "/", "method": "GET", "expected_status": 200, "actual_status": 200, "passed": True}
    execution = create(
        "executions", project_id=project["id"], environment_id=environment["id"], api_assertions=[assertion]
    )
    create(f"executions/{execution['id']}/release-gate")

    response = client.delete(f"{URL}/{project['id']}")
    # Checks the deferred foreign keys now. In production that happens at commit, which tests never reach.
    connection.execute(text("SET CONSTRAINTS ALL IMMEDIATE"))

    assert response.status_code == 204
    assert client.get(f"{URL}/{project['id']}").status_code == 404
    assert client.get(f"/api/v1/executions/{execution['id']}").status_code == 404


@pytest.mark.parametrize(("method", "body"), [("GET", None), ("PATCH", {"name": "New"}), ("DELETE", None)])
def test_unknown_project_returns_404(client, method, body):
    response = client.request(method, f"{URL}/{uuid4()}", json=body)

    assert response.status_code == 404
    assert response.json()["detail"] == "Project not found"

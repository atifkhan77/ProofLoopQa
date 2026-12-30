"""An admin of organization A, the caller of every request here, must not reach anything of organization B."""

from uuid import uuid4

import pytest

ASSERTION = {"endpoint": "/", "method": "GET", "expected_status": 200, "actual_status": 200, "passed": True}


@pytest.fixture
def other_client(client_of, create_user, create_organization):
    return client_of(create_user(create_organization()))


@pytest.fixture
def other(other_client) -> dict:
    """The IDs of one record of each kind in organization B."""

    def create(resource, **body):
        response = other_client.post(f"/api/v1/{resource}", json=body)
        assert response.status_code == 201, response.text
        return response.json()

    project = create("projects", name="Secret", key="SECRET")
    environment = create("environments", project_id=project["id"], name="prod", base_url="https://b.example.com")
    ids = {"project_id": project["id"], "environment_id": environment["id"]}
    execution = create("executions", **ids, api_assertions=[ASSERTION])
    webhook = create("webhooks", url="https://hooks.example.com/b")
    create(f"executions/{execution['id']}/release-gate", name="passes")
    return {"organization": project["organization_id"], "execution": execution["id"], "webhook": webhook["id"]} | {
        "project": project["id"],
        "environment": environment["id"],
    }


def requests_for(ids: dict, own_project: str, own_environment: str) -> dict:
    """Every way to name a record of B."""
    project, execution = f"/projects/{ids['project']}", f"/executions/{ids['execution']}"
    webhook = f"/webhooks/{ids['webhook']}"
    environment = {"name": "x", "base_url": "https://x.example.com"}
    return {
        "get organization": ("GET", f"/organizations/{ids['organization']}", None),
        "list projects": ("GET", f"/projects?organization_id={ids['organization']}", None),
        "create project": ("POST", "/projects", {"organization_id": ids["organization"], "name": "x", "key": "X"}),
        "get project": ("GET", project, None),
        "update project": ("PATCH", project, {"name": "x"}),
        "delete project": ("DELETE", project, None),
        "list environments": ("GET", f"/environments?project_id={ids['project']}", None),
        "create environment": ("POST", "/environments", environment | {"project_id": ids["project"]}),
        "list executions": ("GET", f"/executions?project_id={ids['project']}", None),
        "get execution": ("GET", execution, None),
        "evaluate release gate": ("POST", f"{execution}/release-gate", {}),
        "list deliveries": ("GET", f"{webhook}/deliveries", None),
        "update webhook": ("PATCH", webhook, {"is_active": False}),
        "ping webhook": ("POST", f"{webhook}/ping", None),
        "delete webhook": ("DELETE", webhook, None),
        "create execution": (
            "POST",
            "/executions",
            {"project_id": ids["project"], "environment_id": ids["environment"]},
        ),
        "create execution, own environment": (
            "POST",
            "/executions",
            {"project_id": ids["project"], "environment_id": own_environment},
        ),
        "create execution, own project": (
            "POST",
            "/executions",
            {"project_id": own_project, "environment_id": ids["environment"]},
        ),
    }


def send_all(client, requests: dict) -> dict:
    responses = {
        name: client.request(method, f"/api/v1{path}", json=body) for name, (method, path, body) in requests.items()
    }
    return {name: (response.status_code, response.json()["detail"]) for name, response in responses.items()}


def test_records_of_other_organization_look_like_unknown_ones(client, project, environment, other):
    unknown = {kind: str(uuid4()) for kind in other}

    foreign_results = send_all(client, requests_for(other, project["id"], environment["id"]))
    unknown_results = send_all(client, requests_for(unknown, project["id"], environment["id"]))

    assert {name: status for name, (status, _) in foreign_results.items()} == dict.fromkeys(foreign_results, 404)
    assert foreign_results == unknown_results


def test_refused_requests_change_nothing_in_the_other_organization(client, other_client, project, environment, other):
    paths = [
        "/projects",
        f"/projects/{other['project']}",
        f"/environments?project_id={other['project']}",
        f"/executions?project_id={other['project']}",
        f"/executions/{other['execution']}",
        "/webhooks",
        f"/webhooks/{other['webhook']}/deliveries",
    ]
    before = [other_client.get(f"/api/v1{path}").json() for path in paths]

    send_all(client, requests_for(other, project["id"], environment["id"]))

    assert [other_client.get(f"/api/v1{path}").json() for path in paths] == before


def test_lists_contain_only_own_records(client, organization, project, other):
    organizations = client.get("/api/v1/organizations").json()
    projects = client.get("/api/v1/projects").json()
    webhooks = client.get("/api/v1/webhooks").json()

    assert (organizations["items"], organizations["total"]) == ([organization], 1)
    assert (projects["items"], projects["total"]) == ([project], 1)
    assert (webhooks["items"], webhooks["total"]) == ([], 0)


def test_project_cannot_be_moved_to_other_organization(client, project, other):
    response = client.patch(f"/api/v1/projects/{project['id']}", json={"organization_id": other["organization"]})

    assert response.status_code == 422
    assert client.get(f"/api/v1/projects/{project['id']}").json() == project

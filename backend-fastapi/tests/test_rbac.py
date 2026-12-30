from uuid import uuid4

import pytest

from app.db.models import UserRole

PUBLIC = {("post", "/api/v1/auth/register"), ("post", "/api/v1/auth/login")}
ASSERTION = {"endpoint": "/", "method": "GET", "expected_status": 200, "actual_status": 200, "passed": True}


@pytest.fixture
def requests(create, organization, project, environment) -> dict:
    """One valid request per route, with the status it returns if the role allows it."""
    ids = {"project_id": project["id"], "environment_id": environment["id"]}
    execution = create("executions", **ids, api_assertions=[ASSERTION])
    return {
        "list organizations": ("GET", "/organizations", None, 200),
        "get organization": ("GET", f"/organizations/{organization['id']}", None, 200),
        "create organization": ("POST", "/organizations", {"name": "New", "slug": f"test-{uuid4().hex}"}, 201),
        "list projects": ("GET", "/projects", None, 200),
        "get project": ("GET", f"/projects/{project['id']}", None, 200),
        "create project": ("POST", "/projects", {"name": "New", "key": "NEW"}, 201),
        "update project": ("PATCH", f"/projects/{project['id']}", {"name": "Renamed"}, 200),
        "delete project": ("DELETE", f"/projects/{project['id']}", None, 204),
        "list environments": ("GET", f"/environments?project_id={project['id']}", None, 200),
        "create environment": (
            "POST",
            "/environments",
            {"project_id": project["id"], "name": "dev", "base_url": "https://dev.example.com"},
            201,
        ),
        "list executions": ("GET", f"/executions?project_id={project['id']}", None, 200),
        "get execution": ("GET", f"/executions/{execution['id']}", None, 200),
        "create execution": ("POST", "/executions", ids, 201),
        "evaluate release gate": ("POST", f"/executions/{execution['id']}/release-gate", {}, 201),
    }


READS = {
    "list organizations",
    "get organization",
    "list projects",
    "get project",
    "list environments",
    "list executions",
    "get execution",
}
EDITS = {"create project", "update project", "create environment", "create execution", "evaluate release gate"}
ALLOWED = {
    UserRole.VIEWER: READS,
    UserRole.EDITOR: READS | EDITS,
    UserRole.ADMIN: READS | EDITS | {"create organization", "delete project"},
}


@pytest.mark.parametrize("role", list(UserRole))
def test_role_can_do_exactly_what_the_matrix_allows(client_of, create_user, organization, requests, role):
    client = client_of(create_user(organization, role))
    deletes_last = sorted(requests, key=lambda name: name == "delete project")

    actual = {}
    for name in deletes_last:
        method, path, body, _ = requests[name]
        actual[name] = client.request(method, f"/api/v1{path}", json=body).status_code

    assert actual == {name: requests[name][3] if name in ALLOWED[role] else 403 for name in requests}


def test_refused_role_changes_nothing(client, client_of, create_user, organization, project):
    viewer = client_of(create_user(organization, UserRole.VIEWER))

    response = viewer.patch(f"/api/v1/projects/{project['id']}", json={"name": "Changed"})

    assert response.json()["detail"] == "Your role does not allow this"
    assert client.get(f"/api/v1/projects/{project['id']}").json() == project


def test_every_route_except_register_and_login_requires_a_token(app, anonymous):
    # Reads the routes from OpenAPI, so that a route added later is covered too.
    routes = [
        (method, path)
        for path, methods in app.openapi()["paths"].items()
        for method in methods
        if path.startswith("/api/v1") and (method, path) not in PUBLIC
    ]

    statuses = {route: anonymous.request(route[0], route[1]).status_code for route in routes}

    assert len(routes) >= 15
    assert statuses == dict.fromkeys(routes, 401)

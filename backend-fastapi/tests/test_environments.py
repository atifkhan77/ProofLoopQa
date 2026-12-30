from uuid import uuid4

import pytest

URL = "/api/v1/environments"


def test_list_environments_returns_those_of_the_project(client, project, environment):
    response = client.get(URL, params={"project_id": project["id"]})

    assert response.status_code == 200
    assert response.json() == {"items": [environment], "total": 1, "limit": 20, "offset": 0}


def test_create_environment_in_unknown_project_returns_404(client):
    body = {"project_id": str(uuid4()), "name": "staging", "base_url": "https://example.com"}

    response = client.post(URL, json=body)

    assert response.status_code == 404
    assert response.json()["detail"] == "Project not found"


@pytest.mark.parametrize("base_url", ["example.com", "javascript:alert(1)", "ftp://example.com", ""])
def test_create_environment_with_invalid_url_returns_422(client, project, base_url):
    response = client.post(URL, json={"project_id": project["id"], "name": "staging", "base_url": base_url})

    assert response.status_code == 422
    assert [error["field"] for error in response.json()["errors"]] == ["body.base_url"]

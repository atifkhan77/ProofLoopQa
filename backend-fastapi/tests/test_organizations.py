from uuid import uuid4

import pytest


def test_get_own_organization_returns_it(client, organization):
    response = client.get(f"/api/v1/organizations/{organization['id']}")

    assert response.status_code == 200
    assert response.json() == organization


def test_create_organization_with_used_slug_returns_409(client, organization):
    response = client.post("/api/v1/organizations", json={"name": "Other", "slug": organization["slug"]})

    assert response.status_code == 409
    assert response.json()["detail"] == "An organization with this slug already exists"


@pytest.mark.parametrize("slug", ["", "Acme", "a b", "-a", "a--b", "a\n", "x" * 101])
def test_create_organization_with_invalid_slug_returns_422(client, slug):
    response = client.post("/api/v1/organizations", json={"name": "Acme", "slug": slug})

    assert response.status_code == 422
    assert [error["field"] for error in response.json()["errors"]] == ["body.slug"]


def test_create_organization_does_not_give_the_creator_access(client):
    created = client.post("/api/v1/organizations", json={"name": "New", "slug": f"test-{uuid4().hex}"})

    response = client.get(f"/api/v1/organizations/{created.json()['id']}")

    assert created.status_code == 201
    assert response.status_code == 404


def test_list_organizations_returns_only_the_own_one(client, create_organization, organization):
    create_organization()

    response = client.get("/api/v1/organizations")

    assert response.json() == {"items": [organization], "total": 1, "limit": 20, "offset": 0}


def test_get_unknown_organization_returns_404(client):
    response = client.get(f"/api/v1/organizations/{uuid4()}")

    assert response.status_code == 404
    assert response.json()["detail"] == "Organization not found"

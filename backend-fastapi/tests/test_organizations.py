from uuid import uuid4


def test_get_own_organization_returns_it(client, organization):
    response = client.get(f"/api/v1/organizations/{organization['id']}")

    assert response.status_code == 200
    assert response.json() == organization


def test_list_organizations_returns_only_the_own_one(client, create_organization, organization):
    create_organization()

    response = client.get("/api/v1/organizations")

    assert response.json() == {"items": [organization], "total": 1, "limit": 20, "offset": 0}


def test_get_unknown_organization_returns_404(client):
    response = client.get(f"/api/v1/organizations/{uuid4()}")

    assert response.status_code == 404
    assert response.json()["detail"] == "Organization not found"

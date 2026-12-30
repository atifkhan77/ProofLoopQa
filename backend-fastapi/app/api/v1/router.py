from fastapi import APIRouter, Depends

from app.api.deps import error_docs, get_current_user
from app.api.v1 import auth, environments, executions, organizations, projects, webhooks

# On the group, not only on the routes: a new route that forgets to ask for the user is still protected.
protected = APIRouter(dependencies=[Depends(get_current_user)], responses=error_docs(401))
protected.include_router(organizations.router)
protected.include_router(projects.router)
protected.include_router(environments.router)
protected.include_router(executions.router)
protected.include_router(webhooks.router)

router = APIRouter(prefix="/api/v1", responses=error_docs(422, 500))
router.include_router(auth.router)
router.include_router(protected)

from fastapi import APIRouter

from app.api.deps import error_docs
from app.api.v1 import environments, executions, organizations, projects

router = APIRouter(prefix="/api/v1", responses=error_docs(422, 500))
router.include_router(organizations.router)
router.include_router(projects.router)
router.include_router(environments.router)
router.include_router(executions.router)

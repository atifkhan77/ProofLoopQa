from fastapi import APIRouter, status
from sqlalchemy import select

from app.api.deps import CurrentUser, DbSession, error_docs, unauthorized
from app.core.security import create_access_token, hash_password, verify_password
from app.db.models import Organization, User, UserRole
from app.schemas.auth import LoginRequest, RegisterRequest, RegisterResponse, TokenResponse, UserOut

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post(
    "/register", response_model=RegisterResponse, status_code=status.HTTP_201_CREATED, responses=error_docs(409)
)
def register(body: RegisterRequest, db: DbSession) -> dict[str, User | Organization]:
    """Creates an organization and its first user, an admin: both or neither."""
    hashed_password = hash_password(body.password.get_secret_value())
    organization = Organization(name=body.organization_name, slug=body.organization_slug)
    db.add(organization)
    db.flush()
    user = User(
        organization_id=organization.id,
        email=body.email,
        full_name=body.full_name or body.email.partition("@")[0],
        hashed_password=hashed_password,
        role=UserRole.ADMIN,
    )
    db.add(user)
    db.commit()
    return {"user": user, "organization": organization}


@router.post("/login", responses=error_docs(401))
def login(body: LoginRequest, db: DbSession) -> TokenResponse:
    """Unknown email, wrong password and deactivated user get the same response."""
    user = db.scalar(select(User).where(User.email == body.email))
    password_matches = verify_password(body.password.get_secret_value(), user.hashed_password if user else None)
    if user is None or not password_matches or not user.is_active:
        raise unauthorized("Invalid email or password")
    return TokenResponse(access_token=create_access_token(user))


@router.get("/me", response_model=UserOut, responses=error_docs(401))
def get_me(user: CurrentUser) -> User:
    return user

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select

from app.api.deps import DB, CurrentUser
from app.core.security import create_token, decode_token, hash_password, verify_password
from app.models import User
from app.services.bootstrap import bootstrap_user

router = APIRouter(prefix="/auth", tags=["auth"])


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    display_name: str = Field(default="", max_length=120)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class RefreshIn(BaseModel):
    refresh_token: str


def _tokens(user: User) -> dict:
    return {"access_token": create_token(user.id, "access"), "refresh_token": create_token(user.id, "refresh"),
            "token_type": "bearer", "user": {"id": user.id, "email": user.email}}


@router.post("/register", status_code=201)
def register(body: RegisterIn, db: DB):
    email = body.email.lower()
    if db.scalar(select(User.id).where(func.lower(User.email) == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists")
    user = User(email=email, password_hash=hash_password(body.password))
    db.add(user)
    db.flush()
    bootstrap_user(db, user.id, body.display_name.strip())
    db.commit()
    return _tokens(user)


@router.post("/login")
def login(body: LoginIn, db: DB):
    user = db.scalar(select(User).where(func.lower(User.email) == body.email.lower()))
    if not user or not verify_password(body.password, user.password_hash) or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Incorrect email or password")
    return _tokens(user)


@router.post("/refresh")
def refresh(body: RefreshIn, db: DB):
    user = db.get(User, decode_token(body.refresh_token, "refresh"))
    if not user or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User not found")
    return _tokens(user)


@router.get("/me")
def me(user: CurrentUser):
    return {"id": user.id, "email": user.email}

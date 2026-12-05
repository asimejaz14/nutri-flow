from fastapi import APIRouter, Response
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select

from app.config import get_settings
from app.deps import DB, CurrentUser
from app.errors import BadRequest, Conflict, Forbidden
from app.models import AppUser, UserProfile
from app.security import create_token, verify_password
from app.services.account import create_user

router = APIRouter(prefix="/auth", tags=["auth"])


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=200)
    name: str = Field(default="", max_length=120)
    timezone: str | None = Field(default=None, max_length=64)


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=200)


def _set_cookie(response: Response, user_id: int) -> None:
    s = get_settings()
    response.set_cookie(
        s.cookie_name,
        create_token(user_id),
        max_age=s.jwt_expire_days * 86400,
        httponly=True,
        secure=s.cookie_secure,
        samesite="lax",
        path="/",
    )


def me_payload(db, user: AppUser) -> dict:
    profile = db.scalar(select(UserProfile).where(UserProfile.owner_id == user.id))
    return {
        "id": user.id,
        "email": user.email,
        "name": profile.name if profile else "",
        "onboarded": bool(profile and profile.onboarded),
        "preferences": user.preferences,
    }


@router.post("/register")
def register(data: RegisterIn, response: Response, db: DB):
    if not get_settings().allow_registration:
        raise Forbidden("Registration is turned off on this server.")
    exists = db.scalar(select(AppUser.id).where(func.lower(AppUser.email) == data.email.lower()))
    if exists:
        raise Conflict("An account with this email already exists. Sign in instead.")
    if data.password.lower() == data.password or data.password.upper() == data.password or data.password.isalpha():
        if len(data.password) < 12:
            raise BadRequest("Use at least 12 characters, or mix letters with numbers and capitals.")
    user = create_user(db, data.email, data.password, data.name, data.timezone)
    db.commit()
    _set_cookie(response, user.id)
    return me_payload(db, user)


@router.post("/login")
def login(data: LoginIn, response: Response, db: DB):
    user = db.scalar(select(AppUser).where(func.lower(AppUser.email) == data.email.lower()))
    if user is None or not verify_password(data.password, user.password_hash):
        raise BadRequest("That email and password don't match.")
    _set_cookie(response, user.id)
    return me_payload(db, user)


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(get_settings().cookie_name, path="/")
    return {"ok": True}


@router.get("/me")
def me(user: CurrentUser, db: DB):
    return me_payload(db, user)

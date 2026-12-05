from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.models import AppUser
from app.security import decode_token

DB = Annotated[Session, Depends(get_db)]


def get_current_user(request: Request, db: DB) -> AppUser:
    token = request.cookies.get(get_settings().cookie_name)
    if not token:
        auth = request.headers.get("authorization", "")
        if auth.lower().startswith("bearer "):
            token = auth[7:]
    user_id = decode_token(token) if token else None
    user = db.get(AppUser, user_id) if user_id else None
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in to continue.")
    return user


CurrentUser = Annotated[AppUser, Depends(get_current_user)]

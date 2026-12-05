"""Account bootstrap: profile, default meal categories, weekly schedule."""

from __future__ import annotations

import datetime as dt

from sqlalchemy.orm import Session

from app.models import ActivitySchedule, AppUser, MealCategory, UserProfile
from app.security import hash_password

DEFAULT_MEAL_CATEGORIES = [
    ("Breakfast", dt.time(8, 0)),
    ("Lunch", dt.time(13, 30)),
    ("Snack", dt.time(17, 0)),
    ("Dinner", dt.time(20, 30)),
]
DEFAULT_PREFERENCES = {
    "theme": "system",
    "accent": "#1F7A55",
    "font": "manrope",
    "density": "comfortable",
    "units": "metric",
    "timezone": "UTC",
}
DEFAULT_GYM_DAYS = {0, 2, 4}  # Mon, Wed, Fri


def bootstrap_user(db: Session, user: AppUser, name: str = "") -> None:
    db.add(UserProfile(owner_id=user.id, name=name))
    for pos, (label, t) in enumerate(DEFAULT_MEAL_CATEGORIES):
        db.add(MealCategory(owner_id=user.id, name=label, position=pos, default_time=t))
    for wd in range(7):
        db.add(
            ActivitySchedule(
                owner_id=user.id,
                weekday=wd,
                day_type="gym" if wd in DEFAULT_GYM_DAYS else "rest",
                workout_label="Workout" if wd in DEFAULT_GYM_DAYS else None,
                workout_time=dt.time(18, 0) if wd in DEFAULT_GYM_DAYS else None,
            )
        )
    db.flush()


def create_user(db: Session, email: str, password: str, name: str = "", timezone: str | None = None) -> AppUser:
    prefs = dict(DEFAULT_PREFERENCES)
    if timezone:
        prefs["timezone"] = timezone
    user = AppUser(email=email.strip().lower(), password_hash=hash_password(password), preferences=prefs)
    db.add(user)
    db.flush()
    bootstrap_user(db, user, name)
    return user

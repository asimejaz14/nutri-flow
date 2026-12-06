"""Per-user defaults created at registration (and after a data reset)."""
from __future__ import annotations

from datetime import date, time

from sqlalchemy.orm import Session

from app.models import ActivitySchedule, MealCategory, UserProfile

DEFAULT_MEAL_CATEGORIES = [
    ("Breakfast", "breakfast", time(8, 0)), ("Lunch", "lunch", time(13, 30)),
    ("Snacks", "snacks", time(17, 0)), ("Dinner", "dinner", time(20, 30)),
]
DEFAULT_GYM_DAYS = {0, 2, 4}  # Mon / Wed / Fri


def bootstrap_user(db: Session, user_id: int, display_name: str = "", with_profile: bool = True) -> None:
    if with_profile:
        db.add(UserProfile(user_id=user_id, display_name=display_name))
    for pos, (name, slug, t) in enumerate(DEFAULT_MEAL_CATEGORIES):
        db.add(MealCategory(user_id=user_id, name=name, slug=slug, position=pos, default_time=t))
    for wd in range(7):
        db.add(ActivitySchedule(user_id=user_id, weekday=wd, day_type="gym" if wd in DEFAULT_GYM_DAYS else "rest",
                                workout_time=time(18, 0) if wd in DEFAULT_GYM_DAYS else None))
    db.flush()


def age_on(birth: date | None, on: date) -> int | None:
    if not birth:
        return None
    return on.year - birth.year - ((on.month, on.day) < (birth.month, birth.day))

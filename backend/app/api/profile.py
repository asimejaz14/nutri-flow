from datetime import date, time
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import delete, select

from app.api.deps import DB, CurrentUser
from app.api.serializers import target_out
from app.core.errors import DomainError
from app.models import ActivitySchedule, DayTypeOverride, NutritionTargetSet, ProfileHistory, UserProfile
from app.services.bootstrap import age_on
from app.services.daily import day_type_for, recompute_snapshot, target_set_for, today_for
from app.services.nutrition import suggested_targets

router = APIRouter(tags=["profile"])

Goal = Literal["muscle_gain", "fat_loss", "maintenance"]
Activity = Literal["sedentary", "light", "moderate", "active", "very_active"]


class ProfileIn(BaseModel):
    display_name: str | None = Field(default=None, max_length=120)
    birth_date: date | None = None
    sex: Literal["male", "female"] | None = None
    height_cm: float | None = Field(default=None, gt=50, lt=272)
    current_weight_kg: float | None = Field(default=None, gt=20, lt=400)
    target_weight_kg: float | None = Field(default=None, gt=20, lt=400)
    goal: Goal | None = None
    activity_level: Activity | None = None
    unit_system: Literal["metric", "imperial"] | None = None
    energy_unit: Literal["kcal", "kj"] | None = None
    timezone: str | None = Field(default=None, max_length=64)
    theme_prefs: dict | None = None
    onboarding_complete: bool | None = None


def profile_out(db, p: UserProfile, user_id: int) -> dict:
    today = today_for(db, user_id)
    age = age_on(p.birth_date, today)
    est = None
    if p.current_weight_kg and p.height_cm and age and p.sex:
        s = suggested_targets(weight_kg=float(p.current_weight_kg), height_cm=float(p.height_cm), age=age, sex=p.sex,
                              activity=p.activity_level, goal=p.goal)
        est = {"bmr": s["bmr"], "tdee": s["tdee"]}
    return {
        "display_name": p.display_name, "birth_date": p.birth_date.isoformat() if p.birth_date else None, "age": age,
        "sex": p.sex, "height_cm": p.height_cm, "current_weight_kg": p.current_weight_kg, "target_weight_kg": p.target_weight_kg,
        "goal": p.goal, "activity_level": p.activity_level, "unit_system": p.unit_system, "energy_unit": p.energy_unit,
        "timezone": p.timezone, "theme_prefs": p.theme_prefs or {}, "onboarding_complete": p.onboarding_complete,
        "estimates": est, "today": today.isoformat(),
    }


@router.get("/profile")
def get_profile(user: CurrentUser, db: DB):
    return profile_out(db, db.get(UserProfile, user.id), user.id)


@router.put("/profile")
def update_profile(body: ProfileIn, user: CurrentUser, db: DB):
    p = db.get(UserProfile, user.id)
    data = body.model_dump(exclude_unset=True)
    if "timezone" in data and data["timezone"]:
        from zoneinfo import ZoneInfo
        try:
            ZoneInfo(data["timezone"])
        except Exception:
            raise DomainError("Unknown timezone")
    for k, v in data.items():
        setattr(p, k, v)
    db.flush()
    snap = {k: (v.isoformat() if isinstance(v, date) else v) for k, v in profile_out(db, p, user.id).items() if k not in ("today",)}
    if set(data) - {"theme_prefs"}:
        db.add(ProfileHistory(user_id=user.id, snapshot=snap))
    db.commit()
    return profile_out(db, p, user.id)


@router.get("/profile/history")
def profile_history(user: CurrentUser, db: DB):
    rows = db.scalars(select(ProfileHistory).where(ProfileHistory.user_id == user.id).order_by(ProfileHistory.changed_at.desc()).limit(50))
    return [{"changed_at": r.changed_at.isoformat(), "snapshot": r.snapshot} for r in rows]


# ------------------------------------------------------------------ targets
class TargetIn(BaseModel):
    day_type: Literal["default", "gym", "rest"] = "default"
    kcal: float = Field(ge=800, le=8000)
    protein_g: float = Field(ge=0, le=500)
    carbs_g: float = Field(ge=0, le=1200)
    fat_g: float = Field(ge=0, le=400)
    fiber_g: float = Field(ge=0, le=150)
    effective_from: date | None = None
    source: Literal["calculated", "manual"] = "manual"


@router.get("/targets")
def get_targets(user: CurrentUser, db: DB, on: date | None = None):
    d = on or today_for(db, user.id)
    current = {}
    for dt in ("default", "gym", "rest"):
        specific = _exact(db, user.id, d, dt)
        current[dt] = target_out(specific) if specific is not None and specific.is_active else None
    history = db.scalars(select(NutritionTargetSet).where(NutritionTargetSet.user_id == user.id, NutritionTargetSet.is_active.is_(True))
                         .order_by(NutritionTargetSet.effective_from.desc(), NutritionTargetSet.id.desc()).limit(60))
    dt_today = day_type_for(db, user.id, d)
    return {"date": d.isoformat(), "day_type": dt_today, "effective": target_out(target_set_for(db, user.id, d, dt_today)),
            "current": current, "history": [target_out(t) for t in history]}


def _exact(db, user_id, d, dt):
    return db.scalar(select(NutritionTargetSet).where(NutritionTargetSet.user_id == user_id, NutritionTargetSet.day_type == dt,
                                                      NutritionTargetSet.effective_from <= d)
                     .order_by(NutritionTargetSet.effective_from.desc(), NutritionTargetSet.id.desc()).limit(1))


@router.post("/targets", status_code=201)
def set_targets(body: list[TargetIn], user: CurrentUser, db: DB):
    """Inserts new immutable versions. Past days keep the targets that were in force for them."""
    today = today_for(db, user.id)
    created = []
    for t in body:
        eff = t.effective_from or today
        if eff < today:
            raise DomainError("Targets can only take effect from today onward, so history is never rewritten.")
        # Replacing a version that starts on the same day is an edit of a not-yet-lived version -> delete it
        db.execute(delete(NutritionTargetSet).where(NutritionTargetSet.user_id == user.id, NutritionTargetSet.day_type == t.day_type,
                                                    NutritionTargetSet.effective_from == eff))
        row = NutritionTargetSet(user_id=user.id, day_type=t.day_type, effective_from=eff, kcal=t.kcal, protein_g=t.protein_g,
                                 carbs_g=t.carbs_g, fat_g=t.fat_g, fiber_g=t.fiber_g, source=t.source)
        db.add(row)
        created.append(row)
    db.flush()
    recompute_snapshot(db, user.id, today)
    db.commit()
    return [target_out(r) for r in created]


@router.delete("/targets/day-type/{day_type}")
def clear_day_type_targets(day_type: Literal["gym", "rest"], user: CurrentUser, db: DB):
    """Stop using a gym/rest-specific target from today (falls back to default). Past versions remain untouched."""
    today = today_for(db, user.id)
    db.execute(delete(NutritionTargetSet).where(NutritionTargetSet.user_id == user.id, NutritionTargetSet.day_type == day_type,
                                                NutritionTargetSet.effective_from >= today))
    db.add(NutritionTargetSet(user_id=user.id, day_type=day_type, effective_from=today, kcal=0, protein_g=0, carbs_g=0,
                              fat_g=0, fiber_g=0, source="manual", is_active=False))
    db.flush()
    recompute_snapshot(db, user.id, today)
    db.commit()
    return {"ok": True}


@router.get("/targets/suggest")
def suggest(user: CurrentUser, db: DB):
    p = db.get(UserProfile, user.id)
    age = age_on(p.birth_date, today_for(db, user.id))
    if not (p.current_weight_kg and p.height_cm and age and p.sex):
        raise DomainError("Add sex, birth date, height and weight to your profile to calculate targets.", "profile_incomplete")
    args = dict(weight_kg=float(p.current_weight_kg), height_cm=float(p.height_cm), age=age, sex=p.sex,
                activity=p.activity_level, goal=p.goal)
    return {"default": suggested_targets(**args), "gym": suggested_targets(**args, gym_day=True),
            "rest": suggested_targets(**args, gym_day=False),
            "method": "Mifflin–St Jeor BMR × activity factor, adjusted for goal; protein 1.6–2.0 g/kg, fat 25% of energy, fibre 14 g/1000 kcal."}


# ------------------------------------------------------------------ schedule
class ScheduleDay(BaseModel):
    weekday: int = Field(ge=0, le=6)
    day_type: Literal["gym", "rest"]
    workout_time: time | None = None
    workout_label: str | None = Field(default=None, max_length=80)


@router.get("/schedule")
def get_schedule(user: CurrentUser, db: DB):
    rows = db.scalars(select(ActivitySchedule).where(ActivitySchedule.user_id == user.id).order_by(ActivitySchedule.weekday))
    return [{"weekday": r.weekday, "day_type": r.day_type, "workout_time": r.workout_time.strftime("%H:%M") if r.workout_time else None,
             "workout_label": r.workout_label} for r in rows]


@router.put("/schedule")
def put_schedule(body: list[ScheduleDay], user: CurrentUser, db: DB):
    existing = {r.weekday: r for r in db.scalars(select(ActivitySchedule).where(ActivitySchedule.user_id == user.id))}
    for d in body:
        r = existing.get(d.weekday) or ActivitySchedule(user_id=user.id, weekday=d.weekday)
        r.day_type, r.workout_time, r.workout_label = d.day_type, d.workout_time, d.workout_label
        db.add(r)
    db.flush()
    recompute_snapshot(db, user.id, today_for(db, user.id))
    db.commit()
    return get_schedule(user, db)


class OverrideIn(BaseModel):
    day_type: Literal["gym", "rest"] | None


@router.put("/schedule/override/{d}")
def set_override(d: date, body: OverrideIn, user: CurrentUser, db: DB):
    db.execute(delete(DayTypeOverride).where(DayTypeOverride.user_id == user.id, DayTypeOverride.date == d))
    if body.day_type:
        db.add(DayTypeOverride(user_id=user.id, date=d, day_type=body.day_type))
    db.flush()
    recompute_snapshot(db, user.id, d)
    db.commit()
    return {"date": d.isoformat(), "day_type": day_type_for(db, user.id, d)}

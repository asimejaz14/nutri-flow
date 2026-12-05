import datetime as dt
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from app.deps import DB, CurrentUser
from app.errors import BadRequest, Conflict, NotFound
from app.models import (
    ActivitySchedule,
    DailyNutritionSnapshot,
    FoodCategory,
    FoodLog,
    MealCategory,
    NutritionTarget,
    ProfileHistory,
    UserProfile,
)
from app.services import targets as target_svc
from app.services.nutrition import D
from app.services.snapshots import refresh_snapshot

router = APIRouter(tags=["profile"])


class ProfileIn(BaseModel):
    name: str = Field(default="", max_length=120)
    birth_date: dt.date | None = None
    sex: Literal["male", "female", "other"] | None = None
    height_cm: Decimal | None = Field(default=None, gt=50, lt=280)
    current_weight_kg: Decimal | None = Field(default=None, gt=20, lt=400)
    target_weight_kg: Decimal | None = Field(default=None, gt=20, lt=400)
    goal: Literal["fat_loss", "maintenance", "muscle_gain"] = "maintenance"
    activity_level: Literal["sedentary", "light", "moderate", "active", "very_active"] = "moderate"
    unit_system: Literal["metric", "imperial"] = "metric"
    onboarded: bool | None = None


def _profile(db, user) -> UserProfile:
    p = db.scalar(select(UserProfile).where(UserProfile.owner_id == user.id))
    if p is None:
        p = UserProfile(owner_id=user.id)
        db.add(p)
        db.flush()
    return p


def _serialize_profile(db, user, p: UserProfile) -> dict:
    today = target_svc.today_for(user)
    weight = target_svc.latest_weight(db, user.id, p)
    return {
        "name": p.name,
        "birth_date": p.birth_date,
        "age": target_svc.age_on(p.birth_date, today),
        "sex": p.sex,
        "height_cm": D(p.height_cm) if p.height_cm is not None else None,
        "current_weight_kg": D(p.current_weight_kg) if p.current_weight_kg is not None else None,
        "target_weight_kg": D(p.target_weight_kg) if p.target_weight_kg is not None else None,
        "goal": p.goal,
        "activity_level": p.activity_level,
        "unit_system": p.unit_system,
        "onboarded": p.onboarded,
        "estimates": target_svc.estimates(p, weight, today),
    }


@router.get("/profile")
def get_profile(user: CurrentUser, db: DB):
    return _serialize_profile(db, user, _profile(db, user))


@router.put("/profile")
def put_profile(data: ProfileIn, user: CurrentUser, db: DB):
    if data.birth_date and not (dt.date(1900, 1, 1) < data.birth_date < target_svc.today_for(user)):
        raise BadRequest("Enter a valid birth date.")
    p = _profile(db, user)
    fields = data.model_dump(exclude_unset=True)
    for k, v in fields.items():
        if k == "onboarded" and v is None:
            continue
        setattr(p, k, v)
    db.flush()
    db.add(ProfileHistory(owner_id=user.id, snapshot={k: (str(v) if v is not None else None) for k, v in data.model_dump().items()}))
    user.preferences = {**(user.preferences or {}), "units": data.unit_system}
    db.commit()
    return _serialize_profile(db, user, p)


@router.get("/profile/history")
def profile_history(user: CurrentUser, db: DB):
    rows = db.scalars(select(ProfileHistory).where(ProfileHistory.owner_id == user.id).order_by(ProfileHistory.recorded_at.desc()).limit(100))
    return [{"recorded_at": r.recorded_at, "snapshot": r.snapshot} for r in rows]


class PreferencesIn(BaseModel):
    theme: Literal["light", "dark", "system"] | None = None
    accent: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    font: Literal["manrope", "inter", "geist", "plex"] | None = None
    density: Literal["comfortable", "compact"] | None = None
    units: Literal["metric", "imperial"] | None = None
    timezone: str | None = Field(default=None, max_length=64)
    week_start: Literal["monday", "sunday"] | None = None


@router.patch("/preferences")
def patch_preferences(data: PreferencesIn, user: CurrentUser, db: DB):
    updates = data.model_dump(exclude_none=True)
    if "timezone" in updates:
        from zoneinfo import ZoneInfo

        try:
            ZoneInfo(updates["timezone"])
        except Exception:
            raise BadRequest("Unknown time zone.") from None
    user.preferences = {**(user.preferences or {}), **updates}
    db.commit()
    return user.preferences


# ---------------- targets ----------------


class TargetValues(BaseModel):
    energy_kcal: Decimal = Field(gt=0, lt=10000)
    protein_g: Decimal = Field(ge=0, lt=1000)
    carbs_g: Decimal = Field(ge=0, lt=2000)
    fat_g: Decimal = Field(ge=0, lt=1000)
    fiber_g: Decimal = Field(ge=0, lt=300)


class TargetsIn(BaseModel):
    default: TargetValues
    gym: TargetValues | None = None
    rest: TargetValues | None = None
    use_day_types: bool = False
    effective_from: dt.date | None = None


@router.get("/targets")
def get_targets(user: CurrentUser, db: DB):
    today = target_svc.today_for(user)
    current = target_svc.current_targets(db, user.id, today)
    history = db.scalars(
        select(NutritionTarget).where(NutritionTarget.owner_id == user.id).order_by(NutritionTarget.effective_from.desc(), NutritionTarget.day_type)
    )
    return {
        "today": today,
        "current": current,
        "use_day_types": bool(current["gym"] or current["rest"]),
        "history": [
            {"day_type": t.day_type, "effective_from": t.effective_from, "enabled": t.enabled, **{k: D(getattr(t, k)) for k in ("energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g")}}
            for t in history
        ],
    }


@router.put("/targets")
def put_targets(data: TargetsIn, user: CurrentUser, db: DB):
    today = target_svc.today_for(user)
    eff = data.effective_from or today
    if eff < today:
        raise BadRequest("Targets can't start in the past. Past days keep the targets they had.")
    for tv in [data.default] + ([data.gym, data.rest] if data.use_day_types else []):
        if tv is None:
            continue
        macro_kcal = tv.protein_g * 4 + tv.carbs_g * 4 + tv.fat_g * 9
        if macro_kcal > tv.energy_kcal * Decimal("1.25") or macro_kcal < tv.energy_kcal * Decimal("0.6"):
            raise BadRequest(
                f"Macros add up to about {int(macro_kcal)} kcal, far from the {int(tv.energy_kcal)} kcal target. Adjust them so they roughly match."
            )
    target_svc.set_target(db, user.id, "default", data.default.model_dump(), eff)
    for dtype in ("gym", "rest"):
        values = getattr(data, dtype)
        if data.use_day_types and values is not None:
            target_svc.set_target(db, user.id, dtype, values.model_dump(), eff)
        elif target_svc.current_targets(db, user.id, eff)[dtype] is not None:
            target_svc.disable_target(db, user.id, dtype, eff)
    # today's snapshot reflects the new target immediately; past snapshots stay frozen
    if eff == today and db.scalar(select(DailyNutritionSnapshot.id).where(DailyNutritionSnapshot.owner_id == user.id, DailyNutritionSnapshot.snapshot_date == today)):
        refresh_snapshot(db, user, today)
    db.commit()
    return get_targets(user, db)


# ---------------- schedule ----------------


class ScheduleDay(BaseModel):
    weekday: int = Field(ge=0, le=6)
    day_type: Literal["gym", "rest"]
    workout_label: str | None = Field(default=None, max_length=80)
    workout_time: dt.time | None = None


@router.get("/schedule")
def get_schedule(user: CurrentUser, db: DB):
    rows = {r.weekday: r for r in db.scalars(select(ActivitySchedule).where(ActivitySchedule.owner_id == user.id))}
    return [
        {
            "weekday": wd,
            "day_type": rows[wd].day_type if wd in rows else "rest",
            "workout_label": rows[wd].workout_label if wd in rows else None,
            "workout_time": rows[wd].workout_time if wd in rows else None,
        }
        for wd in range(7)
    ]


@router.put("/schedule")
def put_schedule(days: list[ScheduleDay], user: CurrentUser, db: DB):
    rows = {r.weekday: r for r in db.scalars(select(ActivitySchedule).where(ActivitySchedule.owner_id == user.id))}
    for d in days:
        row = rows.get(d.weekday)
        if row is None:
            row = ActivitySchedule(owner_id=user.id, weekday=d.weekday)
            db.add(row)
        row.day_type, row.workout_label, row.workout_time = d.day_type, d.workout_label, d.workout_time
    db.flush()
    today = target_svc.today_for(user)
    if db.scalar(select(DailyNutritionSnapshot.id).where(DailyNutritionSnapshot.owner_id == user.id, DailyNutritionSnapshot.snapshot_date == today)):
        refresh_snapshot(db, user, today)
    db.commit()
    return get_schedule(user, db)


@router.put("/day-type/{date}")
def set_day_type(date: dt.date, user: CurrentUser, db: DB, day_type: Literal["gym", "rest", "schedule"] = "schedule"):
    snap = db.scalar(select(DailyNutritionSnapshot).where(DailyNutritionSnapshot.owner_id == user.id, DailyNutritionSnapshot.snapshot_date == date))
    if snap is None:
        snap = DailyNutritionSnapshot(owner_id=user.id, snapshot_date=date)
        db.add(snap)
    snap.day_type_override = None if day_type == "schedule" else day_type
    db.flush()
    refresh_snapshot(db, user, date)
    db.commit()
    dtype, source = target_svc.resolve_day_type(db, user.id, date)
    return {"date": date, "day_type": dtype, "source": source}


# ---------------- meal categories ----------------


class MealCategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    default_time: dt.time | None = None


def _serialize_cat(c: MealCategory) -> dict:
    return {"id": c.id, "name": c.name, "position": c.position, "default_time": c.default_time}


@router.get("/meal-categories")
def list_meal_categories(user: CurrentUser, db: DB):
    return [_serialize_cat(c) for c in db.scalars(select(MealCategory).where(MealCategory.owner_id == user.id).order_by(MealCategory.position, MealCategory.id))]


@router.post("/meal-categories")
def create_meal_category(data: MealCategoryIn, user: CurrentUser, db: DB):
    if db.scalar(select(MealCategory.id).where(MealCategory.owner_id == user.id, func.lower(MealCategory.name) == data.name.strip().lower())):
        raise Conflict("A meal category with this name already exists.")
    pos = (db.scalar(select(func.max(MealCategory.position)).where(MealCategory.owner_id == user.id)) or 0) + 1
    c = MealCategory(owner_id=user.id, name=data.name.strip(), default_time=data.default_time, position=pos)
    db.add(c)
    db.commit()
    return _serialize_cat(c)


@router.patch("/meal-categories/{cat_id}")
def update_meal_category(cat_id: int, data: MealCategoryIn, user: CurrentUser, db: DB):
    c = db.get(MealCategory, cat_id)
    if c is None or c.owner_id != user.id:
        raise NotFound("Meal category")
    c.name, c.default_time = data.name.strip(), data.default_time
    db.commit()
    return _serialize_cat(c)


@router.put("/meal-categories/order")
def reorder_meal_categories(ids: list[int], user: CurrentUser, db: DB):
    cats = {c.id: c for c in db.scalars(select(MealCategory).where(MealCategory.owner_id == user.id))}
    if set(ids) != set(cats):
        raise BadRequest("Include every meal category exactly once.")
    for i, cid in enumerate(ids):
        cats[cid].position = i
    db.commit()
    return list_meal_categories(user, db)


@router.delete("/meal-categories/{cat_id}")
def delete_meal_category(cat_id: int, user: CurrentUser, db: DB):
    c = db.get(MealCategory, cat_id)
    if c is None or c.owner_id != user.id:
        raise NotFound("Meal category")
    count = db.scalar(select(func.count()).select_from(MealCategory).where(MealCategory.owner_id == user.id)) or 0
    if count <= 1:
        raise BadRequest("Keep at least one meal category.")
    used = db.scalar(select(func.count()).select_from(FoodLog).where(FoodLog.meal_category_id == cat_id)) or 0
    db.delete(c)  # journal entries keep their meal label; FK is SET NULL
    db.commit()
    return {"ok": True, "journal_entries_affected": used}


# ---------------- food categories ----------------


class FoodCategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)


@router.get("/food-categories")
def list_food_categories(user: CurrentUser, db: DB):
    rows = db.scalars(
        select(FoodCategory)
        .where((FoodCategory.owner_id.is_(None)) | (FoodCategory.owner_id == user.id))
        .order_by(FoodCategory.owner_id.is_not(None), FoodCategory.position, FoodCategory.name)
    )
    return [{"id": c.id, "name": c.name, "slug": c.slug, "is_system": c.owner_id is None} for c in rows]


@router.post("/food-categories")
def create_food_category(data: FoodCategoryIn, user: CurrentUser, db: DB):
    import re

    slug = re.sub(r"[^a-z0-9]+", "-", data.name.lower()).strip("-") or "category"
    if db.scalar(select(FoodCategory.id).where(FoodCategory.owner_id == user.id, FoodCategory.slug == slug)):
        raise Conflict("You already have a category with this name.")
    c = FoodCategory(owner_id=user.id, name=data.name.strip(), slug=slug, position=1000)
    db.add(c)
    db.commit()
    return {"id": c.id, "name": c.name, "slug": c.slug, "is_system": False}


@router.patch("/food-categories/{cat_id}")
def rename_food_category(cat_id: int, data: FoodCategoryIn, user: CurrentUser, db: DB):
    c = db.get(FoodCategory, cat_id)
    if c is None or c.owner_id != user.id:
        raise NotFound("Food category")
    c.name = data.name.strip()
    db.commit()
    return {"id": c.id, "name": c.name, "slug": c.slug, "is_system": False}


@router.delete("/food-categories/{cat_id}")
def delete_food_category(cat_id: int, user: CurrentUser, db: DB):
    c = db.get(FoodCategory, cat_id)
    if c is None or c.owner_id != user.id:
        raise NotFound("Food category")
    db.delete(c)  # foods keep existing; their category becomes empty
    db.commit()
    return {"ok": True}

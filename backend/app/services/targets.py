"""Profile maths (BMR/TDEE), versioned targets, day-type resolution."""

from __future__ import annotations

import datetime as dt
from decimal import ROUND_HALF_UP, Decimal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import TARGET_FIELDS, ActivitySchedule, AppUser, DailyNutritionSnapshot, NutritionTarget, UserProfile, WeightEntry
from app.services.nutrition import D

ACTIVITY_FACTORS = {
    "sedentary": Decimal("1.2"),
    "light": Decimal("1.375"),
    "moderate": Decimal("1.55"),
    "active": Decimal("1.725"),
    "very_active": Decimal("1.9"),
}
GOAL_ENERGY_FACTOR = {"fat_loss": Decimal("0.80"), "maintenance": Decimal("1.00"), "muscle_gain": Decimal("1.10")}
GOAL_PROTEIN_PER_KG = {"fat_loss": Decimal("2.0"), "maintenance": Decimal("1.6"), "muscle_gain": Decimal("1.8")}


def user_tz(user: AppUser) -> ZoneInfo:
    try:
        return ZoneInfo((user.preferences or {}).get("timezone") or "UTC")
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("UTC")


def today_for(user: AppUser) -> dt.date:
    return dt.datetime.now(user_tz(user)).date()


def age_on(birth_date: dt.date | None, on: dt.date) -> int | None:
    if birth_date is None:
        return None
    return on.year - birth_date.year - ((on.month, on.day) < (birth_date.month, birth_date.day))


def latest_weight(db: Session, owner_id: int, profile: UserProfile | None) -> Decimal | None:
    w = db.scalar(select(WeightEntry.weight_kg).where(WeightEntry.owner_id == owner_id).order_by(WeightEntry.entry_date.desc()).limit(1))
    if w is not None:
        return D(w)
    return D(profile.current_weight_kg) if profile and profile.current_weight_kg is not None else None


def estimates(profile: UserProfile, weight_kg: Decimal | None, on: dt.date) -> dict | None:
    """Mifflin–St Jeor BMR, activity-based TDEE, and a goal-adjusted suggestion."""
    age = age_on(profile.birth_date, on)
    if weight_kg is None or profile.height_cm is None or age is None:
        return None
    w, h = D(weight_kg), D(profile.height_cm)
    base = Decimal(10) * w + Decimal("6.25") * h - Decimal(5) * age
    if profile.sex == "male":
        bmr = base + 5
    elif profile.sex == "female":
        bmr = base - 161
    else:
        bmr = base - 78  # midpoint when sex is unspecified
    factor = ACTIVITY_FACTORS.get(profile.activity_level, ACTIVITY_FACTORS["moderate"])
    tdee = bmr * factor
    goal_kcal = tdee * GOAL_ENERGY_FACTOR.get(profile.goal, Decimal(1))
    protein = w * GOAL_PROTEIN_PER_KG.get(profile.goal, Decimal("1.6"))
    fat = goal_kcal * Decimal("0.27") / 9
    carbs = max(Decimal(0), (goal_kcal - protein * 4 - fat * 9) / 4)
    fiber = max(Decimal(25), goal_kcal / 1000 * 14)

    def r(x: Decimal, q: str = "1") -> Decimal:
        return x.quantize(Decimal(q), rounding=ROUND_HALF_UP)

    suggestion = {"energy_kcal": r(goal_kcal, "10"), "protein_g": r(protein), "carbs_g": r(carbs), "fat_g": r(fat), "fiber_g": r(fiber)}
    gym = dict(suggestion)
    rest = dict(suggestion)
    gym["energy_kcal"] = r(goal_kcal * Decimal("1.05"), "10")
    gym["carbs_g"] = r(carbs + goal_kcal * Decimal("0.05") / 4)
    rest["energy_kcal"] = r(goal_kcal * Decimal("0.95"), "10")
    rest["carbs_g"] = r(max(Decimal(0), carbs - goal_kcal * Decimal("0.05") / 4))
    return {
        "age": age,
        "weight_kg": w,
        "bmr": bmr,
        "tdee": tdee,
        "activity_factor": factor,
        "suggested": {"default": suggestion, "gym": gym, "rest": rest},
        "method": "Mifflin–St Jeor BMR × activity factor; goal adjustment fat loss −20 %, muscle gain +10 %.",
    }


def scheduled_day_type(db: Session, owner_id: int, date: dt.date) -> str:
    row = db.scalar(select(ActivitySchedule.day_type).where(ActivitySchedule.owner_id == owner_id, ActivitySchedule.weekday == date.weekday()))
    return row or "rest"


def resolve_day_type(db: Session, owner_id: int, date: dt.date) -> tuple[str, str]:
    """Returns (day_type, source) where source is 'override' or 'schedule'."""
    override = db.scalar(
        select(DailyNutritionSnapshot.day_type_override).where(
            DailyNutritionSnapshot.owner_id == owner_id, DailyNutritionSnapshot.snapshot_date == date
        )
    )
    if override:
        return override, "override"
    return scheduled_day_type(db, owner_id, date), "schedule"


def target_for(db: Session, owner_id: int, date: dt.date, day_type: str) -> dict[str, Decimal] | None:
    """The target in effect on `date`: a day-type-specific version if one exists, else the default."""
    for dtype in (day_type, "default"):
        row = db.scalar(
            select(NutritionTarget)
            .where(NutritionTarget.owner_id == owner_id, NutritionTarget.day_type == dtype, NutritionTarget.effective_from <= date)
            .order_by(NutritionTarget.effective_from.desc())
            .limit(1)
        )
        if row is not None and row.enabled:
            return {k: D(getattr(row, k)) for k in TARGET_FIELDS}
    return None


def current_targets(db: Session, owner_id: int, on: dt.date) -> dict[str, dict | None]:
    out: dict[str, dict | None] = {}
    for dtype in ("default", "gym", "rest"):
        row = db.scalar(
            select(NutritionTarget)
            .where(NutritionTarget.owner_id == owner_id, NutritionTarget.day_type == dtype, NutritionTarget.effective_from <= on)
            .order_by(NutritionTarget.effective_from.desc())
            .limit(1)
        )
        out[dtype] = (
            {"id": row.id, "effective_from": row.effective_from, **{k: D(getattr(row, k)) for k in TARGET_FIELDS}}
            if row and row.enabled
            else None
        )
    return out


def set_target(
    db: Session, owner_id: int, day_type: str, values: dict, effective_from: dt.date, enabled: bool = True
) -> NutritionTarget:
    """Create a new target version (or update the version that starts on the same date)."""
    row = db.scalar(
        select(NutritionTarget).where(
            NutritionTarget.owner_id == owner_id,
            NutritionTarget.day_type == day_type,
            NutritionTarget.effective_from == effective_from,
        )
    )
    if row is None:
        row = NutritionTarget(owner_id=owner_id, day_type=day_type, effective_from=effective_from)
        db.add(row)
    for k in TARGET_FIELDS:
        setattr(row, k, D(values[k]))
    row.enabled = enabled
    db.flush()
    return row


def disable_target(db: Session, owner_id: int, day_type: str, effective_from: dt.date) -> None:
    """Gym/rest days fall back to the default target from `effective_from` on. History is kept."""
    if day_type == "default":
        return
    current = target_for(db, owner_id, effective_from, day_type)
    values = current or {k: Decimal(1) for k in TARGET_FIELDS}
    set_target(db, owner_id, day_type, values, effective_from, enabled=False)

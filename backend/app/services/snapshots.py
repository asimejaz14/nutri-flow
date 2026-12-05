"""Daily nutrition snapshot maintenance.

The snapshot row is recomputed (not incremented) after every journal or day-plan
mutation — the sums are tiny, and recomputing avoids drift. Targets are frozen:
for days before the user's "today", an existing snapshot keeps the target it was
created with, so later profile/target edits never rewrite history.
"""

from __future__ import annotations

import datetime as dt
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import NUTRIENT_FIELDS, TARGET_FIELDS, AppUser, DailyNutritionSnapshot, FoodLog, FoodLogItem
from app.services.nutrition import D, Nutrients
from app.services.targets import resolve_day_type, target_for, today_for


def consumed_totals(db: Session, owner_id: int, date: dt.date) -> tuple[Nutrients, int, int]:
    cols = [func.coalesce(func.sum(getattr(FoodLogItem, k)), 0) for k in NUTRIENT_FIELDS]
    row = db.execute(
        select(*cols).join(FoodLog, FoodLog.id == FoodLogItem.log_id).where(FoodLog.owner_id == owner_id, FoodLog.log_date == date)
    ).one()
    entries = db.scalar(select(func.count()).select_from(FoodLog).where(FoodLog.owner_id == owner_id, FoodLog.log_date == date)) or 0
    unplanned = (
        db.scalar(
            select(func.count())
            .select_from(FoodLog)
            .where(FoodLog.owner_id == owner_id, FoodLog.log_date == date, FoodLog.day_meal_id.is_(None))
        )
        or 0
    )
    return Nutrients({k: D(v) for k, v in zip(NUTRIENT_FIELDS, row, strict=True)}), entries, unplanned


def get_snapshot(db: Session, owner_id: int, date: dt.date) -> DailyNutritionSnapshot | None:
    return db.scalar(
        select(DailyNutritionSnapshot).where(DailyNutritionSnapshot.owner_id == owner_id, DailyNutritionSnapshot.snapshot_date == date)
    )


def effective_target(db: Session, user: AppUser, date: dt.date, day_type: str) -> dict[str, Decimal] | None:
    snap = get_snapshot(db, user.id, date)
    if snap is not None and snap.target_energy_kcal is not None and date < today_for(user):
        return {k: D(getattr(snap, f"target_{k}")) for k in TARGET_FIELDS}
    return target_for(db, user.id, date, day_type)


def refresh_snapshot(
    db: Session,
    user: AppUser,
    date: dt.date,
    planned_total: Nutrients | None = None,
    planned_count: int | None = None,
    completed_count: int | None = None,
) -> DailyNutritionSnapshot:
    snap = get_snapshot(db, user.id, date)
    if snap is None:
        snap = DailyNutritionSnapshot(owner_id=user.id, snapshot_date=date)
        db.add(snap)
    day_type, _ = resolve_day_type(db, user.id, date)
    snap.day_type = day_type

    freeze = snap.target_energy_kcal is not None and date < today_for(user)
    if not freeze:
        target = target_for(db, user.id, date, day_type)
        for k in TARGET_FIELDS:
            setattr(snap, f"target_{k}", target[k] if target else None)

    consumed, entries, unplanned = consumed_totals(db, user.id, date)
    for k in NUTRIENT_FIELDS:
        setattr(snap, k, consumed[k])
    snap.entry_count = entries
    snap.unplanned_entry_count = unplanned
    if planned_total is not None:
        for k in TARGET_FIELDS:
            setattr(snap, f"planned_{k}", planned_total[k])
    if planned_count is not None:
        snap.planned_meal_count = planned_count
    if completed_count is not None:
        snap.completed_meal_count = completed_count
    db.flush()
    return snap

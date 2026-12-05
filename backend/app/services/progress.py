"""Weight tracking, history and analytics (read from daily snapshots — single index scans)."""

from __future__ import annotations

import datetime as dt
from decimal import Decimal
from statistics import mean

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import DailyNutritionSnapshot, UserProfile, WeightEntry
from app.services.nutrition import D

ADHERENCE_BAND = Decimal("0.10")


def list_weights(db: Session, owner_id: int, start: dt.date | None = None, end: dt.date | None = None) -> list[WeightEntry]:
    stmt = select(WeightEntry).where(WeightEntry.owner_id == owner_id)
    if start:
        stmt = stmt.where(WeightEntry.entry_date >= start)
    if end:
        stmt = stmt.where(WeightEntry.entry_date <= end)
    return list(db.scalars(stmt.order_by(WeightEntry.entry_date)))


def upsert_weight(db: Session, owner_id: int, data) -> WeightEntry:
    row = db.scalar(select(WeightEntry).where(WeightEntry.owner_id == owner_id, WeightEntry.entry_date == data.entry_date))
    if row is None:
        row = WeightEntry(owner_id=owner_id, entry_date=data.entry_date)
        db.add(row)
    row.weight_kg = D(data.weight_kg)
    row.body_fat_pct = D(data.body_fat_pct) if data.body_fat_pct is not None else None
    row.measurements = {k: float(v) for k, v in (data.measurements or {}).items() if v is not None}
    row.note = data.note
    db.flush()
    # keep profile's current weight in sync with the latest entry (profile history unaffected)
    latest = db.scalar(select(WeightEntry).where(WeightEntry.owner_id == owner_id).order_by(WeightEntry.entry_date.desc()).limit(1))
    profile = db.scalar(select(UserProfile).where(UserProfile.owner_id == owner_id))
    if profile is not None and latest is not None:
        profile.current_weight_kg = latest.weight_kg
    db.flush()
    return row


def serialize_weight(w: WeightEntry) -> dict:
    return {
        "id": w.id,
        "entry_date": w.entry_date,
        "weight_kg": D(w.weight_kg),
        "body_fat_pct": D(w.body_fat_pct) if w.body_fat_pct is not None else None,
        "measurements": w.measurements,
        "note": w.note,
    }


def weight_trend(entries: list[WeightEntry]) -> list[dict]:
    """Per-entry 7-day trailing average (by date, not count) — smooths daily water noise."""
    out = []
    for i, e in enumerate(entries):
        window = [float(x.weight_kg) for x in entries[: i + 1] if (e.entry_date - x.entry_date).days < 7]
        out.append({"date": e.entry_date, "weight_kg": float(e.weight_kg), "trend_kg": round(mean(window), 3)})
    return out


def snapshots(db: Session, owner_id: int, start: dt.date, end: dt.date) -> list[DailyNutritionSnapshot]:
    return list(
        db.scalars(
            select(DailyNutritionSnapshot)
            .where(DailyNutritionSnapshot.owner_id == owner_id, DailyNutritionSnapshot.snapshot_date.between(start, end))
            .order_by(DailyNutritionSnapshot.snapshot_date)
        )
    )


def serialize_snapshot(s: DailyNutritionSnapshot) -> dict:
    t = s.target_energy_kcal
    return {
        "date": s.snapshot_date,
        "day_type": s.day_type,
        "target": {k: D(getattr(s, f"target_{k}")) for k in ("energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g")} if t is not None else None,
        "consumed": {k: D(getattr(s, k)) for k in ("energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g")},
        "planned": {k: D(getattr(s, f"planned_{k}")) for k in ("energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g")},
        "entry_count": s.entry_count,
        "unplanned_entry_count": s.unplanned_entry_count,
        "planned_meal_count": s.planned_meal_count,
        "completed_meal_count": s.completed_meal_count,
    }


def _avg(values: list[Decimal]) -> Decimal | None:
    return sum(values, Decimal(0)) / len(values) if values else None


def analytics(db: Session, owner_id: int, start: dt.date, end: dt.date) -> dict:
    snaps = [s for s in snapshots(db, owner_id, start, end) if s.entry_count > 0]
    tracked = len(snaps)
    days_in_range = (end - start).days + 1

    def summarize(rows: list[DailyNutritionSnapshot]) -> dict:
        with_target = [r for r in rows if r.target_energy_kcal]
        on_energy = [
            r for r in with_target if abs(D(r.energy_kcal) - D(r.target_energy_kcal)) <= D(r.target_energy_kcal) * ADHERENCE_BAND
        ]
        on_protein = [r for r in with_target if D(r.protein_g) >= D(r.target_protein_g) * Decimal("0.9")]
        return {
            "days": len(rows),
            "avg": {k: _avg([D(getattr(r, k)) for r in rows]) for k in ("energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g")},
            "avg_target": {k: _avg([D(getattr(r, f"target_{k}")) for r in with_target]) for k in ("energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g")},
            "energy_adherence_pct": (Decimal(len(on_energy)) / len(with_target) * 100) if with_target else None,
            "protein_adherence_pct": (Decimal(len(on_protein)) / len(with_target) * 100) if with_target else None,
            "plan_completion_pct": (
                Decimal(sum(r.completed_meal_count for r in rows)) / sum(r.planned_meal_count for r in rows) * 100
                if sum(r.planned_meal_count for r in rows)
                else None
            ),
            "unplanned_entries": sum(r.unplanned_entry_count for r in rows),
        }

    # weekly buckets (ISO weeks starting Monday)
    weeks: dict[dt.date, list[DailyNutritionSnapshot]] = {}
    for s in snaps:
        wk = s.snapshot_date - dt.timedelta(days=s.snapshot_date.weekday())
        weeks.setdefault(wk, []).append(s)

    # logging streak ending at `end`
    logged = {s.snapshot_date for s in snaps}
    streak, cursor = 0, end
    while cursor in logged:
        streak += 1
        cursor -= dt.timedelta(days=1)

    weights = list_weights(db, owner_id, start - dt.timedelta(days=7), end)
    in_range = [w for w in weights if w.entry_date >= start]
    weight_change = None
    weekly_rate = None
    if len(in_range) >= 2:
        weight_change = D(in_range[-1].weight_kg) - D(in_range[0].weight_kg)
        span = (in_range[-1].entry_date - in_range[0].entry_date).days
        if span >= 7:
            weekly_rate = weight_change / span * 7

    return {
        "start": start,
        "end": end,
        "days_in_range": days_in_range,
        "days_tracked": tracked,
        "tracking_pct": Decimal(tracked) / days_in_range * 100 if days_in_range else None,
        "streak": streak,
        "overall": summarize(snaps),
        "gym": summarize([s for s in snaps if s.day_type == "gym"]),
        "rest": summarize([s for s in snaps if s.day_type == "rest"]),
        "weeks": [{"week_start": wk, **summarize(rows)} for wk, rows in sorted(weeks.items())],
        "days": [serialize_snapshot(s) for s in snaps],
        "weight": {
            "entries": [serialize_weight(w) for w in in_range],
            "trend": [t for t in weight_trend(weights) if t["date"] >= start],
            "change_kg": weight_change,
            "weekly_rate_kg": weekly_rate,
        },
    }

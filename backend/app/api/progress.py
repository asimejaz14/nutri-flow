from collections import defaultdict
from datetime import date, timedelta

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.deps import DB, CurrentUser
from app.api.serializers import day_meal_out, log_out, nut
from app.core.errors import not_found
from app.models import DailyNutritionSnapshot, DayMeal, PlannedMealItem, UserProfile, WeightEntry
from app.services.daily import get_day_meals, recompute_snapshot, today_for
from app.services.foods import item_nutrients
from app.services.logs import day_logs
from app.services.nutrition import Nutrients

router = APIRouter(tags=["progress"])


class WeightIn(BaseModel):
    date: date
    weight_kg: float = Field(gt=20, lt=400)
    body_fat_pct: float | None = Field(default=None, ge=2, le=70)
    waist_cm: float | None = Field(default=None, gt=20, lt=300)
    chest_cm: float | None = Field(default=None, gt=20, lt=300)
    hips_cm: float | None = Field(default=None, gt=20, lt=300)
    arm_cm: float | None = Field(default=None, gt=5, lt=150)
    thigh_cm: float | None = Field(default=None, gt=10, lt=200)
    note: str | None = Field(default=None, max_length=1000)


MEASURES = ("weight_kg", "body_fat_pct", "waist_cm", "chest_cm", "hips_cm", "arm_cm", "thigh_cm")


def w_out(w: WeightEntry) -> dict:
    d = {"id": w.id, "date": w.date.isoformat(), "note": w.note}
    d.update({k: (float(getattr(w, k)) if getattr(w, k) is not None else None) for k in MEASURES})
    return d


@router.get("/weights")
def list_weights(user: CurrentUser, db: DB, start: date | None = None, end: date | None = None):
    stmt = select(WeightEntry).where(WeightEntry.user_id == user.id)
    if start:
        stmt = stmt.where(WeightEntry.date >= start)
    if end:
        stmt = stmt.where(WeightEntry.date <= end)
    rows = list(db.scalars(stmt.order_by(WeightEntry.date)))
    out = []
    for i, w in enumerate(rows):
        d = w_out(w)
        window = [float(r.weight_kg) for r in rows if 0 <= (w.date - r.date).days < 7]
        d["trend_kg"] = sum(window) / len(window)
        out.append(d)
    prof = db.get(UserProfile, user.id)
    return {"entries": out, "target_weight_kg": prof.target_weight_kg, "start_weight_kg": out[0]["weight_kg"] if out else None}


@router.put("/weights")
def upsert_weight(body: WeightIn, user: CurrentUser, db: DB):
    w = db.scalar(select(WeightEntry).where(WeightEntry.user_id == user.id, WeightEntry.date == body.date))
    if w is None:
        w = WeightEntry(user_id=user.id, date=body.date)
        db.add(w)
    for k, v in body.model_dump(exclude={"date"}).items():
        setattr(w, k, v)
    # keep profile weight current when the latest entry changes
    latest = db.scalar(select(WeightEntry.date).where(WeightEntry.user_id == user.id).order_by(WeightEntry.date.desc()).limit(1))
    if latest is None or body.date >= latest:
        db.get(UserProfile, user.id).current_weight_kg = body.weight_kg
    db.commit()
    return w_out(w)


@router.delete("/weights/{wid}")
def delete_weight(wid: int, user: CurrentUser, db: DB):
    w = db.get(WeightEntry, wid)
    if w is None or w.user_id != user.id:
        raise not_found("Weight entry")
    db.delete(w)
    db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ analytics
def _snap_dict(s: DailyNutritionSnapshot) -> dict:
    f = lambda v: float(v) if v is not None else None  # noqa: E731
    return {"date": s.date.isoformat(), "day_type": s.day_type, "log_count": s.log_count, "has_estimates": s.has_estimates,
            "consumed": {k: float(getattr(s, k)) for k in ("kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g")},
            "target": {"kcal": f(s.target_kcal), "protein_g": f(s.target_protein_g), "carbs_g": f(s.target_carbs_g),
                       "fat_g": f(s.target_fat_g), "fiber_g": f(s.target_fiber_g)} if s.target_kcal else None}


def _adherent(s: dict) -> bool | None:
    t = s["target"]
    if not t or not s["log_count"]:
        return None
    kcal_ok = abs(s["consumed"]["kcal"] - t["kcal"]) <= 0.1 * t["kcal"]
    protein_ok = s["consumed"]["protein_g"] >= 0.9 * t["protein_g"]
    return kcal_ok and protein_ok


def _avg(rows: list[dict]) -> dict | None:
    if not rows:
        return None
    keys = ("kcal", "protein_g", "carbs_g", "fat_g", "fiber_g")
    out = {k: sum(r["consumed"][k] for r in rows) / len(rows) for k in keys}
    tr = [r for r in rows if r["target"]]
    out["target"] = {k: sum(r["target"][k] for r in tr) / len(tr) for k in keys} if tr else None
    out["days"] = len(rows)
    adh = [a for a in (_adherent(r) for r in rows) if a is not None]
    out["adherence_pct"] = 100 * sum(adh) / len(adh) if adh else None
    return out


@router.get("/analytics/summary")
def summary(user: CurrentUser, db: DB, start: date | None = None, end: date | None = None):
    end = end or today_for(db, user.id)
    start = start or end - timedelta(days=29)
    snaps = list(db.scalars(select(DailyNutritionSnapshot).where(
        DailyNutritionSnapshot.user_id == user.id, DailyNutritionSnapshot.date.between(start, end)).order_by(DailyNutritionSnapshot.date)))
    days = [_snap_dict(s) for s in snaps]
    for d in days:
        d["adherent"] = _adherent(d)
    logged = [d for d in days if d["log_count"]]
    weeks: dict[str, list] = defaultdict(list)
    for d in logged:
        dt = date.fromisoformat(d["date"])
        weeks[(dt - timedelta(days=dt.weekday())).isoformat()].append(d)
    streak, cur = 0, end
    logged_dates = {d["date"] for d in logged}
    while cur.isoformat() in logged_dates:
        streak += 1
        cur -= timedelta(days=1)
    return {
        "start": start.isoformat(), "end": end.isoformat(), "days": days, "average": _avg(logged),
        "by_day_type": {"gym": _avg([d for d in logged if d["day_type"] == "gym"]), "rest": _avg([d for d in logged if d["day_type"] == "rest"])},
        "weeks": [{"week_start": k, **(_avg(v) or {})} for k, v in sorted(weeks.items())],
        "logged_days": len(logged), "total_days": (end - start).days + 1, "streak": streak,
    }


@router.get("/analytics/day/{d}")
def day_detail(d: date, user: CurrentUser, db: DB):
    """Original plan vs modified plan vs actual for one day."""
    snap = recompute_snapshot(db, user.id, d)
    meals: list[DayMeal] = get_day_meals(db, user.id, d)
    logs = day_logs(db, user.id, d)
    log_by_meal = {l.day_meal_id: l for l in logs if l.day_meal_id}
    original, working = Nutrients(), Nutrients()
    for m in meals:
        for it in m.items:
            working = working + item_nutrients(it)
            if it.change_type == "added":
                continue
            src = db.get(PlannedMealItem, it.source_planned_item_id) if it.source_planned_item_id else None
            original = original + (item_nutrients(src) if src else item_nutrients(it))
    db.commit()
    return {"date": d.isoformat(), "snapshot": _snap_dict(snap), "original_plan": nut(original), "modified_plan": nut(working),
            "actual": _snap_dict(snap)["consumed"], "meals": [day_meal_out(m, log_by_meal.get(m.id)) for m in meals],
            "logs": [log_out(l) for l in logs]}

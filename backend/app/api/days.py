from datetime import date, time
from datetime import date as Date, time as Time

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.deps import DB, CurrentUser
from app.api.foods import rank_for
from app.api.serializers import day_meal_out, log_out, nut
from app.models import DayState, DietPlan, HouseholdMember, NutritionTargetSet
from app.services.household import Eater, eaters_for, scale_item
from app.services.units import normalize_unit
from app.services import daily
from app.services.foods import item_nutrients
from app.services.logs import day_logs
from app.services.nutrition import Nutrients

router = APIRouter(prefix="/days", tags=["days"])


def day_view(db, user_id: int, d: date) -> dict:
    daily.ensure_day(db, user_id, d)
    snap = daily.recompute_snapshot(db, user_id, d)
    target_set = db.get(NutritionTargetSet, snap.target_set_id) if snap.target_set_id else None
    target = daily.target_nutrients(target_set)
    consumed = daily.snapshot_nutrients(snap)
    meals = daily.get_day_meals(db, user_id, d)
    members = list(db.scalars(select(HouseholdMember).where(HouseholdMember.user_id == user_id)))
    logs = day_logs(db, user_id, d)
    log_by_meal = {l.day_meal_id: l for l in logs if l.day_meal_id}
    upcoming = Nutrients()
    for m in meals:
        if m.status == "planned":
            for it in m.items:
                upcoming = upcoming + item_nutrients(it)
    state = db.scalar(select(DayState).where(DayState.user_id == user_id, DayState.date == d))
    plan = db.get(DietPlan, state.plan_id) if state and state.plan_id else None
    remaining = (target - consumed) if target else None
    return {
        "date": d.isoformat(), "today": daily.today_for(db, user_id).isoformat(), "day_type": snap.day_type,
        "plan": {"id": plan.id, "name": plan.name} if plan else None,
        "targets": nut(target), "consumed": nut(consumed), "remaining": nut(remaining), "upcoming": nut(upcoming),
        "projected": nut(consumed + upcoming), "has_estimates": snap.has_estimates,
        "meals": [_with_eaters(day_meal_out(m, log_by_meal.get(m.id)), m, members) for m in meals],
        "logs": [log_out(l) for l in logs],
        "counts": {
            "planned": len(meals), "eaten": sum(m.status == "eaten" for m in meals),
            "skipped": sum(m.status == "skipped" for m in meals), "modified": sum(m.is_modified for m in meals),
            "unplanned_logs": sum(1 for l in logs if not l.day_meal_id),
        },
    }


@router.get("/{d}")
def get_day(d: date, user: CurrentUser, db: DB):
    out = day_view(db, user.id, d)
    db.commit()
    return out


class ItemIn(BaseModel):
    food_id: int | None = None
    recipe_id: int | None = None
    quantity: float = Field(gt=0)
    unit: str = "g"


class SwapIn(BaseModel):
    meal_a: int
    meal_b: int


class AdjustIn(BaseModel):
    quantity: float = Field(gt=0)
    unit: str | None = None


class MealIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    meal_category_id: int | None = None
    scheduled_time: time | None = None


class EatIn(BaseModel):
    time: Time | None = None
    note: str | None = None


class StatusIn(BaseModel):
    status: str


class AcceptIn(BaseModel):
    adjustments: list[dict]


def _done(db, user_id, d: date):
    out = day_view(db, user_id, d)
    db.commit()
    return out


@router.post("/{d}/swap")
def swap(d: date, body: SwapIn, user: CurrentUser, db: DB):
    daily.swap_meals(db, user.id, body.meal_a, body.meal_b)
    return _done(db, user.id, d)


@router.post("/{d}/reset")
def reset(d: date, user: CurrentUser, db: DB):
    daily.reset_day(db, user.id, d)
    return _done(db, user.id, d)


@router.post("/{d}/meals", status_code=201)
def add_meal(d: date, body: MealIn, user: CurrentUser, db: DB):
    daily.add_meal(db, user.id, d, body.name.strip(), body.meal_category_id, body.scheduled_time)
    return _done(db, user.id, d)


@router.delete("/{d}/meals/{meal_id}")
def delete_meal(d: date, meal_id: int, user: CurrentUser, db: DB):
    daily.delete_meal(db, user.id, meal_id)
    return _done(db, user.id, d)


@router.post("/{d}/meals/{meal_id}/eat")
def eat(d: date, meal_id: int, body: EatIn, user: CurrentUser, db: DB):
    daily.mark_eaten(db, user.id, meal_id, body.time, body.note)
    return _done(db, user.id, d)


@router.post("/{d}/meals/{meal_id}/status")
def status(d: date, meal_id: int, body: StatusIn, user: CurrentUser, db: DB):
    daily.set_status(db, user.id, meal_id, body.status)
    return _done(db, user.id, d)


@router.post("/{d}/meals/{meal_id}/items", status_code=201)
def add_item(d: date, meal_id: int, body: ItemIn, user: CurrentUser, db: DB):
    daily.add_item(db, user.id, meal_id, food_id=body.food_id, recipe_id=body.recipe_id, quantity=body.quantity, unit=body.unit)
    return _done(db, user.id, d)


@router.put("/{d}/items/{item_id}/replace")
def replace(d: date, item_id: int, body: ItemIn, user: CurrentUser, db: DB):
    daily.replace_item(db, user.id, item_id, food_id=body.food_id, recipe_id=body.recipe_id, quantity=body.quantity, unit=body.unit)
    return _done(db, user.id, d)


@router.put("/{d}/items/{item_id}/adjust")
def adjust(d: date, item_id: int, body: AdjustIn, user: CurrentUser, db: DB):
    daily.adjust_item(db, user.id, item_id, body.quantity, body.unit)
    return _done(db, user.id, d)


@router.post("/{d}/items/{item_id}/revert")
def revert(d: date, item_id: int, user: CurrentUser, db: DB):
    daily.revert_item(db, user.id, item_id)
    return _done(db, user.id, d)


@router.delete("/{d}/items/{item_id}")
def remove(d: date, item_id: int, user: CurrentUser, db: DB):
    daily.remove_item(db, user.id, item_id)
    return _done(db, user.id, d)


@router.get("/{d}/items/{item_id}/alternatives")
def alternatives(d: date, item_id: int, user: CurrentUser, db: DB, same_category: bool = False, limit: int = Query(12, le=40)):
    it = daily.get_day_item(db, user.id, item_id)
    original = item_nutrients(it)
    cat = it.food.category_id if it.food else None
    return rank_for(db, user.id, original, cat, exclude_id=it.food_id, same_category=same_category, limit=limit,
                    original_grams=float(it.grams) if it.grams else None, original_basis=it.food.nutrient_basis if it.food else None)


@router.get("/{d}/suggestions")
def suggestions(d: date, user: CurrentUser, db: DB):
    res, consumed, target = daily.suggestions(db, user.id, d)
    db.commit()
    return {
        "status": res.status, "headline": res.headline, "detail": res.detail,
        "projected_before": nut(res.projected_before), "projected_after": nut(res.projected_after), "target": nut(target),
        "consumed": nut(consumed),
        "adjustments": [{"item_id": a.item_id, "meal_id": a.meal_id, "meal_name": a.meal_name, "name": a.name, "unit": a.unit,
                         "from_quantity": a.from_quantity, "to_quantity": a.to_quantity, "before": nut(a.before),
                         "after": nut(a.after), "reason": a.reason} for a in res.adjustments],
    }


@router.post("/{d}/suggestions/accept")
def accept(d: date, body: AcceptIn, user: CurrentUser, db: DB):
    daily.accept_adjustments(db, user.id, [(int(a["item_id"]), float(a["to_quantity"])) for a in body.adjustments])
    return _done(db, user.id, d)




def _with_eaters(out: dict, m, members) -> dict:
    eaters = eaters_for(m.meal_category_id, m.shared_with, members)
    out["shared_with"] = m.shared_with
    out["eaters"] = [{"id": e.id, "name": e.name, "portion_factor": float(e.portion_factor)} for e in eaters]
    return out


class SharingIn(BaseModel):
    shared_with: list[int] | None  # None = back to each member's default meals


@router.put("/{d}/meals/{meal_id}/sharing")
def set_sharing(d: date, meal_id: int, body: SharingIn, user: CurrentUser, db: DB):
    m = daily.get_day_meal(db, user.id, meal_id)
    if body.shared_with is not None:
        own = set(db.scalars(select(HouseholdMember.id).where(HouseholdMember.user_id == user.id)))
        body.shared_with = [i for i in body.shared_with if i in own]
    m.shared_with = body.shared_with
    return _done(db, user.id, d)


@router.get("/{d}/cooking")
def cooking(d: date, user: CurrentUser, db: DB):
    """How much to cook: your planned portion plus each household member's scaled share.
    Only your portion is ever logged; this is purely a kitchen view."""
    daily.ensure_day(db, user.id, d)
    members = list(db.scalars(select(HouseholdMember).where(HouseholdMember.user_id == user.id).order_by(HouseholdMember.position, HouseholdMember.id)))
    meals_out, totals = [], {}
    for m in daily.get_day_meals(db, user.id, d):
        if m.status == "skipped" or not m.items:
            continue
        eaters = [Eater(None, "You", 1.0)] + [Eater(e.id, e.name, float(e.portion_factor)) for e in eaters_for(m.meal_category_id, m.shared_with, members)]
        factor_sum = sum(e.factor for e in eaters)
        items = []
        for it in m.items:
            name = it.food.name if it.food else (it.recipe.name if it.recipe else "Item")
            sc = scale_item(float(it.quantity), it.unit, eaters)
            grams = float(it.grams) * (sc.total / float(it.quantity)) if it.grams else None
            items.append({"name": name, "food_id": it.food_id, "recipe_id": it.recipe_id, "unit": it.unit, "you": sc.you,
                          "members": [{"id": mid, "quantity": q} for mid, q in sc.members], "total": sc.total, "total_grams": grams,
                          "category": it.food.category.name if it.food and it.food.category else None, "kind": "food" if it.food_id else "recipe"})
            key = (it.food_id, it.recipe_id, normalize_unit(it.unit))
            agg = totals.setdefault(key, {"name": name, "unit": it.unit, "total": 0.0, "total_grams": 0.0 if grams is not None else None,
                                          "category": items[-1]["category"], "kind": items[-1]["kind"], "meals": []})
            agg["total"] += sc.total
            if grams is not None and agg["total_grams"] is not None:
                agg["total_grams"] += grams
            agg["meals"].append(m.name)
        meals_out.append({"meal_id": m.id, "name": m.name, "status": m.status, "scheduled_time": m.scheduled_time.strftime("%H:%M") if m.scheduled_time else None,
                          "eaters": [{"id": e.id, "name": e.name, "portion_factor": e.factor} for e in eaters], "people_factor": factor_sum, "items": items})
    db.commit()
    return {"date": d.isoformat(), "members": [{"id": e.id, "name": e.name, "portion_factor": float(e.portion_factor), "is_active": e.is_active} for e in members],
            "meals": meals_out, "shopping": sorted(totals.values(), key=lambda x: x["name"])}

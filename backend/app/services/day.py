"""Per-date plan layer.

The diet-plan template is never modified by day-level actions. The first time a
user changes anything for a date (or logs a planned meal) the applicable plan
day is copied into `day_plan` / `day_meal` / `day_meal_item`. Every change is
recorded in `day_plan_change` with before/after planned totals.

Meal and item references used by the API:
    pm:<planned_meal_id>  meal from the template (date not yet materialised)
    dm:<day_meal_id>      meal on a materialised date
    pi:<planned_item_id>  item from the template
    di:<day_item_id>      item on a materialised date
"""

from __future__ import annotations

import datetime as dt
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.errors import BadRequest, Conflict, NotFound
from app.models import (
    TARGET_FIELDS,
    AppUser,
    DayMeal,
    DayMealItem,
    DayPlan,
    DayPlanChange,
    DietPlan,
    Food,
    FoodLog,
    FoodLogItem,
    MealTemplate,
    MealTemplateItem,
    PlanDay,
    PlannedMeal,
    PlannedMealItem,
    Recipe,
    RecipeIngredient,
)
from app.services import items as item_svc
from app.services.nutrition import D, Nutrients, item_nutrients
from app.services.snapshots import consumed_totals, effective_target, refresh_snapshot
from app.services.targets import resolve_day_type


def item_load_options(rel_items, item_model) -> list:
    """Eager-load food + recipe (with ingredients) for an items relationship path."""
    return [
        rel_items.selectinload(item_model.food).selectinload(Food.nutrients),
        rel_items.selectinload(item_model.food).selectinload(Food.servings),
        rel_items.selectinload(item_model.recipe)
        .selectinload(Recipe.ingredients)
        .selectinload(RecipeIngredient.food)
        .selectinload(Food.nutrients),
    ]


def _plan_day_options():
    meals = selectinload(PlanDay.meals)
    return item_load_options(meals.selectinload(PlannedMeal.items), PlannedMealItem)


def _day_plan_options():
    meals = selectinload(DayPlan.meals)
    return [*item_load_options(meals.selectinload(DayMeal.items), DayMealItem), selectinload(DayPlan.changes)]


# --------------------------------------------------------------------------------------
# Resolution
# --------------------------------------------------------------------------------------


def active_plan(db: Session, owner_id: int) -> DietPlan | None:
    return db.scalar(
        select(DietPlan)
        .where(DietPlan.owner_id == owner_id, DietPlan.is_active.is_(True), DietPlan.is_archived.is_(False))
        .options(selectinload(DietPlan.days))
    )


def choose_plan_day(days: list[PlanDay], date: dt.date, day_type: str) -> PlanDay | None:
    wd = date.weekday()
    candidates = [d for d in days if wd in (d.weekdays or [])] or [d for d in days if not d.weekdays]
    if not candidates:
        return None
    for want in (day_type, "any"):
        for d in candidates:
            if d.day_type == want:
                return d
    return candidates[0]


def template_day(db: Session, owner_id: int, date: dt.date, day_type: str) -> tuple[PlanDay | None, DietPlan | None]:
    plan = active_plan(db, owner_id)
    if plan is None:
        return None, None
    chosen = choose_plan_day(plan.days, date, day_type)
    if chosen is None:
        return None, plan
    pd = db.scalar(select(PlanDay).where(PlanDay.id == chosen.id).options(*_plan_day_options()))
    return pd, plan


def get_day_plan(db: Session, owner_id: int, date: dt.date) -> DayPlan | None:
    return db.scalar(
        select(DayPlan).where(DayPlan.owner_id == owner_id, DayPlan.plan_date == date).options(*_day_plan_options())
    )


def materialize(db: Session, user: AppUser, date: dt.date) -> DayPlan:
    dp = get_day_plan(db, user.id, date)
    if dp is not None:
        return dp
    day_type, _ = resolve_day_type(db, user.id, date)
    pd, plan = template_day(db, user.id, date, day_type)
    dp = DayPlan(owner_id=user.id, plan_date=date, source_plan_day_id=pd.id if pd else None, source_plan_name=plan.name if plan and pd else None)
    db.add(dp)
    if pd is not None:
        for pm in pd.meals:
            dm = DayMeal(
                source_planned_meal_id=pm.id,
                name=pm.name,
                meal_category_id=pm.meal_category_id,
                position=pm.position,
                time_of_day=pm.time_of_day,
            )
            for pi in pm.items:
                dm.items.append(
                    DayMealItem(
                        source_item_id=pi.id,
                        food_id=pi.food_id,
                        recipe_id=pi.recipe_id,
                        quantity=pi.quantity,
                        unit=pi.unit,
                        serving_unit_id=pi.serving_unit_id,
                        grams=pi.grams,
                        position=pi.position,
                        change_type="original",
                    )
                )
            dp.meals.append(dm)
    db.flush()
    db.expire(dp)
    return get_day_plan(db, user.id, date)  # type: ignore[return-value]


def _parse_ref(ref: str, allowed: tuple[str, ...]) -> tuple[str, int]:
    try:
        kind, raw = ref.split(":", 1)
        if kind not in allowed:
            raise ValueError
        return kind, int(raw)
    except ValueError:
        raise BadRequest(f"Invalid reference '{ref}'.") from None


def resolve_meal(db: Session, user: AppUser, date: dt.date, ref: str) -> tuple[DayPlan, DayMeal]:
    kind, ident = _parse_ref(ref, ("pm", "dm"))
    dp = materialize(db, user, date)
    for m in dp.meals:
        if (kind == "dm" and m.id == ident) or (kind == "pm" and m.source_planned_meal_id == ident):
            return dp, m
    raise NotFound("Meal")


def resolve_item(db: Session, user: AppUser, date: dt.date, ref: str) -> tuple[DayPlan, DayMeal, DayMealItem]:
    kind, ident = _parse_ref(ref, ("pi", "di"))
    dp = materialize(db, user, date)
    for m in dp.meals:
        for it in m.items:
            if (kind == "di" and it.id == ident) or (kind == "pi" and it.source_item_id == ident):
                return dp, m, it
    raise NotFound("Meal item")


def completion_map(db: Session, owner_id: int, date: dt.date) -> dict[int, int]:
    rows = db.execute(
        select(FoodLog.day_meal_id, FoodLog.id).where(
            FoodLog.owner_id == owner_id, FoodLog.log_date == date, FoodLog.day_meal_id.is_not(None)
        )
    ).all()
    return {r[0]: r[1] for r in rows}


def _ensure_editable(db: Session, meal: DayMeal) -> None:
    if db.scalar(select(FoodLog.id).where(FoodLog.day_meal_id == meal.id)) is not None:
        raise Conflict(f"'{meal.name}' is already logged as eaten. Edit the journal entry instead.")


# --------------------------------------------------------------------------------------
# View
# --------------------------------------------------------------------------------------


def _meal_view(meal: Any, kind: str, completed_log: int | None) -> dict:
    items, total = item_svc.serialize_items(list(meal.items))
    prefix_item = "di" if kind == "dm" else "pi"
    for raw, data in zip(meal.items, items, strict=True):
        data["ref"] = f"{prefix_item}:{raw.id}"
    status = "completed" if completed_log else getattr(meal, "status", "planned")
    return {
        "ref": f"{kind}:{meal.id}",
        "day_meal_id": meal.id if kind == "dm" else None,
        "planned_meal_id": meal.source_planned_meal_id if kind == "dm" else meal.id,
        "name": meal.name,
        "meal_category_id": meal.meal_category_id,
        "time_of_day": meal.time_of_day,
        "position": meal.position,
        "status": status,
        "is_modified": bool(getattr(meal, "is_modified", False)),
        "log_id": completed_log,
        "items": items,
        "totals": dict(total.values),
    }


def plan_view(db: Session, user: AppUser, date: dt.date, day_type: str) -> dict:
    dp = get_day_plan(db, user.id, date)
    completions = completion_map(db, user.id, date)
    if dp is not None:
        meals = [_meal_view(m, "dm", completions.get(m.id)) for m in sorted(dp.meals, key=lambda m: (m.position, m.id))]
        modified = any(m["is_modified"] for m in meals) or any(c.action != "log_meal" for c in dp.changes)
        source = "modified" if modified else "template"
        plan_name = dp.source_plan_name
        plan_day_id = dp.source_plan_day_id
        changes = [
            {
                "id": c.id,
                "action": c.action,
                "summary": c.summary,
                "created_at": c.created_at,
                "nutrition_before": c.nutrition_before,
                "nutrition_after": c.nutrition_after,
            }
            for c in dp.changes
        ]
    else:
        pd, plan = template_day(db, user.id, date, day_type)
        meals = [_meal_view(m, "pm", None) for m in pd.meals] if pd else []
        source = "template" if pd else "none"
        plan_name = plan.name if plan and pd else None
        plan_day_id = pd.id if pd else None
        changes = []
    plan_day_name = db.scalar(select(PlanDay.name).where(PlanDay.id == plan_day_id)) if plan_day_id else None

    planned_total = Nutrients.zero()
    planned_remaining = Nutrients.zero()
    for m in meals:
        n = Nutrients.from_mapping(m["totals"])
        if m["status"] != "skipped":
            planned_total = planned_total + n
        if m["status"] == "planned":
            planned_remaining = planned_remaining + n
    return {
        "source": source,
        "plan_name": plan_name,
        "plan_day_id": plan_day_id,
        "plan_day_name": plan_day_name,
        "is_materialized": dp is not None,
        "meals": meals,
        "changes": changes,
        "planned_total": planned_total,
        "planned_remaining": planned_remaining,
    }


def serialize_log(log: FoodLog) -> dict:
    total = Nutrients.zero()
    items = []
    for it in log.items:
        n = Nutrients.from_mapping({k: getattr(it, k) for k in ("energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g")})
        total = total + n
        items.append(
            {
                "id": it.id,
                "food_id": it.food_id,
                "recipe_id": it.recipe_id,
                "name": it.name_snapshot,
                "quantity": D(it.quantity),
                "unit": it.unit_label,
                "grams": D(it.grams),
                "nutrients": dict(n.values),
                "extra_nutrients": it.extra_nutrients,
                "is_estimate": it.is_estimate,
                "food_version": it.food_version,
            }
        )
    return {
        "id": log.id,
        "log_date": log.log_date,
        "logged_time": log.logged_time,
        "meal_category_id": log.meal_category_id,
        "meal_label": log.meal_label,
        "day_meal_id": log.day_meal_id,
        "source": log.source,
        "note": log.note,
        "is_unplanned": log.day_meal_id is None,
        "has_estimates": any(i["is_estimate"] for i in items),
        "items": items,
        "totals": dict(total.values),
        "created_at": log.created_at,
    }


def day_logs(db: Session, owner_id: int, date: dt.date) -> list[FoodLog]:
    return list(
        db.scalars(
            select(FoodLog)
            .where(FoodLog.owner_id == owner_id, FoodLog.log_date == date)
            .options(selectinload(FoodLog.items))
            .order_by(FoodLog.logged_time.nulls_last(), FoodLog.id)
        )
    )


def _target_dict(n: Nutrients) -> dict[str, Decimal]:
    return {k: n[k] for k in TARGET_FIELDS}


def overview(db: Session, user: AppUser, date: dt.date, refresh: bool = True) -> dict:
    day_type, day_type_source = resolve_day_type(db, user.id, date)
    pv = plan_view(db, user, date, day_type)
    consumed, entries, unplanned = consumed_totals(db, user.id, date)
    target = effective_target(db, user, date, day_type)
    planned_remaining: Nutrients = pv["planned_remaining"]
    projected = consumed + planned_remaining
    remaining = {k: target[k] - consumed[k] for k in TARGET_FIELDS} if target else None
    completed = sum(1 for m in pv["meals"] if m["status"] == "completed")
    if refresh:
        refresh_snapshot(db, user, date, pv["planned_total"], len(pv["meals"]), completed)
    logs = [serialize_log(entry) for entry in day_logs(db, user.id, date)]
    return {
        "date": date,
        "day_type": day_type,
        "day_type_source": day_type_source,
        "target": target,
        "consumed": dict(consumed.values),
        "remaining": remaining,
        "planned_total": dict(pv["planned_total"].values),
        "planned_remaining": dict(planned_remaining.values),
        "projected": dict(projected.values),
        "projected_vs_target": {k: projected[k] - target[k] for k in TARGET_FIELDS} if target else None,
        "counts": {
            "entries": entries,
            "unplanned_entries": unplanned,
            "planned_meals": len(pv["meals"]),
            "completed_meals": completed,
            "skipped_meals": sum(1 for m in pv["meals"] if m["status"] == "skipped"),
            "modified_meals": sum(1 for m in pv["meals"] if m["is_modified"]),
        },
        "plan": {k: v for k, v in pv.items() if k not in ("planned_total", "planned_remaining")},
        "logs": logs,
    }


# --------------------------------------------------------------------------------------
# Mutations
# --------------------------------------------------------------------------------------


def day_planned_total(dp: DayPlan) -> Nutrients:
    total = Nutrients.zero()
    cache: dict = {}
    for m in dp.meals:
        if m.status == "skipped":
            continue
        for it in m.items:
            total = total + item_nutrients(it, cache)
    return total


def _snapshot_item(it: DayMealItem) -> dict:
    n = item_nutrients(it)
    return {
        "food_id": it.food_id,
        "recipe_id": it.recipe_id,
        "name": item_svc.item_name(it),
        "quantity": str(it.quantity),
        "unit": it.unit,
        "grams": str(it.grams),
        "nutrients": n.to_json(),
    }


class ChangeRecorder:
    def __init__(self, db: Session, dp: DayPlan):
        self.db, self.dp = db, dp
        self.before = day_planned_total(dp)

    def commit(self, action: str, summary: str, payload: dict | None = None) -> DayPlanChange:
        self.db.flush()
        self.db.refresh(self.dp)
        for m in self.dp.meals:
            self.db.refresh(m)
        after = day_planned_total(self.dp)
        change = DayPlanChange(
            day_plan_id=self.dp.id,
            action=action,
            summary=summary[:300],
            payload=payload or {},
            nutrition_before=self.before.to_json(),
            nutrition_after=after.to_json(),
        )
        self.db.add(change)
        self.db.flush()
        return change


def swap_meals(db: Session, user: AppUser, date: dt.date, ref_a: str, ref_b: str) -> None:
    dp, a = resolve_meal(db, user, date, ref_a)
    _, b = resolve_meal(db, user, date, ref_b)
    if a.id == b.id:
        raise BadRequest("Choose two different meals to swap.")
    _ensure_editable(db, a)
    _ensure_editable(db, b)
    rec = ChangeRecorder(db, dp)
    a_items, b_items = list(a.items), list(b.items)
    for it in a_items:
        it.day_meal_id = b.id
        if it.change_type == "original":
            it.change_type = "swapped_in"
            it.original = {**_snapshot_item(it), "from_meal": a.name}
    for it in b_items:
        it.day_meal_id = a.id
        if it.change_type == "original":
            it.change_type = "swapped_in"
            it.original = {**_snapshot_item(it), "from_meal": b.name}
    a.is_modified = b.is_modified = True
    db.flush()
    db.expire(a, ["items"])
    db.expire(b, ["items"])
    rec.commit("swap_meals", f"Swapped {a.name} and {b.name}", {"meals": [a.id, b.id]})


def replace_meal(db: Session, user: AppUser, date: dt.date, ref: str, *, saved_meal_id: int | None, planned_meal_id: int | None) -> None:
    dp, meal = resolve_meal(db, user, date, ref)
    _ensure_editable(db, meal)
    rec = ChangeRecorder(db, dp)
    previous = [_snapshot_item(it) for it in meal.items]
    if saved_meal_id:
        src = db.scalar(
            select(MealTemplate)
            .where(MealTemplate.id == saved_meal_id, MealTemplate.owner_id == user.id)
            .options(*item_load_options(selectinload(MealTemplate.items), MealTemplateItem))
        )
        if src is None:
            raise NotFound("Saved meal")
        source_items, label = src.items, src.name
    elif planned_meal_id:
        src_pm = db.scalar(
            select(PlannedMeal)
            .join(PlanDay)
            .join(DietPlan)
            .where(PlannedMeal.id == planned_meal_id, DietPlan.owner_id == user.id)
            .options(*item_load_options(selectinload(PlannedMeal.items), PlannedMealItem))
        )
        if src_pm is None:
            raise NotFound("Planned meal")
        source_items, label = src_pm.items, src_pm.name
    else:
        raise BadRequest("Choose a saved meal or a planned meal.")
    for it in list(meal.items):
        meal.items.remove(it)
    db.flush()
    for pos, si in enumerate(source_items):
        meal.items.append(
            DayMealItem(
                food_id=si.food_id,
                recipe_id=si.recipe_id,
                quantity=si.quantity,
                unit=si.unit,
                serving_unit_id=si.serving_unit_id,
                grams=si.grams,
                position=pos,
                change_type="swapped_in",
                original={"replaced_meal_items": previous} if pos == 0 else None,
            )
        )
    meal.is_modified = True
    rec.commit("replace_meal", f"Replaced {meal.name} with {label}", {"meal": meal.id, "previous_items": previous})


def add_item(db: Session, user: AppUser, date: dt.date, ref: str, data: Any) -> None:
    dp, meal = resolve_meal(db, user, date, ref)
    _ensure_editable(db, meal)
    rec = ChangeRecorder(db, dp)
    pos = max((i.position for i in meal.items), default=-1) + 1
    obj = item_svc.build_item(db, user.id, DayMealItem, data, position=pos, change_type="added")
    meal.items.append(obj)
    meal.is_modified = True
    rec.commit("add_item", f"Added {item_svc.item_name(obj)} to {meal.name}", {"meal": meal.id})


def replace_item(db: Session, user: AppUser, date: dt.date, item_ref: str, data: Any) -> None:
    dp, meal, it = resolve_item(db, user, date, item_ref)
    _ensure_editable(db, meal)
    rec = ChangeRecorder(db, dp)
    old = _snapshot_item(it)
    new = item_svc.build_item(db, user.id, DayMealItem, data)
    if it.original is None:
        it.original = old
    it.food_id, it.recipe_id = new.food_id, new.recipe_id
    it.food, it.recipe = new.food, new.recipe
    it.quantity, it.unit, it.serving_unit_id, it.grams = new.quantity, new.unit, new.serving_unit_id, new.grams
    if it.change_type != "added":
        it.change_type = "replaced"
    meal.is_modified = True
    rec.commit("replace_item", f"Replaced {old['name']} with {item_svc.item_name(it)} in {meal.name}", {"item": it.id, "previous": old})


def adjust_item(db: Session, user: AppUser, date: dt.date, item_ref: str, quantity: Decimal, unit: str | None, *, action: str = "adjust_item") -> None:
    dp, meal, it = resolve_item(db, user, date, item_ref)
    _ensure_editable(db, meal)
    rec = ChangeRecorder(db, dp)
    old = _snapshot_item(it)
    unit = unit or it.unit
    serving_unit_id = it.serving_unit_id if unit == it.unit else None
    grams = item_svc.resolve_quantity(it.food, it.recipe, quantity, unit, serving_unit_id)
    if it.original is None:
        it.original = old
    it.quantity, it.unit, it.serving_unit_id, it.grams = D(quantity), unit, serving_unit_id, grams
    if it.change_type == "original":
        it.change_type = "adjusted"
    meal.is_modified = True
    rec.commit(action, f"Changed {old['name']} from {Decimal(old['quantity']).normalize():f} {old['unit']} to {D(quantity).normalize():f} {unit}", {"item": it.id, "previous": old})


def remove_item(db: Session, user: AppUser, date: dt.date, item_ref: str) -> None:
    dp, meal, it = resolve_item(db, user, date, item_ref)
    _ensure_editable(db, meal)
    rec = ChangeRecorder(db, dp)
    old = _snapshot_item(it)
    meal.items.remove(it)
    meal.is_modified = True
    rec.commit("remove_item", f"Removed {old['name']} from {meal.name}", {"previous": old})


def restore_item(db: Session, user: AppUser, date: dt.date, item_ref: str) -> None:
    dp, meal, it = resolve_item(db, user, date, item_ref)
    _ensure_editable(db, meal)
    if it.change_type not in ("replaced", "adjusted") or not it.original:
        raise BadRequest("This item has no original version to restore.")
    rec = ChangeRecorder(db, dp)
    o = it.original
    food, recipe = item_svc.resolve_ref(db, user.id, o.get("food_id"), o.get("recipe_id"))
    it.food_id, it.recipe_id, it.food, it.recipe = o.get("food_id"), o.get("recipe_id"), food, recipe
    it.quantity, it.unit, it.grams = D(o["quantity"]), o["unit"], D(o["grams"])
    it.serving_unit_id = None
    it.change_type, it.original = "original", None
    meal.is_modified = any(i.change_type != "original" for i in meal.items)
    rec.commit("restore_item", f"Restored {o['name']} in {meal.name}", {"item": it.id})


def set_meal_status(db: Session, user: AppUser, date: dt.date, ref: str, status: str) -> None:
    if status not in ("planned", "skipped"):
        raise BadRequest("Status must be 'planned' or 'skipped'.")
    dp, meal = resolve_meal(db, user, date, ref)
    _ensure_editable(db, meal)
    rec = ChangeRecorder(db, dp)
    meal.status = status
    meal.is_modified = True
    rec.commit("skip_meal" if status == "skipped" else "unskip_meal", f"{'Skipped' if status == 'skipped' else 'Restored'} {meal.name}", {"meal": meal.id})


def add_meal(db: Session, user: AppUser, date: dt.date, name: str, time_of_day: dt.time | None, meal_category_id: int | None) -> None:
    dp = materialize(db, user, date)
    rec = ChangeRecorder(db, dp)
    pos = max((m.position for m in dp.meals), default=-1) + 1
    dp.meals.append(DayMeal(name=name, time_of_day=time_of_day, meal_category_id=meal_category_id, position=pos, is_modified=True))
    rec.commit("add_meal", f"Added meal slot {name}", {})


def reset_day(db: Session, user: AppUser, date: dt.date) -> None:
    dp = get_day_plan(db, user.id, date)
    if dp is None:
        return
    if completion_map(db, user.id, date):
        raise Conflict("Some planned meals are already logged for this day. Remove those journal entries to reset the day to the plan.")
    db.delete(dp)
    db.flush()


def log_planned_meal(db: Session, user: AppUser, date: dt.date, ref: str, logged_time: dt.time | None, scale: Decimal = Decimal(1)) -> FoodLog:
    """Record a planned meal as eaten (a snapshot copy into the journal). Never automatic."""
    dp, meal = resolve_meal(db, user, date, ref)
    if meal.status == "skipped":
        raise BadRequest(f"'{meal.name}' is marked as skipped. Restore it before logging it.")
    if not meal.items:
        raise BadRequest(f"'{meal.name}' has no items to log.")
    if db.scalar(select(FoodLog.id).where(FoodLog.day_meal_id == meal.id)) is not None:
        raise Conflict(f"'{meal.name}' is already logged.")
    log = FoodLog(
        owner_id=user.id,
        log_date=date,
        logged_time=logged_time or meal.time_of_day,
        meal_category_id=meal.meal_category_id,
        meal_label=meal.name,
        day_meal_id=meal.id,
        source="plan",
    )
    scale = D(scale)
    for it in meal.items:
        n = item_nutrients(it).scale(scale)
        log.items.append(
            FoodLogItem(
                food_id=it.food_id,
                recipe_id=it.recipe_id,
                name_snapshot=item_svc.item_name(it),
                quantity=D(it.quantity) * scale,
                unit_label=it.unit,
                grams=D(it.grams) * scale,
                extra_nutrients={k: str(v) for k, v in n.extras.items()},
                basis_per_100g=item_svc.basis_snapshot(it.food, it.recipe),
                food_version=it.food.version if it.food else (it.recipe.version if it.recipe else None),
                is_estimate=bool(it.food and it.food.confidence == "estimate"),
                **{k: v for k, v in n.values.items()},
            )
        )
    db.add(log)
    db.add(DayPlanChange(day_plan_id=dp.id, action="log_meal", summary=f"Logged {meal.name} as eaten", payload={"meal": meal.id}))
    db.flush()
    return log

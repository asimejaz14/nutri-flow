"""Diet plan templates (daily / weekly)."""

from __future__ import annotations

from typing import Any

from sqlalchemy import select, update
from sqlalchemy.orm import Session, selectinload

from app.errors import BadRequest, NotFound
from app.models import DietPlan, MealCategory, PlanDay, PlannedMeal, PlannedMealItem
from app.services import items as item_svc
from app.services.day import item_load_options
from app.services.nutrition import Nutrients
from app.services.recipes import get_saved_meal
from app.services.targets import target_for

WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def _plan_options():
    meals = selectinload(DietPlan.days).selectinload(PlanDay.meals)
    return item_load_options(meals.selectinload(PlannedMeal.items), PlannedMealItem)


def get_plan(db: Session, owner_id: int, plan_id: int) -> DietPlan:
    plan = db.scalar(select(DietPlan).where(DietPlan.id == plan_id, DietPlan.owner_id == owner_id).options(*_plan_options()))
    if plan is None:
        raise NotFound("Plan")
    return plan


def list_plans(db: Session, owner_id: int, include_archived: bool = False) -> list[DietPlan]:
    stmt = select(DietPlan).where(DietPlan.owner_id == owner_id).options(*_plan_options())
    if not include_archived:
        stmt = stmt.where(DietPlan.is_archived.is_(False))
    return list(db.scalars(stmt.order_by(DietPlan.is_active.desc(), DietPlan.updated_at.desc())))


def serialize_plan(db: Session, plan: DietPlan, today=None, detail: bool = True) -> dict:
    days = []
    for d in plan.days:
        meals = []
        day_total = Nutrients.zero()
        for m in d.meals:
            items, total = item_svc.serialize_items(list(m.items))
            for raw, data in zip(m.items, items, strict=True):
                data["ref"] = f"pi:{raw.id}"
            day_total = day_total + total
            meals.append(
                {
                    "id": m.id,
                    "name": m.name,
                    "meal_category_id": m.meal_category_id,
                    "position": m.position,
                    "time_of_day": m.time_of_day,
                    "items": items if detail else [],
                    "item_count": len(items),
                    "totals": dict(total.values),
                }
            )
        target = None
        if today is not None:
            target = target_for(db, plan.owner_id, today, d.day_type if d.day_type != "any" else "default")
        days.append(
            {
                "id": d.id,
                "name": d.name,
                "position": d.position,
                "weekdays": sorted(d.weekdays or []),
                "day_type": d.day_type,
                "meals": meals,
                "totals": dict(day_total.values),
                "target": target,
            }
        )
    return {
        "id": plan.id,
        "name": plan.name,
        "description": plan.description,
        "is_active": plan.is_active,
        "is_archived": plan.is_archived,
        "days": days,
        "updated_at": plan.updated_at,
    }


def _default_meals(db: Session, owner_id: int) -> list[MealCategory]:
    return list(db.scalars(select(MealCategory).where(MealCategory.owner_id == owner_id).order_by(MealCategory.position)))


def create_plan(db: Session, owner_id: int, name: str, description: str | None, layout: str) -> DietPlan:
    plan = DietPlan(owner_id=owner_id, name=name.strip(), description=description)
    cats = _default_meals(db, owner_id)
    if layout == "weekly":
        for i, wd in enumerate(WEEKDAY_NAMES):
            day = PlanDay(name=wd, position=i, weekdays=[i], day_type="any")
            day.meals = [PlannedMeal(name=c.name, meal_category_id=c.id, position=j, time_of_day=c.default_time) for j, c in enumerate(cats)]
            plan.days.append(day)
    elif layout == "gym_rest":
        for i, (label, dtype) in enumerate((("Gym day", "gym"), ("Rest day", "rest"))):
            day = PlanDay(name=label, position=i, weekdays=[], day_type=dtype)
            day.meals = [PlannedMeal(name=c.name, meal_category_id=c.id, position=j, time_of_day=c.default_time) for j, c in enumerate(cats)]
            plan.days.append(day)
    else:  # daily
        day = PlanDay(name="Every day", position=0, weekdays=[], day_type="any")
        day.meals = [PlannedMeal(name=c.name, meal_category_id=c.id, position=j, time_of_day=c.default_time) for j, c in enumerate(cats)]
        plan.days.append(day)
    has_active = db.scalar(select(DietPlan.id).where(DietPlan.owner_id == owner_id, DietPlan.is_active.is_(True))) is not None
    plan.is_active = not has_active
    db.add(plan)
    db.flush()
    return get_plan(db, owner_id, plan.id)


def update_plan(db: Session, owner_id: int, plan_id: int, fields: dict) -> DietPlan:
    plan = get_plan(db, owner_id, plan_id)
    for k in ("name", "description"):
        if k in fields and fields[k] is not None:
            setattr(plan, k, fields[k])
    if "is_archived" in fields and fields["is_archived"] is not None:
        plan.is_archived = fields["is_archived"]
        if plan.is_archived:
            plan.is_active = False
    db.flush()
    return plan


def activate_plan(db: Session, owner_id: int, plan_id: int, active: bool = True) -> DietPlan:
    plan = get_plan(db, owner_id, plan_id)
    if active and plan.is_archived:
        raise BadRequest("Restore this plan from the archive before making it active.")
    db.execute(update(DietPlan).where(DietPlan.owner_id == owner_id, DietPlan.id != plan_id).values(is_active=False))
    db.flush()
    plan.is_active = active
    db.flush()
    return plan


def _copy_items(items: list) -> list[PlannedMealItem]:
    return [
        PlannedMealItem(food_id=i.food_id, recipe_id=i.recipe_id, quantity=i.quantity, unit=i.unit, serving_unit_id=i.serving_unit_id, grams=i.grams, position=i.position)
        for i in items
    ]


def _copy_day(d: PlanDay, name: str | None = None) -> PlanDay:
    nd = PlanDay(name=name or d.name, position=d.position, weekdays=list(d.weekdays or []), day_type=d.day_type)
    nd.meals = [
        PlannedMeal(name=m.name, meal_category_id=m.meal_category_id, position=m.position, time_of_day=m.time_of_day, items=_copy_items(m.items))
        for m in d.meals
    ]
    return nd


def duplicate_plan(db: Session, owner_id: int, plan_id: int) -> DietPlan:
    src = get_plan(db, owner_id, plan_id)
    plan = DietPlan(owner_id=owner_id, name=f"{src.name} (copy)", description=src.description, is_active=False)
    plan.days = [_copy_day(d) for d in src.days]
    db.add(plan)
    db.flush()
    return get_plan(db, owner_id, plan.id)


def delete_plan(db: Session, owner_id: int, plan_id: int) -> None:
    plan = get_plan(db, owner_id, plan_id)
    db.delete(plan)  # day plans keep their copies (source ids SET NULL)
    db.flush()


# ---------------- days ----------------


def _validate_weekdays(weekdays: list[int] | None) -> list[int]:
    wd = sorted(set(weekdays or []))
    if any(w < 0 or w > 6 for w in wd):
        raise BadRequest("Weekdays must be between 0 (Monday) and 6 (Sunday).")
    return wd


def get_day(db: Session, owner_id: int, day_id: int) -> PlanDay:
    day = db.scalar(select(PlanDay).join(DietPlan).where(PlanDay.id == day_id, DietPlan.owner_id == owner_id))
    if day is None:
        raise NotFound("Plan day")
    return day


def add_day(db: Session, owner_id: int, plan_id: int, data: Any) -> PlanDay:
    plan = get_plan(db, owner_id, plan_id)
    if data.copy_from_day_id:
        src = next((d for d in plan.days if d.id == data.copy_from_day_id), None)
        if src is None:
            raise NotFound("Plan day")
        day = _copy_day(src, data.name)
        day.weekdays = _validate_weekdays(data.weekdays)
        day.day_type = data.day_type or src.day_type
    else:
        day = PlanDay(name=data.name, weekdays=_validate_weekdays(data.weekdays), day_type=data.day_type or "any")
        day.meals = [PlannedMeal(name=c.name, meal_category_id=c.id, position=j, time_of_day=c.default_time) for j, c in enumerate(_default_meals(db, owner_id))]
    day.position = max((d.position for d in plan.days), default=-1) + 1
    plan.days.append(day)
    db.flush()
    return day


def update_day(db: Session, owner_id: int, day_id: int, fields: dict) -> PlanDay:
    day = get_day(db, owner_id, day_id)
    if fields.get("name"):
        day.name = fields["name"]
    if "weekdays" in fields and fields["weekdays"] is not None:
        day.weekdays = _validate_weekdays(fields["weekdays"])
    if fields.get("day_type"):
        if fields["day_type"] not in ("any", "gym", "rest"):
            raise BadRequest("Day type must be any, gym or rest.")
        day.day_type = fields["day_type"]
    db.flush()
    return day


def delete_day(db: Session, owner_id: int, day_id: int) -> None:
    day = get_day(db, owner_id, day_id)
    db.delete(day)
    db.flush()


# ---------------- meals ----------------


def get_meal(db: Session, owner_id: int, meal_id: int) -> PlannedMeal:
    meal = db.scalar(
        select(PlannedMeal)
        .join(PlanDay)
        .join(DietPlan)
        .where(PlannedMeal.id == meal_id, DietPlan.owner_id == owner_id)
        .options(*item_load_options(selectinload(PlannedMeal.items), PlannedMealItem))
    )
    if meal is None:
        raise NotFound("Planned meal")
    return meal


def add_meal(db: Session, owner_id: int, day_id: int, data: Any) -> PlannedMeal:
    day = get_day(db, owner_id, day_id)
    pos = max((m.position for m in day.meals), default=-1) + 1
    meal = PlannedMeal(name=data.name, meal_category_id=data.meal_category_id, time_of_day=data.time_of_day, position=pos)
    day.meals.append(meal)
    db.flush()
    return meal


def update_meal(db: Session, owner_id: int, meal_id: int, fields: dict) -> PlannedMeal:
    meal = get_meal(db, owner_id, meal_id)
    for k in ("name", "meal_category_id", "time_of_day"):
        if k in fields:
            setattr(meal, k, fields[k])
    db.flush()
    return meal


def delete_meal(db: Session, owner_id: int, meal_id: int) -> None:
    meal = get_meal(db, owner_id, meal_id)
    db.delete(meal)
    db.flush()


def reorder_meals(db: Session, owner_id: int, day_id: int, meal_ids: list[int]) -> None:
    day = get_day(db, owner_id, day_id)
    by_id = {m.id: m for m in day.meals}
    if set(meal_ids) != set(by_id):
        raise BadRequest("The new order must include every meal of the day exactly once.")
    for pos, mid in enumerate(meal_ids):
        by_id[mid].position = pos
    db.flush()


def swap_meal_contents(db: Session, owner_id: int, meal_a: int, meal_b: int) -> None:
    """Template-level swap: exchange the items of two meal slots (names and times stay)."""
    a, b = get_meal(db, owner_id, meal_a), get_meal(db, owner_id, meal_b)
    if a.id == b.id:
        raise BadRequest("Choose two different meals.")
    a_items, b_items = list(a.items), list(b.items)
    for it in a_items:
        it.planned_meal_id = b.id
    for it in b_items:
        it.planned_meal_id = a.id
    db.flush()


def load_saved_meal(db: Session, owner_id: int, meal_id: int, saved_meal_id: int, replace: bool) -> PlannedMeal:
    meal = get_meal(db, owner_id, meal_id)
    tpl = get_saved_meal(db, owner_id, saved_meal_id)
    if replace:
        for it in list(meal.items):
            meal.items.remove(it)
    start = max((i.position for i in meal.items), default=-1) + 1
    for k, it in enumerate(tpl.items):
        meal.items.append(
            PlannedMealItem(food_id=it.food_id, recipe_id=it.recipe_id, quantity=it.quantity, unit=it.unit, serving_unit_id=it.serving_unit_id, grams=it.grams, position=start + k)
        )
    db.flush()
    return meal


# ---------------- items ----------------


def get_item(db: Session, owner_id: int, item_id: int) -> PlannedMealItem:
    item = db.scalar(
        select(PlannedMealItem)
        .join(PlannedMeal)
        .join(PlanDay)
        .join(DietPlan)
        .where(PlannedMealItem.id == item_id, DietPlan.owner_id == owner_id)
    )
    if item is None:
        raise NotFound("Planned item")
    return item


def add_item(db: Session, owner_id: int, meal_id: int, data: Any) -> PlannedMealItem:
    meal = get_meal(db, owner_id, meal_id)
    pos = max((i.position for i in meal.items), default=-1) + 1
    item = item_svc.build_item(db, owner_id, PlannedMealItem, data, position=pos)
    meal.items.append(item)
    db.flush()
    return item


def update_item(db: Session, owner_id: int, item_id: int, data: Any) -> PlannedMealItem:
    item = get_item(db, owner_id, item_id)
    new = item_svc.build_item(db, owner_id, PlannedMealItem, data)
    item.food_id, item.recipe_id = new.food_id, new.recipe_id
    item.quantity, item.unit, item.serving_unit_id, item.grams = new.quantity, new.unit, new.serving_unit_id, new.grams
    db.flush()
    return item


def delete_item(db: Session, owner_id: int, item_id: int) -> None:
    item = get_item(db, owner_id, item_id)
    db.delete(item)
    db.flush()



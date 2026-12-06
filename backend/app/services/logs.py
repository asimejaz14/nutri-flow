"""Food journal: the single source of truth for consumption."""
from __future__ import annotations

from datetime import date, time

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import DomainError, not_found
from app.models import DayMeal, FoodLog, MealTemplate
from app.services.daily import _log_item, combine_local, recompute_snapshot
from app.services.foods import item_nutrients, resolve_portion, touch_food_use
from app.services.nutrition import Nutrients


def _build_items(db: Session, user_id: int, items: list[dict]):
    built = []
    for pos, it in enumerate(items):
        est = it.get("estimate")
        if est:
            n = Nutrients(kcal=est["kcal"], protein_g=est.get("protein_g", 0) or 0, carbs_g=est.get("carbs_g", 0) or 0,
                          fat_g=est.get("fat_g", 0) or 0, fiber_g=est.get("fiber_g", 0) or 0, sugar_g=est.get("sugar_g", 0) or 0)
            qty = it.get("quantity") or 1
            built.append(_log_item(pos, est["name"].strip(), None, None, qty, it.get("unit") or "serving", it.get("grams"), n,
                                   is_estimate=True, note=est.get("note") or "User-entered estimate"))
            continue
        grams, n, name, food, recipe = resolve_portion(
            db, user_id, food_id=it.get("food_id"), recipe_id=it.get("recipe_id"), quantity=it["quantity"], unit=it["unit"]
        )
        built.append(_log_item(pos, name, food, recipe, it["quantity"], it["unit"], grams, n))
        if food is not None:
            touch_food_use(db, user_id, food.id, it["quantity"], it["unit"])
    return built


def expand_template(db: Session, user_id: int, template_id: int, factor: float = 1.0) -> list[dict]:
    tpl = db.get(MealTemplate, template_id)
    if tpl is None or tpl.user_id != user_id:
        raise not_found("Saved meal")
    return [{"food_id": i.food_id, "recipe_id": i.recipe_id, "quantity": float(i.quantity) * factor, "unit": i.unit} for i in tpl.items]


def create_log(db: Session, user_id: int, *, d: date, t: time | None, meal_category_id: int | None, title: str | None,
               entry_type: str, note: str | None, items: list[dict], template_id: int | None = None) -> FoodLog:
    if template_id:
        items = expand_template(db, user_id, template_id) + list(items)
    if not items:
        raise DomainError("Add at least one food to log")
    log = FoodLog(user_id=user_id, date=d, logged_at=combine_local(db, user_id, d, t), meal_category_id=meal_category_id,
                  title=title, entry_type=entry_type, note=note)
    log.items = _build_items(db, user_id, items)
    db.add(log)
    db.flush()
    recompute_snapshot(db, user_id, d)
    return log


def get_log(db: Session, user_id: int, log_id: int) -> FoodLog:
    log = db.get(FoodLog, log_id)
    if log is None or log.user_id != user_id:
        raise not_found("Journal entry")
    return log


def update_log(db: Session, user_id: int, log_id: int, data: dict) -> FoodLog:
    log = get_log(db, user_id, log_id)
    old_date = log.date
    for f in ("meal_category_id", "title", "note"):
        if f in data:
            setattr(log, f, data[f])
    if "date" in data or "time" in data:
        log.date = data.get("date") or log.date
        log.logged_at = combine_local(db, user_id, log.date, data.get("time"))
    if data.get("items") is not None:
        if not data["items"]:
            raise DomainError("An entry needs at least one food — delete the entry instead")
        log.items = _build_items(db, user_id, data["items"])
    db.flush()
    recompute_snapshot(db, user_id, log.date)
    if old_date != log.date:
        recompute_snapshot(db, user_id, old_date)
    return log


def delete_log(db: Session, user_id: int, log_id: int) -> None:
    log = get_log(db, user_id, log_id)
    d = log.date
    if log.day_meal_id:
        meal = db.get(DayMeal, log.day_meal_id)
        if meal:
            meal.status = "planned"  # un-eat: the plan item becomes upcoming again
    db.delete(log)
    db.flush()
    recompute_snapshot(db, user_id, d)


def day_logs(db: Session, user_id: int, d: date) -> list[FoodLog]:
    return list(db.scalars(select(FoodLog).where(FoodLog.user_id == user_id, FoodLog.date == d).order_by(FoodLog.logged_at, FoodLog.id)))


__all__ = ["create_log", "update_log", "delete_log", "day_logs", "get_log", "expand_template", "item_nutrients"]

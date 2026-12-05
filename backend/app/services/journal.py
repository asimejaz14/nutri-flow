"""Food journal: every entry stores an immutable nutrition snapshot."""

from __future__ import annotations

import datetime as dt
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.errors import BadRequest, NotFound
from app.models import NUTRIENT_FIELDS, AppUser, FoodLog, FoodLogItem, MealCategory, MealTemplate, MealTemplateItem
from app.services import items as item_svc
from app.services.day import item_load_options
from app.services.nutrition import D, Nutrients, item_nutrients


def _check_category(db: Session, owner_id: int, category_id: int | None) -> None:
    if category_id is None:
        return
    cat = db.get(MealCategory, category_id)
    if cat is None or cat.owner_id != owner_id:
        raise BadRequest("Unknown meal category.")


def build_log_item(db: Session, owner_id: int, data: Any) -> FoodLogItem:
    est = getattr(data, "estimate", None)
    if est is not None:
        n = Nutrients.from_mapping({k: getattr(est, k, 0) or 0 for k in NUTRIENT_FIELDS})
        if any(v < 0 for v in n.values.values()):
            raise BadRequest("Nutrition values can't be negative.")
        if n["fiber_g"] > n["carbs_g"] + Decimal("0.5") or n["sugar_g"] > n["carbs_g"] + Decimal("0.5"):
            raise BadRequest("Fiber and sugar are part of carbohydrate, so they can't exceed carbs.")
        return FoodLogItem(
            food_id=None,
            recipe_id=None,
            name_snapshot=est.name.strip(),
            quantity=D(data.quantity),
            unit_label=data.unit,
            grams=D(est.grams) if est.grams else Decimal(0),
            is_estimate=True,
            extra_nutrients={},
            basis_per_100g=None,
            **n.values,
        )
    food, recipe = item_svc.resolve_ref(db, owner_id, data.food_id, data.recipe_id)
    serving_unit_id = data.serving_unit_id if food else None
    grams = item_svc.resolve_quantity(food, recipe, data.quantity, data.unit, serving_unit_id)
    unit = data.unit
    if food is not None and serving_unit_id is not None:
        unit = next(s.name for s in food.servings if s.id == serving_unit_id)
    n = item_svc.portion_nutrients(food, recipe, D(data.quantity), unit if recipe is None else data.unit, grams)
    return FoodLogItem(
        food_id=food.id if food else None,
        recipe_id=recipe.id if recipe else None,
        name_snapshot=(food or recipe).name,  # type: ignore[union-attr]
        quantity=D(data.quantity),
        unit_label=unit,
        grams=grams,
        extra_nutrients={k: str(v) for k, v in n.extras.items()},
        basis_per_100g=item_svc.basis_snapshot(food, recipe),
        food_version=food.version if food else recipe.version,  # type: ignore[union-attr]
        is_estimate=bool(food and food.confidence == "estimate") or bool(
            recipe and any(i.food.confidence == "estimate" for i in recipe.ingredients)
        ),
        **n.values,
    )


def saved_meal_items(db: Session, owner_id: int, saved_meal_id: int, multiplier: Decimal) -> tuple[MealTemplate, list[FoodLogItem]]:
    tpl = db.scalar(
        select(MealTemplate)
        .where(MealTemplate.id == saved_meal_id, MealTemplate.owner_id == owner_id)
        .options(*item_load_options(selectinload(MealTemplate.items), MealTemplateItem))
    )
    if tpl is None:
        raise NotFound("Saved meal")
    if not tpl.items:
        raise BadRequest("This saved meal has no items.")
    out = []
    m = D(multiplier)
    for it in tpl.items:
        n = item_nutrients(it).scale(m)
        out.append(
            FoodLogItem(
                food_id=it.food_id,
                recipe_id=it.recipe_id,
                name_snapshot=item_svc.item_name(it),
                quantity=D(it.quantity) * m,
                unit_label=it.unit,
                grams=D(it.grams) * m,
                extra_nutrients={k: str(v) for k, v in n.extras.items()},
                basis_per_100g=item_svc.basis_snapshot(it.food, it.recipe),
                food_version=it.food.version if it.food else (it.recipe.version if it.recipe else None),
                is_estimate=bool(it.food and it.food.confidence == "estimate"),
                **n.values,
            )
        )
    return tpl, out


def create_log(db: Session, user: AppUser, data: Any) -> FoodLog:
    _check_category(db, user.id, data.meal_category_id)
    items: list[FoodLogItem] = []
    source = data.source or "manual"
    label = data.meal_label
    if data.saved_meal_id:
        tpl, items = saved_meal_items(db, user.id, data.saved_meal_id, data.multiplier or Decimal(1))
        source = "template"
        label = label or tpl.name
    for it in data.items or []:
        items.append(build_log_item(db, user.id, it))
    if not items:
        raise BadRequest("Add at least one item to log.")
    if source == "manual":
        if all(i.is_estimate and i.food_id is None and i.recipe_id is None for i in items):
            source = "estimate"
        elif len(items) == 1 and items[0].recipe_id is not None:
            source = "recipe"
    log = FoodLog(
        owner_id=user.id,
        log_date=data.log_date,
        logged_time=data.logged_time,
        meal_category_id=data.meal_category_id,
        meal_label=label,
        source=source,
        note=data.note,
        items=items,
    )
    db.add(log)
    db.flush()
    return log


def get_log(db: Session, owner_id: int, log_id: int) -> FoodLog:
    log = db.scalar(select(FoodLog).where(FoodLog.id == log_id).options(selectinload(FoodLog.items)))
    if log is None or log.owner_id != owner_id:
        raise NotFound("Journal entry")
    return log


def update_log(db: Session, user: AppUser, log_id: int, data: Any) -> tuple[FoodLog, dt.date]:
    log = get_log(db, user.id, log_id)
    old_date = log.log_date
    fields = data.model_dump(exclude_unset=True)
    if "meal_category_id" in fields:
        _check_category(db, user.id, fields["meal_category_id"])
    for k in ("log_date", "logged_time", "meal_category_id", "meal_label", "note"):
        if k in fields:
            setattr(log, k, fields[k])
    if log.day_meal_id is not None and "log_date" in fields and fields["log_date"] != old_date:
        log.day_meal_id = None  # a planned meal belongs to its own day
    if data.items is not None:
        new_items: list[FoodLogItem] = []
        keep = {i.id: i for i in log.items}
        for it in data.items:
            if getattr(it, "id", None) and it.id in keep and getattr(it, "keep_snapshot", False):
                new_items.append(keep[it.id])  # unchanged rows keep their original snapshot
            else:
                new_items.append(build_log_item(db, user.id, it))
        if not new_items:
            raise BadRequest("An entry needs at least one item. Delete the entry instead.")
        log.items = new_items
    db.flush()
    return log, old_date


def delete_log(db: Session, owner_id: int, log_id: int) -> dt.date:
    log = get_log(db, owner_id, log_id)
    date = log.log_date
    db.delete(log)
    db.flush()
    return date


def delete_log_item(db: Session, owner_id: int, log_id: int, item_id: int) -> tuple[dt.date, bool]:
    log = get_log(db, owner_id, log_id)
    item = next((i for i in log.items if i.id == item_id), None)
    if item is None:
        raise NotFound("Journal item")
    date = log.log_date
    if len(log.items) == 1:
        db.delete(log)
        db.flush()
        return date, True
    log.items.remove(item)
    db.flush()
    return date, False

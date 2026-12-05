"""Recipes and saved meals."""

from __future__ import annotations

import datetime as dt
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.errors import BadRequest, NotFound
from app.models import (
    DayMealItem,
    FoodLog,
    MealCategory,
    MealTemplate,
    MealTemplateItem,
    PlannedMealItem,
    Recipe,
    RecipeIngredient,
)
from app.services import foods as food_svc
from app.services import items as item_svc
from app.services.day import item_load_options
from app.services.nutrition import D


def list_recipes(db: Session, owner_id: int, q: str | None = None, include_archived: bool = False) -> list[Recipe]:
    stmt = select(Recipe).where(Recipe.owner_id == owner_id, Recipe.deleted_at.is_(None)).options(*item_svc.RECIPE_LOAD)
    if not include_archived:
        stmt = stmt.where(Recipe.is_archived.is_(False))
    if q:
        stmt = stmt.where(func.lower(Recipe.name).like(f"%{q.strip().lower()}%"))
    return list(db.scalars(stmt.order_by(Recipe.updated_at.desc())))


def _ingredients(db: Session, owner_id: int, rows: list[Any]) -> list[RecipeIngredient]:
    out = []
    for pos, r in enumerate(rows):
        if r.recipe_id is not None:
            raise BadRequest("Recipe ingredients must be foods. Add the other recipe's ingredients directly.")
        food = food_svc.get_food(db, owner_id, r.food_id)
        sid = r.serving_unit_id
        grams = item_svc.resolve_quantity(food, None, r.quantity, r.unit, sid)
        unit = next((s.name for s in food.servings if s.id == sid), r.unit) if sid else r.unit
        ing = RecipeIngredient(food_id=food.id, quantity=D(r.quantity), unit=unit, serving_unit_id=sid, grams=grams, position=pos, note=getattr(r, "note", None))
        ing.food = food
        out.append(ing)
    return out


def save_recipe(db: Session, owner_id: int, data: Any, recipe_id: int | None = None) -> Recipe:
    if recipe_id is None:
        recipe = Recipe(owner_id=owner_id, version=1)
        db.add(recipe)
    else:
        recipe = item_svc.get_recipe(db, owner_id, recipe_id)
        recipe.version += 1
    recipe.name = data.name.strip()
    recipe.description = data.description
    recipe.instructions = data.instructions
    recipe.servings = D(data.servings)
    recipe.cooked_weight_g = D(data.cooked_weight_g) if data.cooked_weight_g else None
    if data.ingredients is not None:
        recipe.ingredients = _ingredients(db, owner_id, data.ingredients)
    db.flush()
    db.expire(recipe)
    return item_svc.get_recipe(db, owner_id, recipe.id)


def duplicate_recipe(db: Session, owner_id: int, recipe_id: int) -> Recipe:
    src = item_svc.get_recipe(db, owner_id, recipe_id)
    copy = Recipe(
        owner_id=owner_id,
        version=1,
        name=f"{src.name} (copy)",
        description=src.description,
        instructions=src.instructions,
        servings=src.servings,
        cooked_weight_g=src.cooked_weight_g,
        ingredients=[
            RecipeIngredient(food_id=i.food_id, quantity=i.quantity, unit=i.unit, serving_unit_id=i.serving_unit_id, grams=i.grams, position=i.position, note=i.note)
            for i in src.ingredients
        ],
    )
    db.add(copy)
    db.flush()
    return item_svc.get_recipe(db, owner_id, copy.id)


def recipe_usage(db: Session, recipe_id: int) -> dict[str, int]:
    return {
        "plans": db.scalar(select(func.count()).where(PlannedMealItem.recipe_id == recipe_id)) or 0,
        "saved_meals": db.scalar(select(func.count()).where(MealTemplateItem.recipe_id == recipe_id)) or 0,
        "day_plans": db.scalar(select(func.count()).where(DayMealItem.recipe_id == recipe_id)) or 0,
    }


def delete_recipe(db: Session, owner_id: int, recipe_id: int) -> None:
    recipe = item_svc.get_recipe(db, owner_id, recipe_id)
    recipe.deleted_at = dt.datetime.now(dt.UTC)
    db.flush()


def set_recipe_archived(db: Session, owner_id: int, recipe_id: int, archived: bool) -> Recipe:
    recipe = item_svc.get_recipe(db, owner_id, recipe_id)
    recipe.is_archived = archived
    db.flush()
    return recipe


# --------------------------------------------------------------------------------------
# Saved meals (meal templates)
# --------------------------------------------------------------------------------------


def _saved_meal_query(owner_id: int):
    return (
        select(MealTemplate)
        .where(MealTemplate.owner_id == owner_id)
        .options(*item_load_options(selectinload(MealTemplate.items), MealTemplateItem))
    )


def list_saved_meals(db: Session, owner_id: int, include_archived: bool = False) -> list[MealTemplate]:
    stmt = _saved_meal_query(owner_id)
    if not include_archived:
        stmt = stmt.where(MealTemplate.is_archived.is_(False))
    return list(db.scalars(stmt.order_by(MealTemplate.updated_at.desc())))


def get_saved_meal(db: Session, owner_id: int, meal_id: int) -> MealTemplate:
    tpl = db.scalar(_saved_meal_query(owner_id).where(MealTemplate.id == meal_id))
    if tpl is None:
        raise NotFound("Saved meal")
    return tpl


def serialize_saved_meal(tpl: MealTemplate) -> dict:
    items, total = item_svc.serialize_items(list(tpl.items))
    return {
        "id": tpl.id,
        "name": tpl.name,
        "description": tpl.description,
        "meal_category_id": tpl.meal_category_id,
        "is_archived": tpl.is_archived,
        "items": items,
        "totals": dict(total.values),
        "updated_at": tpl.updated_at,
    }


def save_saved_meal(db: Session, owner_id: int, data: Any, meal_id: int | None = None) -> MealTemplate:
    if data.meal_category_id is not None:
        cat = db.get(MealCategory, data.meal_category_id)
        if cat is None or cat.owner_id != owner_id:
            raise BadRequest("Unknown meal category.")
    if meal_id is None:
        tpl = MealTemplate(owner_id=owner_id)
        db.add(tpl)
    else:
        tpl = get_saved_meal(db, owner_id, meal_id)
    tpl.name = data.name.strip()
    tpl.description = data.description
    tpl.meal_category_id = data.meal_category_id
    if data.items is not None:
        tpl.items = [item_svc.build_item(db, owner_id, MealTemplateItem, it, position=pos) for pos, it in enumerate(data.items)]
    db.flush()
    db.expire(tpl)
    return get_saved_meal(db, owner_id, tpl.id)


def saved_meal_from_log(db: Session, owner_id: int, log_id: int, name: str) -> MealTemplate:
    log = db.scalar(select(FoodLog).where(FoodLog.id == log_id, FoodLog.owner_id == owner_id).options(selectinload(FoodLog.items)))
    if log is None:
        raise NotFound("Journal entry")
    tpl = MealTemplate(owner_id=owner_id, name=name.strip(), meal_category_id=log.meal_category_id)
    pos = 0
    skipped = 0
    for it in log.items:
        if it.food_id is None and it.recipe_id is None:
            skipped += 1
            continue
        tpl.items.append(
            MealTemplateItem(food_id=it.food_id, recipe_id=it.recipe_id, quantity=it.quantity, unit=it.unit_label, grams=it.grams, position=pos)
        )
        pos += 1
    if not tpl.items:
        raise BadRequest("This entry only contains estimates. Save those as custom foods first.")
    db.add(tpl)
    db.flush()
    return get_saved_meal(db, owner_id, tpl.id)

"""Shared handling for items that reference a food XOR a recipe with quantity + unit."""

from __future__ import annotations

from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.errors import BadRequest, NotFound
from app.models import Food, Recipe, RecipeIngredient
from app.services import foods as food_svc
from app.services.nutrition import (
    D,
    Nutrients,
    RecipeNutrition,
    UnitConversionError,
    available_units,
    food_nutrients,
    food_per_100g,
    item_nutrients,
    recipe_nutrition,
    recipe_portion_nutrients,
    resolve_item_grams,
)

RECIPE_LOAD = (
    selectinload(Recipe.ingredients).selectinload(RecipeIngredient.food).selectinload(Food.nutrients),
    selectinload(Recipe.ingredients).selectinload(RecipeIngredient.food).selectinload(Food.servings),
)


def get_recipe(db: Session, owner_id: int, recipe_id: int, *, allow_deleted: bool = False) -> Recipe:
    recipe = db.scalar(select(Recipe).where(Recipe.id == recipe_id).options(*RECIPE_LOAD))
    if recipe is None or recipe.owner_id != owner_id or (recipe.deleted_at is not None and not allow_deleted):
        raise NotFound("Recipe")
    return recipe


def resolve_ref(db: Session, owner_id: int, food_id: int | None, recipe_id: int | None) -> tuple[Food | None, Recipe | None]:
    if (food_id is None) == (recipe_id is None):
        raise BadRequest("Choose either a food or a recipe.")
    if food_id is not None:
        return food_svc.get_food(db, owner_id, food_id), None
    return None, get_recipe(db, owner_id, recipe_id)  # type: ignore[arg-type]


def resolve_quantity(food: Food | None, recipe: Recipe | None, quantity: Decimal, unit: str, serving_unit_id: int | None) -> Decimal:
    try:
        return resolve_item_grams(food, recipe, D(quantity), unit, serving_unit_id)
    except UnitConversionError as exc:
        raise BadRequest(str(exc)) from exc


def build_item(db: Session, owner_id: int, model: type, data: Any, **extra: Any):
    """Validate an ItemIn and return an unsaved model instance of `model`."""
    food, recipe = resolve_ref(db, owner_id, data.food_id, data.recipe_id)
    serving_unit_id = data.serving_unit_id if food is not None else None
    grams = resolve_quantity(food, recipe, data.quantity, data.unit, serving_unit_id)
    unit = data.unit
    if food is not None and serving_unit_id is not None:
        s = next(s for s in food.servings if s.id == serving_unit_id)
        unit = s.name
    obj = model(
        food_id=food.id if food else None,
        recipe_id=recipe.id if recipe else None,
        quantity=D(data.quantity),
        unit=unit,
        serving_unit_id=serving_unit_id,
        grams=grams,
        **extra,
    )
    obj.food = food
    obj.recipe = recipe
    return obj


def nutrients_dict(n: Nutrients) -> dict[str, Decimal]:
    return dict(n.values)


def item_name(item: Any) -> str:
    if getattr(item, "food", None) is not None:
        return item.food.name
    if getattr(item, "recipe", None) is not None:
        return item.recipe.name
    return "Unknown item"


def serialize_item(item: Any, cache: dict[int, RecipeNutrition] | None = None) -> dict[str, Any]:
    n = item_nutrients(item, cache)
    food = getattr(item, "food", None)
    out = {
        "id": item.id,
        "position": item.position,
        "food_id": item.food_id,
        "recipe_id": item.recipe_id,
        "name": item_name(item),
        "kind": "food" if item.food_id else "recipe",
        "quantity": D(item.quantity),
        "unit": item.unit,
        "serving_unit_id": item.serving_unit_id,
        "grams": D(item.grams),
        "nutrients": nutrients_dict(n),
        "confidence": food.confidence if food is not None else "calculated",
        "deleted": bool((food and food.deleted_at) or (item.recipe and item.recipe.deleted_at)),
    }
    if hasattr(item, "change_type"):
        out["change_type"] = item.change_type
        out["original"] = item.original
    return out


def serialize_items(items: list[Any]) -> tuple[list[dict], Nutrients]:
    cache: dict[int, RecipeNutrition] = {}
    out = []
    total = Nutrients.zero()
    for it in items:
        data = serialize_item(it, cache)
        out.append(data)
        total = total + Nutrients.from_mapping(data["nutrients"])
    return out, total


# --------------------------------------------------------------------------------------
# Food / recipe serializers
# --------------------------------------------------------------------------------------


def serialize_food(food: Food, favorites: set[int] | None = None, last_portion: tuple | None = None, detail: bool = False) -> dict:
    out = {
        "id": food.id,
        "name": food.name,
        "brand": food.brand,
        "category_id": food.category_id,
        "category": food.category.name if food.category else None,
        "preparation": food.preparation,
        "nutrition_basis": food.nutrition_basis,
        "per_100g": {k: D(getattr(food, k)) for k in ("energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g")},
        "confidence": food.confidence,
        "is_system": food.owner_id is None,
        "is_archived": food.is_archived,
        "is_favorite": bool(favorites and food.id in favorites),
        "derived_from_id": food.derived_from_id,
        "aliases": [a.alias for a in food.aliases],
        "servings": [
            {"id": s.id, "name": s.name, "grams": D(s.grams), "is_default": s.is_default} for s in food.servings
        ],
        "density_g_per_ml": D(food.density_g_per_ml) if food.density_g_per_ml is not None else None,
        "version": food.version,
    }
    if last_portion:
        out["last_portion"] = {"quantity": last_portion[0], "unit": last_portion[1]}
    if detail:
        out.update(
            {
                "description": food.description,
                "source": (
                    {"key": food.source.key, "name": food.source.name, "citation": food.source.citation, "url": food.source.url, "notes": food.source.notes}
                    if food.source
                    else None
                ),
                "source_note": food.source_note,
                "extras": {n.nutrient_code: D(n.amount_per_100g) for n in food.nutrients},
                "units": available_units(food),
                "updated_at": food.updated_at,
            }
        )
    return out


def serialize_recipe(recipe: Recipe, detail: bool = True) -> dict:
    rn = recipe_nutrition(recipe)
    out = {
        "id": recipe.id,
        "name": recipe.name,
        "description": recipe.description,
        "servings": D(recipe.servings),
        "cooked_weight_g": D(recipe.cooked_weight_g) if recipe.cooked_weight_g is not None else None,
        "ingredient_weight_g": rn.ingredient_weight_g,
        "final_weight_g": rn.final_weight_g,
        "serving_weight_g": rn.serving_weight_g,
        "total": nutrients_dict(rn.total),
        "per_serving": nutrients_dict(rn.per_serving),
        "per_100g": nutrients_dict(rn.per_100g),
        "is_archived": recipe.is_archived,
        "ingredient_count": len(recipe.ingredients),
        "has_estimates": any(i.food.confidence == "estimate" for i in recipe.ingredients),
        "updated_at": recipe.updated_at,
        "version": recipe.version,
    }
    if detail:
        out["instructions"] = recipe.instructions
        out["ingredients"] = [
            {
                "id": i.id,
                "position": i.position,
                "food_id": i.food_id,
                "name": i.food.name,
                "quantity": D(i.quantity),
                "unit": i.unit,
                "serving_unit_id": i.serving_unit_id,
                "grams": D(i.grams),
                "note": i.note,
                "nutrients": nutrients_dict(food_nutrients(i.food, D(i.grams))),
                "confidence": i.food.confidence,
                "deleted": i.food.deleted_at is not None,
            }
            for i in recipe.ingredients
        ]
    return out


def portion_nutrients(food: Food | None, recipe: Recipe | None, quantity: Decimal, unit: str, grams: Decimal) -> Nutrients:
    if food is not None:
        return food_nutrients(food, grams)
    assert recipe is not None
    return recipe_portion_nutrients(recipe, quantity, unit)


def basis_snapshot(food: Food | None, recipe: Recipe | None) -> dict:
    if food is not None:
        per = food_per_100g(food)
        return {"kind": "food", "per_100g": per.to_json(), "extras": {k: str(v) for k, v in per.extras.items()}}
    assert recipe is not None
    rn = recipe_nutrition(recipe)
    return {
        "kind": "recipe",
        "per_100g": rn.per_100g.to_json(),
        "per_serving": rn.per_serving.to_json(),
        "servings": str(rn.servings),
        "final_weight_g": str(rn.final_weight_g),
    }

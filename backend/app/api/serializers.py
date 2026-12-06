"""Plain-dict serializers (floats unrounded; the UI rounds for display)."""
from __future__ import annotations

from app.models import DayMeal, DayMealItem, Food, FoodLog, MealTemplate, NutritionTargetSet, Recipe
from app.services.foods import food_per100, item_nutrients, recipe_prof
from app.services.nutrition import Nutrients
from app.services.units import ServingDef, available_units


def nut(n: Nutrients | None, extra: bool = False) -> dict | None:
    if n is None:
        return None
    return n.as_dict(with_extra=extra)


def food_brief(f: Food, favorite: bool = False) -> dict:
    return {
        "id": f.id, "name": f.name, "brand": f.brand, "category_id": f.category_id,
        "category": f.category.name if f.category else None, "preparation": f.preparation,
        "nutrient_basis": f.nutrient_basis, "per100": nut(food_per100(f)), "data_quality": f.data_quality,
        "confidence": f.confidence, "is_system": f.user_id is None, "is_archived": f.is_archived,
        "is_override": f.overrides_food_id is not None, "favorite": favorite, "default_unit": f.default_unit or "g",
        "units": available_units([ServingDef(s.name, float(s.grams)) for s in f.servings],
                                 float(f.density_g_per_ml) if f.density_g_per_ml else None),
        "servings": [{"name": s.name, "label": s.label, "grams": float(s.grams)} for s in f.servings],
        "density_g_per_ml": float(f.density_g_per_ml) if f.density_g_per_ml else None,
    }


def food_full(f: Food, favorite: bool = False) -> dict:
    d = food_brief(f, favorite)
    d.update({
        "description": f.description,
        "aliases": [a.alias for a in f.aliases], "per100": nut(food_per100(f), extra=True),
        "source": {"code": f.source.code, "name": f.source.name, "citation": f.source.citation, "url": f.source.url}
        if f.source else None,
        "source_ref": f.source_ref, "overrides_food_id": f.overrides_food_id, "duplicated_from_id": f.duplicated_from_id,
        "seed_key": f.seed_key, "updated_at": f.updated_at.isoformat() if f.updated_at else None,
    })
    return d


def totals_of(obj) -> dict:
    return {k: float(getattr(obj, k) or 0) for k in ("kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g")}


def item_out(it) -> dict:
    n = item_nutrients(it)
    return {
        "id": it.id, "food_id": it.food_id, "recipe_id": it.recipe_id,
        "name": it.food.name if it.food else (it.recipe.name if it.recipe else "Removed item"),
        "kind": "food" if it.food_id else "recipe", "quantity": float(it.quantity), "unit": it.unit,
        "grams": float(it.grams) if it.grams is not None else None, "position": it.position, "nutrients": nut(n),
        "data_quality": it.food.data_quality if it.food else "user",
        "category": (it.food.category.name if it.food and it.food.category else None),
        "units": food_brief(it.food)["units"] if it.food else ["serving"] + (["g"] if it.recipe and (it.recipe.cooked_weight_g or it.recipe.raw_weight_g) else []),
    }


def recipe_out(r: Recipe, full: bool = True) -> dict:
    prof = recipe_prof(r)
    d = {
        "id": r.id, "name": r.name, "description": r.description, "servings": float(r.servings),
        "cooked_weight_g": float(r.cooked_weight_g) if r.cooked_weight_g else None, "raw_weight_g": float(r.raw_weight_g),
        "totals": totals_of(r), "per_serving": nut(prof.per_serving), "per100": nut(prof.per100),
        "serving_weight_g": prof.serving_weight_g, "is_archived": r.is_archived, "ingredient_count": len(r.ingredients),
        "updated_at": r.updated_at.isoformat() if r.updated_at else None,
    }
    if full:
        d["instructions"] = r.instructions
        d["ingredients"] = [
            {"id": i.id, "food_id": i.food_id, "name": i.food.name, "quantity": float(i.quantity), "unit": i.unit,
             "grams": float(i.grams), "note": i.note, "nutrients": nut(food_per100(i.food).scale(float(i.grams) / 100)),
             "units": food_brief(i.food)["units"], "data_quality": i.food.data_quality}
            for i in r.ingredients
        ]
    return d


def template_out(t: MealTemplate) -> dict:
    return {"id": t.id, "name": t.name, "description": t.description, "meal_category_id": t.meal_category_id,
            "is_archived": t.is_archived, "totals": totals_of(t), "items": [item_out(i) for i in t.items]}


def day_item_out(it: DayMealItem) -> dict:
    d = item_out(it)
    d.update({"change_type": it.change_type, "original": None})
    if it.change_type != "original" and (it.original_food_id or it.original_recipe_id):
        d["original"] = {"name": it.original_name, "quantity": float(it.original_quantity) if it.original_quantity else None,
                         "unit": it.original_unit, "food_id": it.original_food_id, "recipe_id": it.original_recipe_id}
    return d


def day_meal_out(m: DayMeal, log: FoodLog | None = None) -> dict:
    items = [day_item_out(i) for i in m.items]
    planned = Nutrients()
    for i in items:
        planned = planned + Nutrients(**i["nutrients"])
    return {
        "id": m.id, "name": m.name, "meal_category_id": m.meal_category_id,
        "scheduled_time": m.scheduled_time.strftime("%H:%M") if m.scheduled_time else None, "status": m.status,
        "is_modified": m.is_modified, "from_plan": m.source_planned_meal_id is not None, "items": items,
        "planned_totals": nut(planned), "log_id": log.id if log else None,
        "eaten_totals": nut(log_totals(log)) if log else None,
    }


def log_totals(log: FoodLog) -> Nutrients:
    acc = Nutrients()
    for i in log.items:
        acc = acc + Nutrients(float(i.kcal), float(i.protein_g), float(i.carbs_g), float(i.fat_g), float(i.fiber_g), float(i.sugar_g))
    return acc


def log_out(log: FoodLog) -> dict:
    return {
        "id": log.id, "date": log.date.isoformat(), "logged_at": log.logged_at.isoformat(), "meal_category_id": log.meal_category_id,
        "meal_category": log.meal_category.name if log.meal_category else None, "day_meal_id": log.day_meal_id,
        "title": log.title, "entry_type": log.entry_type, "note": log.note, "totals": nut(log_totals(log)),
        "has_estimates": any(i.is_estimate for i in log.items),
        "items": [
            {"id": i.id, "food_id": i.food_id, "recipe_id": i.recipe_id, "name": i.name_snapshot, "quantity": float(i.quantity),
             "unit": i.unit, "grams": float(i.grams) if i.grams is not None else None, "is_estimate": i.is_estimate,
             "estimate_note": i.estimate_note, "nutrients": totals_of(i), "extra": i.extra or {}}
            for i in log.items
        ],
    }


def target_out(t: NutritionTargetSet | None) -> dict | None:
    if t is None:
        return None
    return {"id": t.id, "day_type": t.day_type, "effective_from": t.effective_from.isoformat(), "kcal": float(t.kcal),
            "protein_g": float(t.protein_g), "carbs_g": float(t.carbs_g), "fat_g": float(t.fat_g), "fiber_g": float(t.fiber_g),
            "source": t.source, "created_at": t.created_at.isoformat() if t.created_at else None}

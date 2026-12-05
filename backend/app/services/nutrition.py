"""Core nutrition engine.

Rules (spec §13):
* consumed nutrient = grams × nutrient_per_100g ÷ 100
* Mass units always convert. Volume units convert only through a food-specific
  serving definition or a configured density. 1 ml is never assumed to be 1 g.
* Recipes: totals = Σ ingredients; per serving = totals ÷ servings;
  per 100 g = totals × 100 ÷ (cooked weight or Σ ingredient grams).
* All maths uses Decimal at full precision. Rounding is a presentation concern.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from typing import Any

from app.models import NUTRIENT_FIELDS, Food, Recipe

ZERO = Decimal(0)
HUNDRED = Decimal(100)

MASS_UNITS: dict[str, Decimal] = {
    "mg": Decimal("0.001"),
    "g": Decimal(1),
    "kg": Decimal(1000),
    "oz": Decimal("28.349523125"),
    "lb": Decimal("453.59237"),
}
VOLUME_UNITS_ML: dict[str, Decimal] = {
    "ml": Decimal(1),
    "l": Decimal(1000),
    "tsp": Decimal("4.92892159375"),
    "tbsp": Decimal("14.78676478125"),
    "cup": Decimal(240),
    "fl_oz": Decimal("29.5735295625"),
}
UNIT_SYNONYMS: dict[str, str] = {
    "gram": "g", "grams": "g", "gm": "g", "gms": "g", "gr": "g",
    "kilogram": "kg", "kilograms": "kg", "kgs": "kg",
    "milligram": "mg", "milligrams": "mg",
    "ounce": "oz", "ounces": "oz",
    "pound": "lb", "pounds": "lb", "lbs": "lb",
    "milliliter": "ml", "milliliters": "ml", "millilitre": "ml", "millilitres": "ml", "mls": "ml",
    "liter": "l", "liters": "l", "litre": "l", "litres": "l", "ltr": "l",
    "teaspoon": "tsp", "teaspoons": "tsp", "tsps": "tsp",
    "tablespoon": "tbsp", "tablespoons": "tbsp", "tbsps": "tbsp", "tbs": "tbsp",
    "cups": "cup",
    "floz": "fl_oz", "fl oz": "fl_oz",
}
SERVING_WORDS = {"serving", "servings", "portion", "portions"}


class UnitConversionError(ValueError):
    """Raised when a quantity cannot be converted to grams for a given food."""


def D(value: Any) -> Decimal:
    if isinstance(value, Decimal):
        return value
    if value is None:
        return ZERO
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError) as exc:  # pragma: no cover - defensive
        raise ValueError(f"Not a number: {value!r}") from exc


def normalize_unit(unit: str) -> str:
    u = unit.strip().lower()
    return UNIT_SYNONYMS.get(u, u)


def singular(word: str) -> str:
    w = word.strip().lower()
    if w.endswith("ies") and len(w) > 4:
        return w[:-3] + "y"
    if w.endswith("es") and w[:-2].endswith(("ch", "sh", "s", "x")):
        return w[:-2]
    if w.endswith("s") and not w.endswith("ss") and len(w) > 2:
        return w[:-1]
    return w


@dataclass
class Nutrients:
    values: dict[str, Decimal] = field(default_factory=lambda: {k: ZERO for k in NUTRIENT_FIELDS})
    extras: dict[str, Decimal] = field(default_factory=dict)

    @classmethod
    def zero(cls) -> Nutrients:
        return cls()

    @classmethod
    def from_mapping(cls, data: Mapping[str, Any], extras: Mapping[str, Any] | None = None) -> Nutrients:
        return cls(
            values={k: D(data.get(k)) for k in NUTRIENT_FIELDS},
            extras={k: D(v) for k, v in (extras or {}).items()},
        )

    def __getitem__(self, key: str) -> Decimal:
        return self.values[key]

    def __add__(self, other: Nutrients) -> Nutrients:
        extras = dict(self.extras)
        for k, v in other.extras.items():
            extras[k] = extras.get(k, ZERO) + v
        return Nutrients({k: self.values[k] + other.values[k] for k in NUTRIENT_FIELDS}, extras)

    def __sub__(self, other: Nutrients) -> Nutrients:
        extras = dict(self.extras)
        for k, v in other.extras.items():
            extras[k] = extras.get(k, ZERO) - v
        return Nutrients({k: self.values[k] - other.values[k] for k in NUTRIENT_FIELDS}, extras)

    def scale(self, factor: Decimal) -> Nutrients:
        f = D(factor)
        return Nutrients({k: v * f for k, v in self.values.items()}, {k: v * f for k, v in self.extras.items()})

    def to_dict(self, include_extras: bool = False) -> dict[str, Decimal]:
        out = dict(self.values)
        if include_extras:
            out["extras"] = dict(self.extras)  # type: ignore[assignment]
        return out

    def to_json(self) -> dict[str, str]:
        """JSON-safe representation (strings keep full precision)."""
        return {k: str(v) for k, v in self.values.items()}


def sum_nutrients(items: Iterable[Nutrients]) -> Nutrients:
    total = Nutrients.zero()
    for n in items:
        total = total + n
    return total


# --------------------------------------------------------------------------------------
# Foods
# --------------------------------------------------------------------------------------


def food_per_100g(food: Food) -> Nutrients:
    return Nutrients(
        {k: D(getattr(food, k)) for k in NUTRIENT_FIELDS},
        {n.nutrient_code: D(n.amount_per_100g) for n in food.nutrients},
    )


def nutrients_for_grams(per_100g: Nutrients, grams: Decimal) -> Nutrients:
    return per_100g.scale(D(grams) / HUNDRED)


def food_nutrients(food: Food, grams: Decimal) -> Nutrients:
    return nutrients_for_grams(food_per_100g(food), grams)


def find_serving(food: Food, unit: str | None = None, serving_unit_id: int | None = None):
    if serving_unit_id is not None:
        for s in food.servings:
            if s.id == serving_unit_id:
                return s
        raise UnitConversionError(f"Serving unit {serving_unit_id} does not belong to '{food.name}'.")
    if unit is None:
        return None
    target = unit.strip().lower()
    targets = {target, singular(target), normalize_unit(target)}
    for s in food.servings:
        name = s.name.strip().lower()
        if name in targets or singular(name) in targets:
            return s
    return None


def food_grams(food: Food, quantity: Decimal, unit: str, serving_unit_id: int | None = None) -> Decimal:
    """Resolve a quantity of a food into grams."""
    q = D(quantity)
    if q <= 0:
        raise UnitConversionError("Quantity must be greater than zero.")

    serving = find_serving(food, unit, serving_unit_id)
    if serving is not None:
        return q * D(serving.grams)

    u = normalize_unit(unit)
    if u in MASS_UNITS:
        return q * MASS_UNITS[u]
    if u in VOLUME_UNITS_ML:
        if food.density_g_per_ml is None:
            raise UnitConversionError(
                f"'{food.name}' has no volume conversion. Add a density or a '{unit}' serving to use volume units."
            )
        return q * VOLUME_UNITS_ML[u] * D(food.density_g_per_ml)
    if u in SERVING_WORDS:
        default = next((s for s in food.servings if s.is_default), None)
        if default is not None:
            return q * D(default.grams)
    raise UnitConversionError(f"Unit '{unit}' is not configured for '{food.name}'.")


def available_units(food: Food) -> list[dict[str, Any]]:
    """Units a user can pick for a food, with grams per unit (None = universal mass unit)."""
    units: list[dict[str, Any]] = []
    for s in food.servings:
        units.append({"unit": s.name, "serving_unit_id": s.id, "grams": D(s.grams), "kind": "serving", "is_default": s.is_default})
    names = {u["unit"].lower() for u in units}
    for u in ("g", "kg", "oz", "lb"):
        units.append({"unit": u, "serving_unit_id": None, "grams": MASS_UNITS[u], "kind": "mass", "is_default": False})
    if food.density_g_per_ml is not None:
        for u in ("ml", "l", "tsp", "tbsp", "cup", "fl_oz"):
            if u in names:
                continue
            units.append(
                {
                    "unit": u,
                    "serving_unit_id": None,
                    "grams": VOLUME_UNITS_ML[u] * D(food.density_g_per_ml),
                    "kind": "volume",
                    "is_default": False,
                }
            )
    return units


# --------------------------------------------------------------------------------------
# Recipes
# --------------------------------------------------------------------------------------


@dataclass
class RecipeNutrition:
    total: Nutrients
    ingredient_weight_g: Decimal
    final_weight_g: Decimal
    servings: Decimal

    @property
    def per_serving(self) -> Nutrients:
        return self.total.scale(Decimal(1) / self.servings)

    @property
    def per_100g(self) -> Nutrients:
        if self.final_weight_g <= 0:
            return Nutrients.zero()
        return self.total.scale(HUNDRED / self.final_weight_g)

    @property
    def serving_weight_g(self) -> Decimal:
        return self.final_weight_g / self.servings


def recipe_nutrition(recipe: Recipe) -> RecipeNutrition:
    total = Nutrients.zero()
    weight = ZERO
    for ing in recipe.ingredients:
        grams = D(ing.grams)
        weight += grams
        total = total + food_nutrients(ing.food, grams)
    final = D(recipe.cooked_weight_g) if recipe.cooked_weight_g else weight
    servings = D(recipe.servings) if recipe.servings and D(recipe.servings) > 0 else Decimal(1)
    return RecipeNutrition(total=total, ingredient_weight_g=weight, final_weight_g=final, servings=servings)


def is_serving_unit(unit: str) -> bool:
    return unit.strip().lower() in SERVING_WORDS


def recipe_grams(recipe: Recipe, quantity: Decimal, unit: str, rn: RecipeNutrition | None = None) -> Decimal:
    rn = rn or recipe_nutrition(recipe)
    q = D(quantity)
    if q <= 0:
        raise UnitConversionError("Quantity must be greater than zero.")
    if is_serving_unit(unit):
        return q * rn.serving_weight_g
    u = normalize_unit(unit)
    if u in MASS_UNITS:
        return q * MASS_UNITS[u]
    raise UnitConversionError(f"Recipes can be measured in servings or by weight, not '{unit}'.")


def recipe_portion_nutrients(recipe: Recipe, quantity: Decimal, unit: str, rn: RecipeNutrition | None = None) -> Nutrients:
    rn = rn or recipe_nutrition(recipe)
    if is_serving_unit(unit):
        return rn.total.scale(D(quantity) / rn.servings)
    grams = recipe_grams(recipe, quantity, unit, rn)
    return rn.per_100g.scale(grams / HUNDRED)


# --------------------------------------------------------------------------------------
# Generic item (food XOR recipe + quantity + unit) used by plans, saved meals, day plans
# --------------------------------------------------------------------------------------


def item_nutrients(item: Any, cache: dict[int, RecipeNutrition] | None = None) -> Nutrients:
    """Live nutrition for an item row that has food/recipe, quantity, unit, grams."""
    if getattr(item, "food_id", None) is not None and item.food is not None:
        return food_nutrients(item.food, D(item.grams))
    if getattr(item, "recipe_id", None) is not None and item.recipe is not None:
        rn = None
        if cache is not None:
            rn = cache.get(item.recipe_id)
            if rn is None:
                rn = cache[item.recipe_id] = recipe_nutrition(item.recipe)
        return recipe_portion_nutrients(item.recipe, D(item.quantity), item.unit, rn)
    return Nutrients.zero()


def resolve_item_grams(food: Food | None, recipe: Recipe | None, quantity: Decimal, unit: str, serving_unit_id: int | None = None) -> Decimal:
    if food is not None:
        return food_grams(food, quantity, unit, serving_unit_id)
    if recipe is not None:
        return recipe_grams(recipe, quantity, unit)
    raise UnitConversionError("An item needs a food or a recipe.")


# --------------------------------------------------------------------------------------
# Energy helpers
# --------------------------------------------------------------------------------------


def atwater_energy(protein_g: Decimal, carbs_g: Decimal, fat_g: Decimal, fiber_g: Decimal = ZERO) -> Decimal:
    """Approximate energy from macros. Carbohydrate is treated as total carbohydrate including fiber;
    fiber is credited at ~2 kcal/g instead of 4."""
    p, c, f, fi = D(protein_g), D(carbs_g), D(fat_g), D(fiber_g)
    return 4 * p + 4 * (c - fi) + 2 * fi + 9 * f


def macro_energy_shares(n: Nutrients) -> dict[str, Decimal]:
    p = n["protein_g"] * 4
    c = n["carbs_g"] * 4
    f = n["fat_g"] * 9
    total = p + c + f
    if total <= 0:
        return {"protein": ZERO, "carbs": ZERO, "fat": ZERO}
    return {"protein": p / total, "carbs": c / total, "fat": f / total}

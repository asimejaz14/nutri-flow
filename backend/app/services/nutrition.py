"""Pure nutrition maths. No DB access; everything is float64 and unrounded."""
from __future__ import annotations

from dataclasses import dataclass, field, fields

from app.core.errors import DomainError
from app.services.units import ServingDef, normalize_unit, to_grams


@dataclass
class Nutrients:
    kcal: float = 0.0
    protein_g: float = 0.0
    carbs_g: float = 0.0
    fat_g: float = 0.0
    fiber_g: float = 0.0
    sugar_g: float = 0.0
    extra: dict[str, float] = field(default_factory=dict)

    def __add__(self, other: "Nutrients") -> "Nutrients":
        extra = dict(self.extra)
        for k, v in other.extra.items():
            extra[k] = extra.get(k, 0.0) + v
        return Nutrients(*(getattr(self, f) + getattr(other, f) for f in CORE), extra=extra)

    def __sub__(self, other: "Nutrients") -> "Nutrients":
        return Nutrients(*(getattr(self, f) - getattr(other, f) for f in CORE))

    def scale(self, factor: float) -> "Nutrients":
        return Nutrients(*(getattr(self, f) * factor for f in CORE), extra={k: v * factor for k, v in self.extra.items()})

    def as_dict(self, with_extra: bool = False) -> dict[str, float]:
        d = {f: getattr(self, f) for f in CORE}
        if with_extra:
            d["extra"] = dict(self.extra)
        return d


CORE = tuple(f.name for f in fields(Nutrients) if f.name != "extra")


def zero() -> Nutrients:
    return Nutrients()


def total(items) -> Nutrients:
    acc = Nutrients()
    for n in items:
        acc = acc + n
    return acc


@dataclass(frozen=True)
class FoodProfile:
    """Everything the engine needs to know about a food (per 100 g)."""

    per100: Nutrients
    servings: tuple[ServingDef, ...] = ()
    density_g_per_ml: float | None = None


def nutrients_for_grams(per100: Nutrients, grams: float) -> Nutrients:
    """consumed = grams x per100g / 100, for every nutrient."""
    if grams < 0:
        raise DomainError("Grams cannot be negative")
    return per100.scale(grams / 100.0)


def food_portion(food: FoodProfile, quantity: float, unit: str) -> tuple[float, Nutrients]:
    grams = to_grams(quantity, unit, servings=food.servings, density_g_per_ml=food.density_g_per_ml)
    return grams, nutrients_for_grams(food.per100, grams)


@dataclass(frozen=True)
class RecipeProfile:
    totals: Nutrients  # whole batch
    servings: float
    yield_weight_g: float | None  # cooked weight, or raw total if unknown

    @property
    def per_serving(self) -> Nutrients:
        return self.totals.scale(1.0 / self.servings)

    @property
    def per100(self) -> Nutrients | None:
        if not self.yield_weight_g:
            return None
        return self.totals.scale(100.0 / self.yield_weight_g)

    @property
    def serving_weight_g(self) -> float | None:
        return self.yield_weight_g / self.servings if self.yield_weight_g else None


def recipe_profile(ingredient_nutrients: list[Nutrients], ingredient_grams: list[float], servings: float, cooked_weight_g: float | None) -> RecipeProfile:
    if servings <= 0:
        raise DomainError("Servings must be greater than zero")
    raw = sum(ingredient_grams)
    return RecipeProfile(totals=total(ingredient_nutrients), servings=servings, yield_weight_g=cooked_weight_g or (raw or None))


def recipe_portion(recipe: RecipeProfile, quantity: float, unit: str) -> tuple[float | None, Nutrients]:
    """Recipes are logged by serving, or by weight of the finished dish."""
    if quantity <= 0:
        raise DomainError("Quantity must be greater than zero", "invalid_quantity")
    u = normalize_unit(unit)
    if u in ("serving", "portion", "plate", "bowl", "piece"):
        grams = recipe.serving_weight_g * quantity if recipe.serving_weight_g else None
        return grams, recipe.per_serving.scale(quantity)
    if u in ("g", "kg", "oz", "lb"):
        if not recipe.yield_weight_g:
            raise DomainError("This recipe has no known yield weight; log it by servings.", "no_yield_weight")
        grams = to_grams(quantity, u)
        return grams, recipe.totals.scale(grams / recipe.yield_weight_g)
    raise DomainError(f"Recipes can be logged in servings or grams, not '{unit}'.", "unknown_unit")


# ------------------------------------------------------------------ energy estimates
ACTIVITY_FACTORS = {"sedentary": 1.2, "light": 1.375, "moderate": 1.55, "active": 1.725, "very_active": 1.9}
GOAL_ADJUST = {"fat_loss": -0.20, "maintenance": 0.0, "muscle_gain": 0.10}


def bmr_mifflin(weight_kg: float, height_cm: float, age: int, sex: str) -> float:
    base = 10 * weight_kg + 6.25 * height_cm - 5 * age
    return base + 5 if sex == "male" else base - 161


def suggested_targets(*, weight_kg: float, height_cm: float, age: int, sex: str, activity: str, goal: str, gym_day: bool | None = None) -> dict:
    bmr = bmr_mifflin(weight_kg, height_cm, age, sex)
    factor = ACTIVITY_FACTORS.get(activity, 1.55)
    tdee = bmr * factor
    kcal = tdee * (1 + GOAL_ADJUST.get(goal, 0.0))
    # Day-type tilt: a little more on training days, a little less on rest days (weekly average unchanged-ish)
    if gym_day is True:
        kcal *= 1.07
    elif gym_day is False:
        kcal *= 0.95
    protein_per_kg = 2.0 if goal in ("muscle_gain", "fat_loss") else 1.6
    protein = protein_per_kg * weight_kg
    fat = kcal * 0.25 / 9
    carbs = max(0.0, (kcal - protein * 4 - fat * 9) / 4)
    fiber = kcal / 1000 * 14
    return {"bmr": bmr, "tdee": tdee, "kcal": kcal, "protein_g": protein, "carbs_g": carbs, "fat_g": fat, "fiber_g": fiber}

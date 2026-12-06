"""Unit -> grams resolution. Never assumes 1 ml == 1 g."""
from __future__ import annotations

from dataclasses import dataclass

from app.core.errors import DomainError

MASS_UNITS: dict[str, float] = {"g": 1.0, "kg": 1000.0, "mg": 0.001, "oz": 28.349523125, "lb": 453.59237}
VOLUME_UNITS_ML: dict[str, float] = {
    "ml": 1.0, "l": 1000.0, "tsp": 4.92892, "tbsp": 14.7868, "cup": 240.0, "fl_oz": 29.5735,
}

# Spelling variants -> canonical unit key
UNIT_ALIASES: dict[str, str] = {
    "g": "g", "gm": "g", "gms": "g", "gram": "g", "grams": "g", "gr": "g",
    "kg": "kg", "kgs": "kg", "kilo": "kg", "kilos": "kg", "kilogram": "kg", "kilograms": "kg",
    "mg": "mg", "oz": "oz", "ounce": "oz", "ounces": "oz", "lb": "lb", "lbs": "lb", "pound": "lb", "pounds": "lb",
    "ml": "ml", "milliliter": "ml", "milliliters": "ml", "millilitre": "ml", "millilitres": "ml",
    "l": "l", "liter": "l", "liters": "l", "litre": "l", "litres": "l", "ltr": "l",
    "tsp": "tsp", "teaspoon": "tsp", "teaspoons": "tsp",
    "tbsp": "tbsp", "tablespoon": "tbsp", "tablespoons": "tbsp", "tbs": "tbsp",
    "cup": "cup", "cups": "cup", "glass": "glass", "glasses": "glass",
    "piece": "piece", "pieces": "piece", "pc": "piece", "pcs": "piece",
    "slice": "slice", "slices": "slice", "bowl": "bowl", "bowls": "bowl", "katori": "bowl",
    "plate": "plate", "plates": "plate", "serving": "serving", "servings": "serving", "portion": "serving",
    "scoop": "scoop", "scoops": "scoop", "handful": "handful", "handfuls": "handful",
    "fl_oz": "fl_oz", "floz": "fl_oz",
}


def normalize_unit(unit: str) -> str:
    u = unit.strip().lower().replace(" ", "_").rstrip(".")
    return UNIT_ALIASES.get(u, u)


@dataclass(frozen=True)
class ServingDef:
    name: str
    grams: float


def to_grams(quantity: float, unit: str, *, servings: list[ServingDef] | tuple = (), density_g_per_ml: float | None = None) -> float:
    """Resolve quantity+unit to grams.

    Order: mass constant -> food-specific serving -> volume x configured density -> error.
    A food-specific serving (e.g. "cup" = 158 g of cooked rice) wins over generic volume maths.
    """
    if quantity is None or quantity <= 0:
        raise DomainError("Quantity must be greater than zero", "invalid_quantity")
    u = normalize_unit(unit)
    if u in MASS_UNITS:
        return quantity * MASS_UNITS[u]
    for s in servings:
        if normalize_unit(s.name) == u:
            return quantity * s.grams
    if u in VOLUME_UNITS_ML:
        if density_g_per_ml:
            return quantity * VOLUME_UNITS_ML[u] * density_g_per_ml
        raise DomainError(
            f"No volume conversion configured for this food — add a '{u}' serving or a density to use {u}.",
            "no_volume_conversion",
        )
    raise DomainError(f"Unit '{unit}' is not configured for this food.", "unknown_unit")


def available_units(servings: list[ServingDef] | tuple, density_g_per_ml: float | None) -> list[str]:
    units = ["g", "kg", "oz"]
    units += [normalize_unit(s.name) for s in servings if normalize_unit(s.name) not in units]
    if density_g_per_ml:
        units += [u for u in ("ml", "l", "tbsp", "tsp", "cup") if u not in units]
    return units

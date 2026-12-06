"""Cooking for a household: scale *your* planned portions for everyone eating the meal.

Only your portion is ever logged or counted against targets. Household members have no targets;
their portion_factor (relative to your portion) just tells you how much more to cook.
"""
from __future__ import annotations

from dataclasses import dataclass

from app.services.units import normalize_unit

MASS_OR_VOLUME = {"g", "kg", "ml", "l", "oz", "lb", "mg", "fl_oz"}
COUNTABLE = {"piece", "slice", "egg", "can", "packet", "scoop"}

# Rough adult energy needs (kcal/day) by sex and activity, from typical FAO/WHO-style reference values.
# Deliberately coarse: it only seeds a portion factor the user then adjusts.
_BASE = {
    "male": {"sedentary": 2200, "light": 2400, "moderate": 2600, "active": 2900, "very_active": 3200},
    "female": {"sedentary": 1800, "light": 1950, "moderate": 2100, "active": 2350, "very_active": 2600},
}


@dataclass(frozen=True)
class Eater:
    id: int | None  # None = you
    name: str
    factor: float


def estimate_member_kcal(sex: str | None, age: int | None, activity: str | None) -> float:
    table = _BASE.get(sex or "", None)
    base = (table or {"sedentary": 2000, "light": 2150, "moderate": 2350, "active": 2600, "very_active": 2900}).get(activity or "light", 2150)
    if age is not None:
        if age < 18:
            base *= 0.9
        elif age > 50:
            base *= max(0.8, 1 - 0.05 * ((age - 50) // 10 + 1))  # ~5 % less per decade past 50
    return base


def suggest_factor(member_kcal: float, your_target_kcal: float | None) -> float:
    """Your planned portions are sized to your target, so the member's share is their needs over your target."""
    if not your_target_kcal or your_target_kcal <= 0:
        return 1.0
    return round_factor(member_kcal / your_target_kcal)


def round_factor(f: float) -> float:
    return max(0.25, min(3.0, round(f * 20) / 20))  # 0.05 steps


def round_portion(qty: float, unit: str) -> float:
    """Kitchen-friendly rounding: 5 g/ml, half pieces, quarter cups/bowls/servings."""
    u = normalize_unit(unit)
    if u in ("g", "ml"):
        return max(5.0, round(qty / 5) * 5) if qty >= 2.5 else round(qty, 1)
    if u in ("kg", "l"):
        return round(qty, 2)
    if u in COUNTABLE:
        return max(0.5, round(qty * 2) / 2)
    return max(0.25, round(qty * 4) / 4)


def eaters_for(meal_category_id: int | None, shared_with: list[int] | None, members: list) -> list:
    """Members eating this meal: explicit list if set, else everyone whose default meals include it (empty = all meals)."""
    active = [m for m in members if m.is_active]
    if shared_with is not None:
        ids = set(shared_with)
        return [m for m in active if m.id in ids]
    return [m for m in active if not m.meal_category_ids or (meal_category_id is not None and meal_category_id in m.meal_category_ids)]


@dataclass
class ScaledItem:
    you: float
    members: list[tuple[int, float]]  # (member id, quantity)
    total: float


def scale_item(quantity: float, unit: str, eaters: list[Eater]) -> ScaledItem:
    """Your quantity stays exact; others get your quantity × their factor, rounded for the kitchen."""
    others = [(e.id, round_portion(quantity * e.factor, unit)) for e in eaters if e.id is not None]
    total = quantity + sum(q for _, q in others)
    return ScaledItem(you=quantity, members=others, total=total)

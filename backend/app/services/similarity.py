"""Rank replacement foods by nutritional similarity (pure functions)."""
from __future__ import annotations

import math
from dataclasses import dataclass

from app.services.nutrition import Nutrients


@dataclass
class Candidate:
    food_id: int
    name: str
    category_id: int | None
    per100: Nutrients
    basis: str = "as_sold"  # raw | cooked | as_sold
    pantry: bool = False  # flours, oils, spices: ingredients, not things you eat as a swap


@dataclass
class RankedAlternative:
    food_id: int
    name: str
    suggested_grams: float
    nutrients: Nutrients
    delta: Nutrients
    score: float  # 0..100, higher = more similar


def _round_portion(g: float) -> float:
    step = 5.0 if g < 200 else 10.0
    return max(step, round(g / step) * step)


def rank_alternatives(
    original: Nutrients,
    original_category_id: int | None,
    candidates: list[Candidate],
    *,
    limit: int = 12,
    max_grams: float = 600.0,
    original_grams: float | None = None,
    original_basis: str | None = None,
) -> list[RankedAlternative]:
    """Portion each candidate to match the original's energy, then score macro distance.

    Protein is weighted highest (it is the macro people most want to preserve), then carbs, then fat.
    Distance is normalised by the original's energy so the score is comparable across portion sizes.
    """
    target_kcal = original.kcal
    energy_scale = max(target_kcal, 50.0) / 4.0  # grams-of-macro equivalent of the original energy
    out: list[RankedAlternative] = []
    for c in candidates:
        if c.per100.kcal <= 0:
            continue
        grams = _round_portion(min(max_grams, target_kcal / c.per100.kcal * 100.0)) if target_kcal > 0 else 100.0
        n = c.per100.scale(grams / 100.0)
        d = n - original
        dist = (
            2.0 * abs(d.protein_g) + 1.0 * abs(d.carbs_g) + 1.3 * abs(d.fat_g) * 9 / 4 + 0.02 * abs(d.kcal)
        ) / energy_scale
        same_cat = original_category_id is not None and c.category_id == original_category_id
        if same_cat:
            dist *= 0.85
        # Realism: a swap should be a plausible plate, not 600 g of watermelon for a cup of rice.
        if original_grams and original_grams > 0:
            ratio = grams / original_grams
            if ratio > 2.0 or ratio < 0.4:
                dist += 0.35 * abs(math.log(ratio / (2.0 if ratio > 2.0 else 0.4)))
        if original_basis in ("cooked", "as_sold") and c.basis == "raw":
            dist += 0.25
        if c.pantry and not same_cat:
            dist += 0.6
        score = 100.0 * math.exp(-1.6 * dist)
        out.append(RankedAlternative(c.food_id, c.name, grams, n, d, score))
    out.sort(key=lambda r: r.score, reverse=True)
    return out[:limit]


def match_portion(original: Nutrients, per100: Nutrients, prefer: str = "kcal") -> float:
    """Grams of a food that match the original contribution on `kcal` or `protein_g`."""
    src = getattr(original, prefer)
    per = getattr(per100, prefer)
    if per <= 0:
        return 0.0
    return src / per * 100.0

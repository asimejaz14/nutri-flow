"""Adaptive daily engine: compares consumed vs targets and proposes optional changes to upcoming planned items.

Suggestions are never applied automatically. Principles:
* Planned meals are never removed — at most trimmed.
* Protein-dense items are protected; carb/fat-dense items are trimmed first.
* When the day is already over target we do NOT try to claw it back (no starvation advice):
  trims are capped at 25 % and the message says so.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from app.services.nutrition import Nutrients

CAL_TOLERANCE_ABS = 75.0  # kcal
CAL_TOLERANCE_REL = 0.05
MIN_FACTOR_NORMAL = 0.5
MIN_FACTOR_OVER = 0.75
MAX_INCREASE_FACTOR = 1.5


@dataclass
class UpcomingItem:
    item_id: int
    meal_id: int
    meal_name: str
    name: str
    quantity: float
    unit: str
    nutrients: Nutrients


@dataclass
class Adjustment:
    item_id: int
    meal_id: int
    meal_name: str
    name: str
    unit: str
    from_quantity: float
    to_quantity: float
    before: Nutrients
    after: Nutrients
    reason: str


@dataclass
class AdaptiveResult:
    status: str  # on_track | over_projected | over_already | protein_short | under_projected | no_plan
    headline: str
    detail: str
    projected_before: Nutrients
    projected_after: Nutrients
    adjustments: list[Adjustment] = field(default_factory=list)


def _protein_ratio(n: Nutrients) -> float:
    return (n.protein_g * 4) / n.kcal if n.kcal > 0 else 0.0


def _round_qty(q: float, unit: str) -> float:
    if unit in ("g", "ml"):
        return max(5.0, round(q / 5) * 5)
    return max(0.25, round(q * 4) / 4)


def analyse(consumed: Nutrients, target: Nutrients | None, upcoming: list[UpcomingItem]) -> AdaptiveResult:
    upcoming_total = Nutrients()
    for u in upcoming:
        upcoming_total = upcoming_total + u.nutrients
    projected = consumed + upcoming_total
    if target is None or target.kcal <= 0:
        return AdaptiveResult("no_plan", "No targets set", "Set daily targets to get adaptive suggestions.", projected, projected)
    if not upcoming:
        if consumed.kcal > target.kcal + CAL_TOLERANCE_ABS:
            return AdaptiveResult(
                "over_already", "Over today's energy target",
                "Nothing is left to adjust today. That's fine — one day doesn't define progress. Resume your usual plan tomorrow; no need to compensate.",
                projected, projected,
            )
        return AdaptiveResult("on_track", "No upcoming planned meals", "Everything planned for today is done.", projected, projected)

    tolerance = max(CAL_TOLERANCE_ABS, target.kcal * CAL_TOLERANCE_REL)
    excess = projected.kcal - target.kcal
    already_over = consumed.kcal >= target.kcal

    if excess > tolerance:
        min_factor = MIN_FACTOR_OVER if already_over else MIN_FACTOR_NORMAL
        # Trim the least protein-dense items first.
        ordered = sorted(upcoming, key=lambda u: _protein_ratio(u.nutrients))
        protected_cut = 0.30  # protein-dense items (>=30 % energy from protein) are left alone
        remaining = excess
        adjustments: list[Adjustment] = []
        for u in ordered:
            if remaining <= tolerance * 0.5:
                break
            if u.nutrients.kcal <= 0 or _protein_ratio(u.nutrients) >= protected_cut:
                continue
            max_cut_kcal = u.nutrients.kcal * (1 - min_factor)
            cut = min(max_cut_kcal, remaining)
            factor = 1 - cut / u.nutrients.kcal
            new_q = _round_qty(u.quantity * factor, u.unit)
            if new_q >= u.quantity:
                continue
            real_factor = new_q / u.quantity
            after = u.nutrients.scale(real_factor)
            adjustments.append(Adjustment(
                u.item_id, u.meal_id, u.meal_name, u.name, u.unit, u.quantity, new_q, u.nutrients, after,
                "Lower in protein, higher in energy — trimmed first",
            ))
            remaining -= u.nutrients.kcal - after.kcal
        after_total = projected
        for a in adjustments:
            after_total = after_total - a.before + a.after
        if already_over:
            headline = "Already over today's energy target"
            detail = ("Small, optional trims below keep the rest of the day balanced. Don't skip meals or cut protein — "
                      "a single high day matters far less than consistency.")
            status = "over_already"
        else:
            headline = f"Projected {round(excess)} kcal over target"
            detail = "These optional portion changes bring the day closer to target while protecting protein."
            status = "over_projected"
        return AdaptiveResult(status, headline, detail, projected, after_total, adjustments)

    protein_gap = target.protein_g - projected.protein_g
    if protein_gap > max(10.0, target.protein_g * 0.1):
        room = max(0.0, target.kcal + tolerance - projected.kcal)
        adjustments = []
        for u in sorted(upcoming, key=lambda u: _protein_ratio(u.nutrients), reverse=True):
            if protein_gap <= 3 or room <= 0:
                break
            if _protein_ratio(u.nutrients) < 0.30 or u.nutrients.protein_g <= 0:
                continue
            want = min(protein_gap / u.nutrients.protein_g, MAX_INCREASE_FACTOR - 1)
            want = min(want, room / u.nutrients.kcal) if u.nutrients.kcal > 0 else want
            new_q = _round_qty(u.quantity * (1 + want), u.unit)
            if new_q <= u.quantity:
                continue
            after = u.nutrients.scale(new_q / u.quantity)
            adjustments.append(Adjustment(
                u.item_id, u.meal_id, u.meal_name, u.name, u.unit, u.quantity, new_q, u.nutrients, after,
                "Protein-dense — increased to close the protein gap",
            ))
            protein_gap -= after.protein_g - u.nutrients.protein_g
            room -= after.kcal - u.nutrients.kcal
        after_total = projected
        for a in adjustments:
            after_total = after_total - a.before + a.after
        return AdaptiveResult(
            "protein_short", f"Projected {round(target.protein_g - projected.protein_g)} g short on protein",
            "Optional increases to protein-dense planned items, within your energy budget."
            if adjustments else "Consider adding a protein-rich snack (yogurt, eggs, chicken, chana) to a remaining meal.",
            projected, after_total, adjustments,
        )

    if -excess > tolerance * 3:
        return AdaptiveResult(
            "under_projected", f"Projected {round(-excess)} kcal under target",
            "You have room to spare. Eating a little more at remaining meals supports recovery and energy.",
            projected, projected,
        )
    return AdaptiveResult("on_track", "On track", "Remaining planned meals fit your targets.", projected, projected)

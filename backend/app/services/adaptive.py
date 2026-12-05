"""Adaptive daily nutrition engine.

Produces *optional* portion adjustments for the remaining (not yet eaten, not
skipped) planned meals of a day. Nothing is applied until the user accepts, and
accepted adjustments only touch the day plan — never the template or the journal.

Principles
* Protein first: protein-dominant items are never reduced.
* Moderate changes only: at most −35 % / +40 % per item.
* No unhealthy restriction: suggestions never push the projected day below an
  energy floor of max(1200 kcal, 0.8 × BMR), and nothing is suggested to
  "compensate" once consumed food alone has exceeded the target.
"""

from __future__ import annotations

import datetime as dt
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AppUser, UserProfile
from app.services import day as day_svc
from app.services.nutrition import MASS_UNITS, D, Nutrients, macro_energy_shares, normalize_unit
from app.services.targets import estimates, latest_weight, today_for

MAX_CUT = Decimal("0.35")
MAX_RAISE = Decimal("0.40")
PROTEIN_ITEM_SHARE = Decimal("0.35")


def _tolerance(target_kcal: Decimal) -> Decimal:
    return max(Decimal(75), target_kcal * Decimal("0.05"))


def energy_floor(db: Session, user: AppUser) -> Decimal:
    profile = db.scalar(select(UserProfile).where(UserProfile.owner_id == user.id))
    floor = Decimal(1200)
    if profile is not None:
        est = estimates(profile, latest_weight(db, user.id, profile), today_for(user))
        if est:
            floor = max(floor, est["bmr"] * Decimal("0.8"))
    return floor


def _round_quantity(qty: Decimal, unit: str) -> Decimal:
    """Round to steps a person can actually measure: 5 g for weights, ¼ or ½ for servings/pieces."""
    u = normalize_unit(unit)
    if u in MASS_UNITS or u == "ml":
        step = Decimal(5) if qty >= 20 else Decimal(1)
    else:
        step = Decimal("0.25") if qty < 2 else Decimal("0.5")
    q = (qty / step).quantize(Decimal(1), rounding=ROUND_HALF_UP) * step
    return max(q, step)


class _Item:
    def __init__(self, meal: dict, item: dict):
        self.meal = meal
        self.item = item
        self.n = Nutrients.from_mapping(item["nutrients"])
        shares = macro_energy_shares(self.n)
        self.protein_dominant = shares["protein"] >= PROTEIN_ITEM_SHARE

    @property
    def kcal(self) -> Decimal:
        return self.n["energy_kcal"]


def _adjustment(it: _Item, factor: Decimal, reason: str) -> dict | None:
    qty = D(it.item["quantity"])
    new_qty = _round_quantity(qty * factor, it.item["unit"])
    if new_qty == qty:
        return None
    real_factor = new_qty / qty
    new_n = it.n.scale(real_factor)
    return {
        "item_ref": it.item["ref"],
        "meal_ref": it.meal["ref"],
        "meal_name": it.meal["name"],
        "name": it.item["name"],
        "unit": it.item["unit"],
        "from_quantity": qty,
        "to_quantity": new_qty,
        "from_nutrients": dict(it.n.values),
        "to_nutrients": dict(new_n.values),
        "delta": dict((new_n - it.n).values),
        "reason": reason,
        "_delta": new_n - it.n,
    }


def suggest(db: Session, user: AppUser, date: dt.date) -> dict:
    ov = day_svc.overview(db, user, date, refresh=False)
    target = ov["target"]
    consumed = Nutrients.from_mapping(ov["consumed"])
    projected = Nutrients.from_mapping(ov["projected"])
    base = {
        "date": date,
        "target": target,
        "consumed": ov["consumed"],
        "before": ov["projected"],
        "after": ov["projected"],
        "adjustments": [],
        "notes": [],
    }
    if not target:
        return {**base, "status": "no_target", "headline": "Set your daily targets", "message": "Adaptive suggestions need daily nutrition targets. Add them in Profile & targets."}

    remaining_meals = [m for m in ov["plan"]["meals"] if m["status"] == "planned" and m["items"]]
    items = [_Item(m, i) for m in remaining_meals for i in m["items"] if not i.get("deleted")]
    T = {k: D(v) for k, v in target.items()}
    tol = _tolerance(T["energy_kcal"])
    gap = T["energy_kcal"] - projected["energy_kcal"]  # >0 room left, <0 over
    protein_gap = T["protein_g"] - projected["protein_g"]

    # 1. Target already exceeded by what was actually eaten: no compensation.
    if consumed["energy_kcal"] > T["energy_kcal"] + tol:
        notes = [
            "There's no need to skip the rest of today's meals or cut them drastically. One higher day has little effect on your overall trend.",
            "If you're still hungry, choose protein and vegetables first.",
        ]
        if protein_gap > 10:
            notes.append(f"You're about {protein_gap.quantize(Decimal(1))} g short on protein. Keep the protein parts of your remaining meals.")
        return {
            **base,
            "status": "exceeded",
            "headline": "Today's energy target is reached",
            "message": "You've eaten more than today's target. Keep the rest of the day balanced instead of trying to make up for it.",
            "notes": notes,
        }

    if not items:
        status = "on_track" if abs(gap) <= tol else ("under" if gap > 0 else "over")
        msg = {
            "on_track": "Nothing left on today's plan and you're close to target.",
            "under": f"No planned meals remain. You have about {gap.quantize(Decimal(1))} kcal left. A protein-forward snack would round out the day.",
            "over": "No planned meals remain. Today ended a little above target, which is fine.",
        }[status]
        return {**base, "status": "no_remaining_meals", "headline": "No remaining planned meals", "message": msg}

    floor = energy_floor(db, user)
    adjustments: list[dict] = []
    notes: list[str] = []
    protein_items = [i for i in items if i.protein_dominant]
    other_items = [i for i in items if not i.protein_dominant]

    if gap < -tol:
        # 2. Projected above target: trim carb/fat-dominant items moderately.
        reducible = sum((i.kcal for i in other_items), Decimal(0))
        needed = -gap
        allowed_by_floor = max(Decimal(0), projected["energy_kcal"] - floor)
        cut = min(needed, reducible * MAX_CUT, allowed_by_floor)
        if cut > 0 and reducible > 0:
            factor = 1 - cut / reducible
            for i in other_items:
                adj = _adjustment(i, factor, "Smaller portion of a carb- or fat-rich item. Protein stays the same.")
                if adj:
                    adjustments.append(adj)
        if cut < needed:
            notes.append("These changes won't close the whole gap, and that's fine. A small overshoot is better than an unrealistic cut.")
        if not protein_items:
            notes.append("Your remaining meals are light on protein. Consider adding a lean protein source.")
        status, headline = "over", "Your remaining meals put you above target"
        message = f"With everything planned, you'd end about {(-gap).quantize(Decimal(1))} kcal over. Here's a gentle way to trim it."
    elif gap > tol:
        # 3. Projected below target: raise, protein first.
        room = gap
        if protein_gap > 5 and protein_items:
            p_avail = sum((i.n["protein_g"] for i in protein_items), Decimal(0))
            factor = 1 + min(MAX_RAISE, protein_gap / p_avail) if p_avail > 0 else Decimal(1)
            for i in protein_items:
                adj = _adjustment(i, factor, "Bigger portion of a protein-rich item to reach your protein target.")
                if adj:
                    adjustments.append(adj)
                    room -= adj["_delta"]["energy_kcal"]
        if room > tol and other_items:
            raisable = sum((i.kcal for i in other_items), Decimal(0))
            if raisable > 0:
                factor = 1 + min(MAX_RAISE, room / raisable)
                for i in other_items:
                    adj = _adjustment(i, factor, "Bigger portion so you have enough energy for the day.")
                    if adj:
                        adjustments.append(adj)
        status, headline = "under", "You have room left today"
        message = f"With everything planned, you'd end about {gap.quantize(Decimal(1))} kcal under target."
        if protein_gap > 5 and not protein_items:
            notes.append(f"You're about {protein_gap.quantize(Decimal(1))} g short on protein, and no protein-rich items remain. Consider adding one.")
    elif protein_gap > 10 and protein_items:
        # 4. Energy fine, protein short: shift energy from carbs/fat to protein.
        p_avail = sum((i.n["protein_g"] for i in protein_items), Decimal(0))
        factor = 1 + min(Decimal("0.5"), protein_gap / p_avail)
        added = Decimal(0)
        for i in protein_items:
            adj = _adjustment(i, factor, "More of a protein-rich item.")
            if adj:
                adjustments.append(adj)
                added += adj["_delta"]["energy_kcal"]
        reducible = sum((i.kcal for i in other_items), Decimal(0))
        if added > 0 and reducible > 0:
            cut_factor = 1 - min(MAX_CUT, added / reducible)
            for i in other_items:
                adj = _adjustment(i, cut_factor, "Slightly smaller carb or fat portion to balance the extra protein.")
                if adj:
                    adjustments.append(adj)
        status, headline = "protein_short", "Energy is on track, protein is short"
        message = f"You'd reach your energy target but miss protein by about {protein_gap.quantize(Decimal(1))} g."
    else:
        return {**base, "status": "on_track", "headline": "You're on track", "message": "Your remaining planned meals fit today's targets."}

    after = projected
    for a in adjustments:
        after = after + a.pop("_delta")
    return {
        **base,
        "status": status,
        "headline": headline,
        "message": message,
        "after": dict(after.values),
        "adjustments": adjustments,
        "notes": notes,
        "energy_floor": floor,
    }

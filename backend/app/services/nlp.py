"""Rule-based natural-language food entry ("I ate two chapatis, one bowl of daal and 150g beef").

No external services: quantities and units are parsed with rules; food names are
matched against the internal food names and aliases with pg_trgm similarity.
Nothing is logged by this module — the interpreted items are returned for the
user to confirm, correct, or turn into an estimated/custom entry.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.models import Food
from app.services import foods as food_svc
from app.services.items import serialize_food
from app.services.nutrition import (
    MASS_UNITS,
    SERVING_WORDS,
    VOLUME_UNITS_ML,
    UnitConversionError,
    find_serving,
    food_grams,
    food_nutrients,
    normalize_unit,
    singular,
)

NUMBER_WORDS: dict[str, Decimal] = {
    "a": Decimal(1), "an": Decimal(1), "one": Decimal(1), "two": Decimal(2), "three": Decimal(3), "four": Decimal(4),
    "five": Decimal(5), "six": Decimal(6), "seven": Decimal(7), "eight": Decimal(8), "nine": Decimal(9), "ten": Decimal(10),
    "eleven": Decimal(11), "twelve": Decimal(12), "half": Decimal("0.5"), "quarter": Decimal("0.25"),
    "couple": Decimal(2), "few": Decimal(3), "dozen": Decimal(12), "single": Decimal(1), "double": Decimal(2),
    "ek": Decimal(1), "do": Decimal(2), "teen": Decimal(3), "char": Decimal(4), "aadha": Decimal("0.5"), "adha": Decimal("0.5"),
}
UNICODE_FRACTIONS = {"½": "0.5", "¼": "0.25", "¾": "0.75", "⅓": "0.3333", "⅔": "0.6667"}
SERVING_UNIT_WORDS = {
    "bowl", "plate", "piece", "slice", "glass", "cup", "scoop", "handful", "serving", "portion", "can", "packet",
    "pack", "bar", "spoon", "fillet", "egg", "pot", "small", "medium", "large", "katori", "pyala", "pyali",
}
MEAL_HINTS = {"breakfast": "Breakfast", "nashta": "Breakfast", "lunch": "Lunch", "dinner": "Dinner", "supper": "Dinner", "snack": "Snack", "snacks": "Snack"}
UNIT_ALIASES = {"katori": "bowl", "pyala": "bowl", "pyali": "cup", "spoon": "tbsp"}

NOISE = re.compile(
    r"\b(i\s+(just\s+)?(ate|had|have\s+had|drank|consumed|eaten)|ate|had|drank|eaten|for\s+(breakfast|lunch|dinner|supper|snacks?|nashta)|"
    r"today|tonight|this\s+(morning|evening|afternoon)|yesterday|some|about|around|approx(imately)?|roughly|of|my|the)\b",
    re.I,
)
SPLITTER = re.compile(r",|;|\n|\+|&|\band\b|\bwith\b|\bplus\b|\bthen\b|\balso\b|\baur\b|\bsath\b", re.I)
NUM = r"(?:\d+(?:\.\d+)?(?:\s*/\s*\d+)?|\d+\s+\d+/\d+)"


@dataclass
class ParsedSegment:
    text: str
    quantity: Decimal | None
    unit: str | None
    phrase: str


def _to_decimal(raw: str) -> Decimal:
    raw = raw.strip()
    if " " in raw and "/" in raw:  # mixed number "1 1/2"
        whole, frac = raw.split(None, 1)
        return Decimal(whole) + _to_decimal(frac)
    if "/" in raw:
        a, b = (x.strip() for x in raw.split("/", 1))
        return (Decimal(a) / Decimal(b)) if Decimal(b) != 0 else Decimal(a)
    return Decimal(raw)


def _known_unit(word: str) -> str | None:
    w = word.lower().strip(".")
    w = UNIT_ALIASES.get(w, w)
    n = normalize_unit(w)
    if n in MASS_UNITS or n in VOLUME_UNITS_ML:
        return n
    s = singular(w)
    s = UNIT_ALIASES.get(s, s)
    if s in SERVING_UNIT_WORDS or s in SERVING_WORDS:
        return s
    if normalize_unit(s) in VOLUME_UNITS_ML or normalize_unit(s) in MASS_UNITS:
        return normalize_unit(s)
    return None


def parse_segment(raw: str) -> ParsedSegment | None:
    s = raw.strip().lower()
    for k, v in UNICODE_FRACTIONS.items():
        s = s.replace(k, f" {v} ")
    s = NOISE.sub(" ", s)
    s = re.sub(r"\s+", " ", s).strip(" .!?-")
    if not s:
        return None
    qty: Decimal | None = None
    unit: str | None = None

    # attached number+unit anywhere: 150g, 1.5kg, 200ml
    m = re.search(rf"({NUM})\s*(kg|g|gm|gms|grams?|mg|ml|l|ltr|litres?|liters?|oz|lbs?|tbsp|tsp)\b", s)
    if m:
        qty, unit = _to_decimal(m.group(1)), _known_unit(m.group(2))
        s = (s[: m.start()] + " " + s[m.end():]).strip()
    else:
        m = re.match(rf"^({NUM})\b\s*", s)
        if m:
            qty = _to_decimal(m.group(1))
            s = s[m.end():]
        else:
            words = s.split()
            if words and words[0] in NUMBER_WORDS:
                qty = NUMBER_WORDS[words[0]]
                words = words[1:]
                if qty == Decimal("0.5") and words and words[0] in ("a", "an"):
                    words = words[1:]
                s = " ".join(words)
        words = s.split()
        if words:
            u = _known_unit(words[0])
            if u is not None and len(words) > 1:
                unit = u
                s = " ".join(words[1:])
        # trailing quantity: "beef 150" handled above only with unit; "chapati x2"
        m2 = re.search(r"\bx\s*(\d+)$|\b(\d+)\s*x$", s)
        if m2 and qty is None:
            qty = Decimal(m2.group(1) or m2.group(2))
            s = s[: m2.start()].strip()
    phrase = re.sub(r"\b(a|an|of)\b", " ", s)
    phrase = re.sub(r"[^\w\s'()-]", " ", phrase)
    phrase = re.sub(r"\s+", " ", phrase).strip()
    if not phrase:
        return None
    return ParsedSegment(text=raw.strip(), quantity=qty, unit=unit, phrase=phrase)


def split_text(text_in: str) -> list[str]:
    return [p for p in SPLITTER.split(text_in) if p and p.strip()]


def meal_hint(text_in: str) -> str | None:
    for word, label in MEAL_HINTS.items():
        if re.search(rf"\b{word}\b", text_in, re.I):
            return label
    return None


def match_food(db: Session, owner_id: int, phrase: str, limit: int = 5) -> list[tuple[Food, float]]:
    """Return candidate foods with a 0..~2 score. Exact name/alias matches score highest."""
    variants = list(dict.fromkeys([phrase, singular(phrase), " ".join(singular(w) for w in phrase.split())]))
    sql = text(
        """
        SELECT food_id, max(score) AS score FROM (
            SELECT f.id AS food_id,
                   greatest(similarity(lower(f.name), v.q), word_similarity(v.q, lower(f.name)) * 0.9)
                   + CASE WHEN lower(f.name) = v.q THEN 1.0 ELSE 0 END AS score
            FROM food f, unnest(CAST(:variants AS text[])) AS v(q)
            WHERE lower(f.name) LIKE '%' || v.q || '%' OR v.q <% lower(f.name) OR lower(f.name) % v.q
            UNION ALL
            SELECT a.food_id,
                   greatest(similarity(lower(a.alias), v.q), word_similarity(v.q, lower(a.alias)) * 0.9)
                   + CASE WHEN lower(a.alias) = v.q THEN 1.0 ELSE 0 END AS score
            FROM food_alias a, unnest(CAST(:variants AS text[])) AS v(q)
            WHERE lower(a.alias) LIKE '%' || v.q || '%' OR v.q <% lower(a.alias) OR lower(a.alias) % v.q
        ) u GROUP BY food_id ORDER BY score DESC LIMIT 60
        """
    )
    rows = db.execute(sql, {"variants": variants}).all()
    if not rows:
        return []
    scores = {r.food_id: float(r.score) for r in rows}
    visible = list(
        db.scalars(select(Food).where(Food.id.in_(scores.keys()), food_svc.visible_clause(owner_id)).options(*food_svc.FOOD_LOAD))
    )

    def rank(f: Food) -> tuple:
        # Prefer: score, user's own foods, prepared/cooked forms for ambiguous dish words, shorter names.
        return (-scores[f.id], f.owner_id is None, f.nutrition_basis == "raw_weight", len(f.name))

    visible.sort(key=rank)
    return [(f, scores[f.id]) for f in visible[:limit]]


def resolve_portion(food: Food, quantity: Decimal | None, unit: str | None) -> dict:
    """Work out grams for a parsed quantity/unit against a specific food."""
    default = next((s for s in food.servings if s.is_default), None)
    if quantity is None:
        if unit and find_serving(food, unit):
            quantity = Decimal(1)
        else:
            return {
                "status": "needs_quantity",
                "message": f"How much {food.name.lower()}?",
                "quantity": Decimal(1) if default else Decimal(100),
                "unit": default.name if default else "g",
                "serving_unit_id": default.id if default else None,
            }
    if unit is None:
        if default is not None:
            unit_name, sid = default.name, default.id
        else:
            return {"status": "needs_unit", "message": f"Pick a unit for {food.name.lower()}.", "quantity": quantity, "unit": "g", "serving_unit_id": None}
    else:
        serving = find_serving(food, unit)
        unit_name, sid = (serving.name, serving.id) if serving else (unit, None)
    try:
        grams = food_grams(food, quantity, unit_name, sid)
    except UnitConversionError as exc:
        fallback = default.name if default else "g"
        return {"status": "needs_unit", "message": str(exc), "quantity": quantity, "unit": fallback, "serving_unit_id": default.id if default else None}
    return {"status": "matched", "quantity": quantity, "unit": unit_name, "serving_unit_id": sid, "grams": grams}


def parse_text(db: Session, owner_id: int, text_in: str) -> dict:
    favorites = food_svc.favorite_ids(db, owner_id)
    out_items = []
    for seg_text in split_text(text_in):
        seg = parse_segment(seg_text)
        if seg is None:
            continue
        candidates = match_food(db, owner_id, seg.phrase)
        item: dict = {
            "text": seg.text,
            "phrase": seg.phrase,
            "parsed_quantity": seg.quantity,
            "parsed_unit": seg.unit,
            "candidates": [{**serialize_food(f, favorites), "score": round(s, 3)} for f, s in candidates],
        }
        best = candidates[0] if candidates else None
        if best is None or best[1] < 0.35:
            item.update(
                {
                    "status": "unknown",
                    "confidence": "low",
                    "food": None,
                    "quantity": seg.quantity or Decimal(1),
                    "unit": seg.unit or "serving",
                    "message": f"'{seg.phrase}' isn't in your food library. Choose a close match or enter an estimate.",
                }
            )
        else:
            food, score = best
            portion = resolve_portion(food, seg.quantity, seg.unit)
            confidence = "high" if score >= 1.0 else ("medium" if score >= 0.6 else "low")
            item.update({"food": serialize_food(food, favorites), "confidence": confidence, **portion})
            if portion["status"] == "matched":
                item["nutrients"] = dict(food_nutrients(food, portion["grams"]).values)
        out_items.append(item)
    return {"text": text_in, "meal_hint": meal_hint(text_in), "items": out_items}

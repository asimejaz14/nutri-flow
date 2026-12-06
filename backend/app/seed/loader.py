"""Idempotent, repeatable seed loader.

* System rows are keyed by natural keys (source code, category slug, nutrient code, food seed_key).
* Each food row carries a content hash; unchanged rows are skipped, changed rows update the *system* food.
* User data is never touched: users edit system foods via personal copies (overrides_food_id).
"""
from __future__ import annotations

import csv
import hashlib
import json
from dataclasses import dataclass, field
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Food, FoodAlias, FoodCategory, FoodNutrient, FoodServingUnit, FoodSource, Nutrient

DATA = Path(__file__).parent / "data"
QUALITIES = {"reference", "estimate"}
CONFIDENCES = {"high", "medium", "low"}
PREPS = {"raw", "cooked", "boiled", "grilled", "fried", "baked", "roasted", "steamed", "dried", "prepared", "other"}
BASES = {"raw", "cooked", "as_sold"}


@dataclass
class SeedReport:
    foods_inserted: int = 0
    foods_updated: int = 0
    foods_unchanged: int = 0
    categories: int = 0
    sources: int = 0
    errors: list[str] = field(default_factory=list)


def _f(v: str) -> float | None:
    v = (v or "").strip()
    return float(v) if v else None


def read_food_rows() -> list[dict]:
    lines = [ln for ln in (DATA / "foods.psv").read_text(encoding="utf-8").splitlines() if ln.strip() and not ln.startswith("#")]
    return list(csv.DictReader(lines, delimiter="|"))


def parse_servings(s: str) -> list[tuple[str, float]]:
    out = []
    for part in filter(None, (p.strip() for p in (s or "").split(";"))):
        name, grams = part.split(":")
        out.append((name.strip(), float(grams)))
    return out


def parse_aliases(s: str) -> list[str]:
    seen, out = set(), []
    for a in filter(None, (p.strip() for p in (s or "").split(";"))):
        if a.lower() not in seen:
            seen.add(a.lower())
            out.append(a)
    return out


def validate_rows(rows: list[dict], categories: set[str], sources: set[str]) -> list[str]:
    errors: list[str] = []
    keys: set[str] = set()
    for i, r in enumerate(rows, start=1):
        k = r.get("key", "").strip()
        where = f"row {i} ({k or '?'})"
        if not k:
            errors.append(f"{where}: missing key")
            continue
        if k in keys:
            errors.append(f"{where}: duplicate key")
        keys.add(k)
        if not r["name"].strip():
            errors.append(f"{where}: missing name")
        if r["category"] not in categories:
            errors.append(f"{where}: unknown category {r['category']}")
        if r["source"] not in sources:
            errors.append(f"{where}: unknown source {r['source']}")
        if r["quality"] not in QUALITIES:
            errors.append(f"{where}: bad quality {r['quality']}")
        if r["confidence"] not in CONFIDENCES:
            errors.append(f"{where}: bad confidence")
        if r["prep"] not in PREPS or r["basis"] not in BASES:
            errors.append(f"{where}: bad preparation/basis")
        if r["source"] in ("NL_RECIPE", "LABEL_TYPICAL") and r["quality"] != "estimate":
            errors.append(f"{where}: recipe/label based values must be marked estimate")
        try:
            kcal, p, c, fat = (float(r[x]) for x in ("kcal", "protein", "carbs", "fat"))
            fib = _f(r["fiber"]) or 0.0
            sug = _f(r["sugar"])
        except (TypeError, ValueError):
            errors.append(f"{where}: non-numeric nutrient")
            continue
        if min(kcal, p, c, fat, fib) < 0:
            errors.append(f"{where}: negative nutrient")
        if p + c + fat > 100.5:
            errors.append(f"{where}: macros exceed 100 g per 100 g")
        if fib > c + 0.01:
            errors.append(f"{where}: fibre exceeds carbohydrate")
        if sug is not None and sug > c + 0.01:
            errors.append(f"{where}: sugar exceeds carbohydrate")
        atwater = min(
            abs(kcal - (4 * p + 4 * c + 9 * fat)),
            abs(kcal - (4 * p + 4 * (c - fib) + 2 * fib + 9 * fat)),
            abs(kcal - (4 * p + 4 * (c - fib) + 9 * fat)),
        )
        if atwater > max(25.0, 0.15 * kcal):
            errors.append(f"{where}: energy {kcal} inconsistent with macros (off by {atwater:.0f} kcal)")
        dens = _f(r["density"])
        if dens is not None and not (0.3 <= dens <= 2.0):
            errors.append(f"{where}: implausible density")
        try:
            for _, g in parse_servings(r["servings"]):
                if g <= 0:
                    errors.append(f"{where}: serving grams must be > 0")
        except ValueError:
            errors.append(f"{where}: malformed servings")
    return errors


def row_hash(r: dict) -> str:
    return hashlib.sha256(json.dumps(r, sort_keys=True).encode()).hexdigest()


def seed(db: Session) -> SeedReport:
    rep = SeedReport()
    sources = json.loads((DATA / "sources.json").read_text(encoding="utf-8"))
    cats = json.loads((DATA / "categories.json").read_text(encoding="utf-8"))
    nutrients = json.loads((DATA / "nutrients.json").read_text(encoding="utf-8"))
    rows = read_food_rows()
    rep.errors = validate_rows(rows, {c[0] for c in cats}, {s["code"] for s in sources})
    if rep.errors:
        return rep

    src_by_code = {s.code: s for s in db.scalars(select(FoodSource))}
    for s in sources:
        obj = src_by_code.get(s["code"])
        if obj is None:
            obj = FoodSource(code=s["code"])
            db.add(obj)
            src_by_code[s["code"]] = obj
            rep.sources += 1
        obj.name, obj.citation, obj.url, obj.notes = s["name"], s["citation"], s["url"], s["notes"]

    cat_by_slug = {c.slug: c for c in db.scalars(select(FoodCategory).where(FoodCategory.user_id.is_(None)))}
    for pos, (slug, name) in enumerate(cats):
        obj = cat_by_slug.get(slug)
        if obj is None:
            obj = FoodCategory(slug=slug, name=name, user_id=None, position=pos)
            db.add(obj)
            cat_by_slug[slug] = obj
            rep.categories += 1
        else:
            obj.position = pos

    nut_by_code = {n.code: n for n in db.scalars(select(Nutrient))}
    for n in nutrients:
        obj = nut_by_code.get(n["code"]) or Nutrient(code=n["code"])
        obj.name, obj.unit, obj.position = n["name"], n["unit"], n["position"]
        if obj.id is None:
            db.add(obj)
            nut_by_code[n["code"]] = obj
    db.flush()

    existing = {f.seed_key: f for f in db.scalars(select(Food).where(Food.seed_key.is_not(None)))}
    sodium = nut_by_code["sodium_mg"]
    for r in rows:
        h = row_hash(r)
        food = existing.get(r["key"])
        if food is not None and food.seed_hash == h:
            rep.foods_unchanged += 1
            continue
        is_new = food is None
        if is_new:
            food = Food(seed_key=r["key"], user_id=None)
            db.add(food)
        food.seed_hash = h
        food.name = r["name"].strip()
        food.category_id = cat_by_slug[r["category"]].id
        food.preparation = r["prep"]
        food.nutrient_basis = r["basis"]
        food.kcal = float(r["kcal"])
        food.protein_g = float(r["protein"])
        food.carbs_g = float(r["carbs"])
        food.fat_g = float(r["fat"])
        food.fiber_g = _f(r["fiber"]) or 0.0
        food.sugar_g = _f(r["sugar"])
        food.density_g_per_ml = _f(r["density"])
        food.source_id = src_by_code[r["source"]].id
        food.source_ref = src_by_code[r["source"]].name
        food.data_quality = r["quality"]
        food.confidence = r["confidence"]
        if not is_new:  # delete old children first so unique indexes don't trip
            food.aliases.clear()
            food.servings.clear()
            food.nutrients.clear()
            db.flush()
        servings = parse_servings(r["servings"])
        food.default_unit = servings[0][0] if servings else "g"
        food.aliases = [FoodAlias(alias=a) for a in parse_aliases(r["aliases"])]
        food.servings = [FoodServingUnit(name=n, grams=g) for n, g in servings]
        na = _f(r["sodium_mg"])
        food.nutrients = [FoodNutrient(nutrient_id=sodium.id, amount_per_100g=na)] if na is not None else []
        if is_new:
            rep.foods_inserted += 1
        else:
            rep.foods_updated += 1
    db.flush()
    return rep

"""Parse and validate the version-controlled seed files."""

from __future__ import annotations

import csv
import hashlib
import json
from dataclasses import dataclass, field
from decimal import Decimal
from pathlib import Path

from app.services.nutrition import atwater_energy

DATA_DIR = Path(__file__).parent / "data"

PREPARATIONS = {"raw", "cooked", "boiled", "grilled", "fried", "baked", "roasted", "steamed", "dried", "prepared", "as_sold"}
BASES = {"raw_weight", "cooked_weight", "as_sold", "prepared"}
CONFIDENCE = {"verified", "reference", "estimate"}
CORE = ("kcal", "protein", "carbs", "fat", "fiber", "sugar")


@dataclass
class SeedServing:
    name: str
    grams: Decimal
    is_default: bool


@dataclass
class SeedFood:
    key: str
    name: str
    aliases: list[str]
    category: str
    preparation: str
    basis: str
    energy_kcal: Decimal
    protein_g: Decimal
    carbs_g: Decimal
    fat_g: Decimal
    fiber_g: Decimal
    sugar_g: Decimal
    extras: dict[str, Decimal]
    density: Decimal | None
    servings: list[SeedServing]
    source: str
    confidence: str
    line: int = 0

    def content_hash(self) -> str:
        payload = {
            "name": self.name,
            "aliases": sorted(self.aliases),
            "category": self.category,
            "preparation": self.preparation,
            "basis": self.basis,
            "core": [str(v) for v in (self.energy_kcal, self.protein_g, self.carbs_g, self.fat_g, self.fiber_g, self.sugar_g)],
            "extras": {k: str(v) for k, v in sorted(self.extras.items())},
            "density": str(self.density) if self.density is not None else None,
            "servings": [(s.name, str(s.grams), s.is_default) for s in self.servings],
            "source": self.source,
            "confidence": self.confidence,
        }
        return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


@dataclass
class SeedData:
    sources: list[dict]
    categories: list[dict]
    nutrients: list[dict]
    foods: list[SeedFood]
    errors: list[str] = field(default_factory=list)


def _read(name: str) -> list[dict]:
    with open(DATA_DIR / name, newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh, delimiter="|"))


def _dec(raw: str | None, field_name: str, line: int, errors: list[str], required: bool = True) -> Decimal | None:
    if raw is None or raw.strip() == "":
        if required:
            errors.append(f"line {line}: '{field_name}' is required")
        return None
    try:
        return Decimal(raw.strip())
    except Exception:
        errors.append(f"line {line}: '{field_name}' is not a number ({raw!r})")
        return None


def _parse_servings(raw: str, line: int, errors: list[str]) -> list[SeedServing]:
    out: list[SeedServing] = []
    if not raw.strip():
        return out
    for part in raw.split(";"):
        part = part.strip()
        if not part:
            continue
        if ":" not in part:
            errors.append(f"line {line}: serving '{part}' must be name:grams")
            continue
        name, grams = part.rsplit(":", 1)
        default = grams.endswith("*")
        g = _dec(grams.rstrip("*"), f"serving {name}", line, errors)
        if g is not None:
            if g <= 0:
                errors.append(f"line {line}: serving '{name}' must have positive grams")
            out.append(SeedServing(name=name.strip(), grams=g, is_default=default))
    if sum(1 for s in out if s.is_default) > 1:
        errors.append(f"line {line}: more than one default serving")
    names = [s.name.lower() for s in out]
    if len(names) != len(set(names)):
        errors.append(f"line {line}: duplicate serving names")
    return out


def load_seed_data() -> SeedData:
    errors: list[str] = []
    sources = _read("sources.csv")
    categories = _read("categories.csv")
    nutrients = _read("nutrients.csv")
    source_keys = {s["key"] for s in sources}
    category_slugs = {c["slug"] for c in categories}
    nutrient_codes = {n["code"] for n in nutrients}

    foods: list[SeedFood] = []
    for idx, row in enumerate(_read("foods.csv"), start=2):
        line = idx
        vals = {k: _dec(row.get(k), k, line, errors) for k in CORE}
        extras: dict[str, Decimal] = {}
        for code, col in (("sat_fat_g", "sat_fat"), ("sodium_mg", "sodium")):
            v = _dec(row.get(col), col, line, errors, required=False)
            if v is not None:
                if code not in nutrient_codes:
                    errors.append(f"line {line}: unknown nutrient {code}")
                extras[code] = v
        density = _dec(row.get("density"), "density", line, errors, required=False)
        if any(v is None for v in vals.values()):
            continue
        food = SeedFood(
            key=row["key"].strip(),
            name=row["name"].strip(),
            aliases=[a.strip() for a in (row.get("aliases") or "").split(";") if a.strip()],
            category=row["category"].strip(),
            preparation=row["preparation"].strip(),
            basis=row["basis"].strip(),
            energy_kcal=vals["kcal"],  # type: ignore[arg-type]
            protein_g=vals["protein"],  # type: ignore[arg-type]
            carbs_g=vals["carbs"],  # type: ignore[arg-type]
            fat_g=vals["fat"],  # type: ignore[arg-type]
            fiber_g=vals["fiber"],  # type: ignore[arg-type]
            sugar_g=vals["sugar"],  # type: ignore[arg-type]
            extras=extras,
            density=density,
            servings=_parse_servings(row.get("servings") or "", line, errors),
            source=row["source"].strip(),
            confidence=row["confidence"].strip(),
            line=line,
        )
        foods.append(food)

    errors.extend(validate_foods(foods, source_keys, category_slugs))
    return SeedData(sources=sources, categories=categories, nutrients=nutrients, foods=foods, errors=errors)


def energy_tolerance(kcal: Decimal) -> Decimal:
    return max(Decimal(15), kcal * Decimal("0.15"))


def validate_foods(foods: list[SeedFood], source_keys: set[str], category_slugs: set[str]) -> list[str]:
    errors: list[str] = []
    keys: set[str] = set()
    names: dict[str, str] = {}
    alias_owner: dict[str, str] = {}

    for f in foods:
        where = f"line {f.line} ({f.key})"
        if not f.key or not f.key.replace("_", "").isalnum():
            errors.append(f"{where}: invalid key")
        if f.key in keys:
            errors.append(f"{where}: duplicate key")
        keys.add(f.key)
        lname = f.name.lower()
        if lname in names:
            errors.append(f"{where}: duplicate name '{f.name}' (also {names[lname]})")
        names[lname] = f.key
        if f.category not in category_slugs:
            errors.append(f"{where}: unknown category '{f.category}'")
        if f.source not in source_keys:
            errors.append(f"{where}: unknown source '{f.source}'")
        if f.preparation not in PREPARATIONS:
            errors.append(f"{where}: unknown preparation '{f.preparation}'")
        if f.basis not in BASES:
            errors.append(f"{where}: unknown basis '{f.basis}'")
        if f.confidence not in CONFIDENCE:
            errors.append(f"{where}: unknown confidence '{f.confidence}'")
        if f.confidence == "verified":
            errors.append(f"{where}: seed data must not claim 'verified' (reserved for user-verified values)")
        if f.source == "nutriloop_recipe_calc" and f.confidence != "estimate":
            errors.append(f"{where}: composite recipe calculations must be marked 'estimate'")

        for label, v in (("kcal", f.energy_kcal), ("protein", f.protein_g), ("carbs", f.carbs_g), ("fat", f.fat_g), ("fiber", f.fiber_g), ("sugar", f.sugar_g)):
            if v < 0:
                errors.append(f"{where}: {label} is negative")
        if f.protein_g + f.carbs_g + f.fat_g > Decimal("100.5"):
            errors.append(f"{where}: protein + carbs + fat exceed 100 g per 100 g")
        if f.fiber_g > f.carbs_g + Decimal("0.5"):
            errors.append(f"{where}: fiber exceeds total carbohydrate (carbs are total, including fiber)")
        if f.sugar_g > f.carbs_g + Decimal("0.5"):
            errors.append(f"{where}: sugar exceeds total carbohydrate")
        if f.energy_kcal > 950:
            errors.append(f"{where}: energy above physical maximum")
        expected = atwater_energy(f.protein_g, f.carbs_g, f.fat_g, f.fiber_g)
        if abs(expected - f.energy_kcal) > energy_tolerance(f.energy_kcal):
            errors.append(
                f"{where}: energy {f.energy_kcal} kcal inconsistent with macros (Atwater ≈ {expected.quantize(Decimal('0.1'))} kcal)"
            )
        if f.density is not None and not (Decimal("0.3") <= f.density <= Decimal("2")):
            errors.append(f"{where}: density {f.density} g/ml is implausible")

        for a in f.aliases:
            la = a.lower()
            if la in alias_owner and alias_owner[la] != f.key:
                errors.append(f"{where}: alias '{a}' already used by {alias_owner[la]}")
            alias_owner[la] = f.key

    for la, owner in alias_owner.items():
        if la in names and names[la] != owner:
            errors.append(f"alias '{la}' of {owner} equals the name of {names[la]}")
    return errors

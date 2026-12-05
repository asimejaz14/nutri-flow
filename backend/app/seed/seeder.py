"""Idempotent database seeding.

* Upserts by natural key (source.key, category.slug, nutrient.code, food.seed_key).
* Seeded foods are system rows (owner_id IS NULL). Users never edit them directly
  (customising creates a user-owned copy), so re-seeding can never overwrite a
  user's modifications.
* A SHA-256 content hash per food means unchanged rows are not touched at all;
  changed seed rows are updated in place and their `version` is bumped.
* Servings are upserted by name, so references from plans/recipes stay valid.

Usage:  python -m app.seed.seeder
"""

from __future__ import annotations

import sys
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import Food, FoodAlias, FoodCategory, FoodNutrient, FoodServingUnit, FoodSource, NutrientDef
from app.seed.loader import SeedData, SeedFood, load_seed_data


class SeedValidationError(Exception):
    pass


@dataclass
class SeedStats:
    sources_created: int = 0
    categories_created: int = 0
    nutrients_created: int = 0
    foods_created: int = 0
    foods_updated: int = 0
    foods_unchanged: int = 0

    def as_dict(self) -> dict[str, int]:
        return self.__dict__.copy()


def _apply_food(food: Food, sf: SeedFood, category_id: int, source_id: int) -> bool:
    """Copy seed values onto a food row. Returns True if nutrition values changed."""
    nutrition_changed = any(
        getattr(food, attr) != val
        for attr, val in (
            ("energy_kcal", sf.energy_kcal),
            ("protein_g", sf.protein_g),
            ("carbs_g", sf.carbs_g),
            ("fat_g", sf.fat_g),
            ("fiber_g", sf.fiber_g),
            ("sugar_g", sf.sugar_g),
            ("density_g_per_ml", sf.density),
        )
    )
    food.name = sf.name
    food.category_id = category_id
    food.preparation = sf.preparation
    food.nutrition_basis = sf.basis
    food.energy_kcal = sf.energy_kcal
    food.protein_g = sf.protein_g
    food.carbs_g = sf.carbs_g
    food.fat_g = sf.fat_g
    food.fiber_g = sf.fiber_g
    food.sugar_g = sf.sugar_g
    food.density_g_per_ml = sf.density
    food.source_id = source_id
    food.confidence = sf.confidence
    food.seed_hash = sf.content_hash()

    # aliases: replace set
    wanted = {a.lower(): a for a in sf.aliases}
    for alias in list(food.aliases):
        if alias.alias.lower() not in wanted:
            food.aliases.remove(alias)
        else:
            wanted.pop(alias.alias.lower())
    for a in wanted.values():
        food.aliases.append(FoodAlias(alias=a))

    # servings: upsert by name so FK references survive
    existing = {s.name.lower(): s for s in food.servings}
    seen: set[str] = set()
    for pos, ss in enumerate(sf.servings):
        key = ss.name.lower()
        seen.add(key)
        row = existing.get(key)
        if row is None:
            food.servings.append(FoodServingUnit(name=ss.name, grams=ss.grams, is_default=ss.is_default, position=pos))
        else:
            if row.grams != ss.grams:
                nutrition_changed = True
            row.name, row.grams, row.is_default, row.position = ss.name, ss.grams, ss.is_default, pos
    for key, row in existing.items():
        if key not in seen:
            food.servings.remove(row)

    # extra nutrients
    current = {n.nutrient_code: n for n in food.nutrients}
    for code, amount in sf.extras.items():
        if code in current:
            current[code].amount_per_100g = amount
        else:
            food.nutrients.append(FoodNutrient(nutrient_code=code, amount_per_100g=amount))
    for code, row in current.items():
        if code not in sf.extras:
            food.nutrients.remove(row)
    return nutrition_changed


def seed_database(db: Session, data: SeedData | None = None) -> SeedStats:
    data = data or load_seed_data()
    if data.errors:
        raise SeedValidationError("Seed data failed validation:\n" + "\n".join(data.errors))
    stats = SeedStats()

    sources = {s.key: s for s in db.scalars(select(FoodSource))}
    for row in data.sources:
        src = sources.get(row["key"])
        if src is None:
            src = FoodSource(key=row["key"])
            db.add(src)
            sources[row["key"]] = src
            stats.sources_created += 1
        src.name = row["name"]
        src.citation = row.get("citation") or None
        src.url = row.get("url") or None
        src.notes = row.get("notes") or None

    categories = {c.slug: c for c in db.scalars(select(FoodCategory).where(FoodCategory.owner_id.is_(None)))}
    for row in data.categories:
        cat = categories.get(row["slug"])
        if cat is None:
            cat = FoodCategory(slug=row["slug"], owner_id=None)
            db.add(cat)
            categories[row["slug"]] = cat
            stats.categories_created += 1
        cat.name = row["name"]
        cat.position = int(row["position"])

    nutrients = {n.code: n for n in db.scalars(select(NutrientDef))}
    for row in data.nutrients:
        nd = nutrients.get(row["code"])
        if nd is None:
            nd = NutrientDef(code=row["code"])
            db.add(nd)
            stats.nutrients_created += 1
        nd.name, nd.unit, nd.position = row["name"], row["unit"], int(row["position"])
    db.flush()

    existing = {
        f.seed_key: f
        for f in db.scalars(
            select(Food)
            .where(Food.seed_key.is_not(None))
            .options(selectinload(Food.aliases), selectinload(Food.servings), selectinload(Food.nutrients))
        )
    }
    for sf in data.foods:
        food = existing.get(sf.key)
        if food is not None and food.seed_hash == sf.content_hash():
            stats.foods_unchanged += 1
            continue
        if food is None:
            food = Food(seed_key=sf.key, owner_id=None, version=1, aliases=[], servings=[], nutrients=[])
            db.add(food)
            _apply_food(food, sf, categories[sf.category].id, sources[sf.source].id)
            stats.foods_created += 1
        else:
            if _apply_food(food, sf, categories[sf.category].id, sources[sf.source].id):
                food.version = (food.version or 1) + 1
            stats.foods_updated += 1
    db.flush()
    return stats


def main() -> int:
    from app.db import SessionLocal

    data = load_seed_data()
    if data.errors:
        print("Seed validation failed:")
        for e in data.errors:
            print("  -", e)
        return 1
    with SessionLocal() as db:
        stats = seed_database(db, data)
        db.commit()
    print("Seed complete:", stats.as_dict())
    return 0


if __name__ == "__main__":
    sys.exit(main())

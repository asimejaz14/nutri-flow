"""Food library: visibility, search, CRUD, alternatives."""

from __future__ import annotations

import datetime as dt
from decimal import Decimal

from sqlalchemy import BigInteger, Float, and_, case, column, exists, func, or_, select, text
from sqlalchemy.orm import Session, aliased, selectinload

from app.errors import BadRequest, Forbidden, NotFound
from app.models import (
    Food,
    FoodAlias,
    FoodCategory,
    FoodLog,
    FoodLogItem,
    FoodNutrient,
    FoodServingUnit,
    FoodSource,
    MealTemplateItem,
    NutrientDef,
    PlannedMealItem,
    RecipeIngredient,
    UserFoodFavorite,
)
from app.services.nutrition import D, Nutrients

FOOD_LOAD = (
    selectinload(Food.aliases),
    selectinload(Food.servings),
    selectinload(Food.nutrients),
    selectinload(Food.category),
    selectinload(Food.source),
)

EXCLUDED_ALT_CATEGORIES = ("condiments", "oils-fats", "beverages", "supplements")


def visible_clause(owner_id: int, include_archived: bool = False):
    """SQL condition: foods a user can see (system + own), minus deleted, minus system foods the user has customised."""
    shadow = aliased(Food)
    cond = and_(
        Food.deleted_at.is_(None),
        or_(Food.owner_id.is_(None), Food.owner_id == owner_id),
        ~and_(
            Food.owner_id.is_(None),
            exists().where(
                shadow.derived_from_id == Food.id,
                shadow.owner_id == owner_id,
                shadow.deleted_at.is_(None),
            ),
        ),
    )
    if not include_archived:
        cond = and_(cond, Food.is_archived.is_(False))
    return cond


def get_food(db: Session, owner_id: int, food_id: int, *, allow_deleted: bool = False) -> Food:
    food = db.scalar(select(Food).where(Food.id == food_id).options(*FOOD_LOAD))
    if food is None or (food.owner_id is not None and food.owner_id != owner_id):
        raise NotFound("Food")
    if food.deleted_at is not None and not allow_deleted:
        raise NotFound("Food")
    return food


def get_owned_food(db: Session, owner_id: int, food_id: int) -> Food:
    food = get_food(db, owner_id, food_id)
    if food.owner_id is None:
        raise Forbidden("Built-in foods can't be edited. Customise it to make your own copy.")
    return food


def favorite_ids(db: Session, owner_id: int) -> set[int]:
    return set(db.scalars(select(UserFoodFavorite.food_id).where(UserFoodFavorite.owner_id == owner_id)))


def search_foods(
    db: Session,
    owner_id: int,
    q: str | None,
    *,
    category_id: int | None = None,
    scope: str = "all",  # all | mine | system | favorites
    include_archived: bool = False,
    limit: int = 30,
    offset: int = 0,
) -> tuple[list[Food], int]:
    base = select(Food.id).where(visible_clause(owner_id, include_archived=include_archived))
    if category_id:
        base = base.where(Food.category_id == category_id)
    if scope == "mine":
        base = base.where(Food.owner_id == owner_id)
    elif scope == "system":
        base = base.where(Food.owner_id.is_(None))
    elif scope == "favorites":
        base = base.where(Food.id.in_(select(UserFoodFavorite.food_id).where(UserFoodFavorite.owner_id == owner_id)))
    elif scope == "archived":
        base = select(Food.id).where(Food.owner_id == owner_id, Food.deleted_at.is_(None), Food.is_archived.is_(True))

    q = (q or "").strip().lower()
    if not q:
        total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
        ids = list(
            db.scalars(
                base.join(FoodCategory, FoodCategory.id == Food.category_id, isouter=True)
                .order_by((Food.owner_id.is_(None)).asc(), FoodCategory.position.nulls_last(), Food.name)
                .limit(limit)
                .offset(offset)
            )
        )
    else:
        like = f"%{q.replace('%', '').replace('_', ' ')}%"
        prefix = f"{q.replace('%', '').replace('_', ' ')}%"
        scored = text(
            """
            SELECT food_id, max(score) AS score FROM (
                SELECT id AS food_id,
                       greatest(similarity(lower(name), :q), word_similarity(:q, lower(name)))
                       + CASE WHEN lower(name) = :q THEN 1.0 WHEN lower(name) LIKE :prefix THEN 0.5
                              WHEN lower(name) LIKE :like THEN 0.25 ELSE 0 END AS score
                FROM food
                WHERE lower(name) LIKE :like OR :q <% lower(name)
                UNION ALL
                SELECT food_id,
                       greatest(similarity(lower(alias), :q), word_similarity(:q, lower(alias)))
                       + CASE WHEN lower(alias) = :q THEN 0.9 WHEN lower(alias) LIKE :prefix THEN 0.4
                              WHEN lower(alias) LIKE :like THEN 0.2 ELSE 0 END AS score
                FROM food_alias
                WHERE lower(alias) LIKE :like OR :q <% lower(alias)
            ) u GROUP BY food_id
            """
        ).columns(column("food_id", BigInteger), column("score", Float)).subquery("scored")
        stmt = (
            select(Food.id)
            .join(scored, scored.c.food_id == Food.id)
            .where(Food.id.in_(base))
        )
        params = {"q": q, "like": like, "prefix": prefix}
        total = db.scalar(select(func.count()).select_from(stmt.subquery()), params) or 0
        ids = list(
            db.scalars(
                stmt.order_by(
                    scored.c.score.desc(), (Food.owner_id.is_(None)).asc(), func.length(Food.name), Food.id
                )
                .limit(limit)
                .offset(offset),
                params,
            )
        )
    if not ids:
        return [], total
    foods = {f.id: f for f in db.scalars(select(Food).where(Food.id.in_(ids)).options(*FOOD_LOAD))}
    return [foods[i] for i in ids if i in foods], total


def recent_foods(db: Session, owner_id: int, limit: int = 12) -> list[Food]:
    sub = (
        select(FoodLogItem.food_id, func.max(FoodLog.log_date).label("last"), func.max(FoodLogItem.id).label("last_id"))
        .join(FoodLog, FoodLog.id == FoodLogItem.log_id)
        .where(FoodLog.owner_id == owner_id, FoodLogItem.food_id.is_not(None))
        .group_by(FoodLogItem.food_id)
        .subquery()
    )
    ids = list(
        db.scalars(
            select(sub.c.food_id)
            .join(Food, Food.id == sub.c.food_id)
            .where(visible_clause(owner_id))
            .order_by(sub.c.last.desc(), sub.c.last_id.desc())
            .limit(limit)
        )
    )
    foods = {f.id: f for f in db.scalars(select(Food).where(Food.id.in_(ids)).options(*FOOD_LOAD))}
    return [foods[i] for i in ids if i in foods]


def last_used_portion(db: Session, owner_id: int, food_ids: list[int]) -> dict[int, tuple[Decimal, str]]:
    """Most recent quantity+unit used per food — enables one-tap re-logging."""
    if not food_ids:
        return {}
    rows = db.execute(
        select(FoodLogItem.food_id, FoodLogItem.quantity, FoodLogItem.unit_label)
        .join(FoodLog, FoodLog.id == FoodLogItem.log_id)
        .where(FoodLog.owner_id == owner_id, FoodLogItem.food_id.in_(food_ids))
        .order_by(FoodLogItem.food_id, FoodLogItem.id.desc())
        .distinct(FoodLogItem.food_id)
    ).all()
    return {r[0]: (D(r[1]), r[2]) for r in rows}


# --------------------------------------------------------------------------------------
# CRUD
# --------------------------------------------------------------------------------------


def _check_category(db: Session, owner_id: int, category_id: int | None) -> None:
    if category_id is None:
        return
    cat = db.get(FoodCategory, category_id)
    if cat is None or (cat.owner_id is not None and cat.owner_id != owner_id):
        raise BadRequest("Unknown food category.")


def _validate_nutrition(data: dict) -> None:
    p, c, f = D(data.get("protein_g")), D(data.get("carbs_g")), D(data.get("fat_g"))
    if p + c + f > Decimal("100.5"):
        raise BadRequest("Protein, carbs and fat can't add up to more than 100 g per 100 g.")
    if D(data.get("fiber_g")) > c + Decimal("0.5"):
        raise BadRequest("Fiber is part of total carbohydrate, so it can't be higher than carbs.")
    if D(data.get("sugar_g")) > c + Decimal("0.5"):
        raise BadRequest("Sugar is part of total carbohydrate, so it can't be higher than carbs.")


def _apply_children(db: Session, food: Food, aliases: list[str] | None, servings: list[dict] | None, extras: dict | None) -> None:
    if aliases is not None:
        cleaned: dict[str, str] = {}
        for a in aliases:
            a = a.strip()
            if a and a.lower() != food.name.lower():
                cleaned.setdefault(a.lower(), a)
        existing_aliases = {a.alias.lower(): a for a in food.aliases}
        food.aliases = [existing_aliases.get(k) or FoodAlias(alias=v) for k, v in cleaned.items()]
    if servings is not None:
        existing = {s.id: s for s in food.servings}
        by_name = {s.name.lower(): s for s in food.servings}
        names: set[str] = set()
        new_list: list[FoodServingUnit] = []
        default_seen = False
        for pos, s in enumerate(servings):
            name = s["name"].strip()
            if not name:
                continue
            if name.lower() in names:
                raise BadRequest(f"Serving '{name}' is listed twice.")
            names.add(name.lower())
            is_default = bool(s.get("is_default")) and not default_seen
            default_seen = default_seen or is_default
            row = existing.get(s.get("id")) if s.get("id") else by_name.get(name.lower())
            if row is None:
                row = FoodServingUnit(name=name, grams=D(s["grams"]), is_default=is_default, position=pos)
            else:
                row.name, row.grams, row.is_default, row.position = name, D(s["grams"]), is_default, pos
            new_list.append(row)
        food.servings = new_list
    if extras is not None:
        known = set(db.scalars(select(NutrientDef.code)))
        rows = []
        for code, amount in extras.items():
            if amount is None or amount == "":
                continue
            if code not in known:
                raise BadRequest(f"Unknown nutrient '{code}'.")
            if D(amount) < 0:
                raise BadRequest("Nutrient amounts can't be negative.")
            rows.append(FoodNutrient(nutrient_code=code, amount_per_100g=D(amount)))
        food.nutrients = rows


SCALAR_FIELDS = (
    "name", "brand", "description", "category_id", "preparation", "nutrition_basis",
    "energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g",
    "density_g_per_ml", "source_note", "confidence",
)
NUTRITION_FIELDS = ("energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "density_g_per_ml")


def user_source_id(db: Session) -> int | None:
    return db.scalar(select(FoodSource.id).where(FoodSource.key == "user_entry"))


def create_food(db: Session, owner_id: int, data: dict) -> Food:
    _check_category(db, owner_id, data.get("category_id"))
    _validate_nutrition(data)
    food = Food(owner_id=owner_id, version=1, source_id=user_source_id(db), aliases=[], servings=[], nutrients=[])
    for k in SCALAR_FIELDS:
        if k in data and data[k] is not None:
            setattr(food, k, data[k])
    if data.get("confidence") is None:
        food.confidence = "estimate"
    db.add(food)
    _apply_children(db, food, data.get("aliases"), data.get("servings"), data.get("extras"))
    db.flush()
    return food


def update_food(db: Session, owner_id: int, food_id: int, data: dict) -> Food:
    food = get_owned_food(db, owner_id, food_id)
    merged = {k: data.get(k, getattr(food, k)) for k in ("protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g")}
    _validate_nutrition(merged)
    if "category_id" in data:
        _check_category(db, owner_id, data.get("category_id"))
    changed = False
    for k in SCALAR_FIELDS:
        if k in data:
            if k in NUTRITION_FIELDS and D(getattr(food, k)) != D(data[k]) and not (getattr(food, k) is None and data[k] is None):
                changed = True
            setattr(food, k, data[k])
    old_servings = {s.id: s.grams for s in food.servings}
    _apply_children(db, food, data.get("aliases"), data.get("servings"), data.get("extras"))
    if data.get("servings") is not None:
        for s in food.servings:
            if s.id in old_servings and D(old_servings[s.id]) != D(s.grams):
                changed = True
    if data.get("extras") is not None:
        changed = True
    if changed:
        food.version += 1
    db.flush()
    return food


def duplicate_food(db: Session, owner_id: int, food_id: int, *, as_customisation: bool = False) -> Food:
    src = get_food(db, owner_id, food_id)
    copy = Food(
        owner_id=owner_id,
        version=1,
        name=src.name if as_customisation else f"{src.name} (copy)",
        brand=src.brand,
        description=src.description,
        category_id=src.category_id,
        preparation=src.preparation,
        nutrition_basis=src.nutrition_basis,
        energy_kcal=src.energy_kcal,
        protein_g=src.protein_g,
        carbs_g=src.carbs_g,
        fat_g=src.fat_g,
        fiber_g=src.fiber_g,
        sugar_g=src.sugar_g,
        density_g_per_ml=src.density_g_per_ml,
        source_id=src.source_id,
        source_note=src.source_note,
        confidence=src.confidence,
        derived_from_id=src.id if (as_customisation and src.owner_id is None) else None,
        aliases=[FoodAlias(alias=a.alias) for a in src.aliases],
        servings=[FoodServingUnit(name=s.name, grams=s.grams, is_default=s.is_default, position=s.position) for s in src.servings],
        nutrients=[FoodNutrient(nutrient_code=n.nutrient_code, amount_per_100g=n.amount_per_100g) for n in src.nutrients],
    )
    if as_customisation and src.owner_id is None:
        existing = db.scalar(
            select(Food).where(Food.owner_id == owner_id, Food.derived_from_id == src.id, Food.deleted_at.is_(None))
        )
        if existing is not None:
            return get_food(db, owner_id, existing.id)
    db.add(copy)
    db.flush()
    if as_customisation and src.owner_id is None:
        # Carry favourites over to the customised copy
        fav = db.get(UserFoodFavorite, (owner_id, src.id))
        if fav is not None:
            db.add(UserFoodFavorite(owner_id=owner_id, food_id=copy.id))
    return copy


def food_usage(db: Session, food_id: int) -> dict[str, int]:
    return {
        "recipes": db.scalar(select(func.count()).where(RecipeIngredient.food_id == food_id)) or 0,
        "plans": db.scalar(select(func.count()).where(PlannedMealItem.food_id == food_id)) or 0,
        "saved_meals": db.scalar(select(func.count()).where(MealTemplateItem.food_id == food_id)) or 0,
        "log_entries": db.scalar(select(func.count()).where(FoodLogItem.food_id == food_id)) or 0,
    }


def delete_food(db: Session, owner_id: int, food_id: int) -> str:
    """Soft-delete. Journal entries keep their snapshots; recipes/plans still resolve the row."""
    food = get_owned_food(db, owner_id, food_id)
    food.deleted_at = dt.datetime.now(dt.UTC)
    db.execute(UserFoodFavorite.__table__.delete().where(UserFoodFavorite.food_id == food.id))
    db.flush()
    return "deleted"


def set_archived(db: Session, owner_id: int, food_id: int, archived: bool) -> Food:
    food = get_owned_food(db, owner_id, food_id)
    food.is_archived = archived
    db.flush()
    return food


def set_favorite(db: Session, owner_id: int, food_id: int, favorite: bool) -> None:
    get_food(db, owner_id, food_id)
    row = db.get(UserFoodFavorite, (owner_id, food_id))
    if favorite and row is None:
        db.add(UserFoodFavorite(owner_id=owner_id, food_id=food_id))
    elif not favorite and row is not None:
        db.delete(row)
    db.flush()


# --------------------------------------------------------------------------------------
# Alternatives (replacement ranking)
# --------------------------------------------------------------------------------------


def rank_alternatives(
    db: Session,
    owner_id: int,
    target: Nutrients,
    original_grams: Decimal,
    *,
    exclude_food_id: int | None = None,
    category_id: int | None = None,
    mode: str = "energy",
    q: str | None = None,
    only_category: bool = False,
    limit: int = 12,
) -> list[dict]:
    """Rank foods by nutritional similarity to `target` at a matched portion.

    mode="energy": portion matches calories; distance = 2|ΔP| + |ΔC| + |ΔF|.
    mode="protein": portion matches protein; distance = |ΔE|/10 + |ΔC| + |ΔF|.
    """
    E, P, C, F = (target["energy_kcal"], target["protein_g"], target["carbs_g"], target["fat_g"])
    if mode == "protein" and P <= Decimal("0.5"):
        mode = "energy"
    if mode == "energy" and E <= 0:
        return []

    if mode == "energy":
        portion = (E * 100) / Food.energy_kcal
        eligible = Food.energy_kcal > 5
    else:
        portion = (P * 100) / Food.protein_g
        eligible = Food.protein_g > 1
    p_at = Food.protein_g * portion / 100
    c_at = Food.carbs_g * portion / 100
    f_at = Food.fat_g * portion / 100
    e_at = Food.energy_kcal * portion / 100
    if mode == "energy":
        distance = 2 * func.abs(p_at - P) + func.abs(c_at - C) + func.abs(f_at - F)
    else:
        distance = func.abs(e_at - E) / 10 + func.abs(c_at - C) + func.abs(f_at - F)

    max_portion = max(Decimal(4) * D(original_grams), Decimal(600))
    penalty = case((portion < 15, 25), else_=0) + case((portion > max_portion, 25), else_=0)
    bonus = case((Food.category_id == category_id, 3), else_=0) if category_id else 0
    score = distance + penalty - bonus

    excluded_cat_ids = select(FoodCategory.id).where(FoodCategory.slug.in_(EXCLUDED_ALT_CATEGORIES))
    stmt = (
        select(Food.id, portion.label("portion"), score.label("score"), distance.label("distance"))
        .where(visible_clause(owner_id), eligible)
    )
    if exclude_food_id:
        stmt = stmt.where(Food.id != exclude_food_id)
    if category_id and only_category:
        stmt = stmt.where(Food.category_id == category_id)
    elif category_id:
        stmt = stmt.where(or_(Food.category_id == category_id, Food.category_id.not_in(excluded_cat_ids), Food.category_id.is_(None)))
    else:
        stmt = stmt.where(or_(Food.category_id.not_in(excluded_cat_ids), Food.category_id.is_(None)))
    if q:
        like = f"%{q.strip().lower()}%"
        stmt = stmt.where(
            or_(func.lower(Food.name).like(like), Food.id.in_(select(FoodAlias.food_id).where(func.lower(FoodAlias.alias).like(like))))
        )
    rows = db.execute(stmt.order_by(text("score"), Food.id).limit(limit)).all()
    foods = {f.id: f for f in db.scalars(select(Food).where(Food.id.in_([r.id for r in rows])).options(*FOOD_LOAD))}

    scale_ref = 2 * P + C + F + Decimal(1) if mode == "energy" else E / 10 + C + F + Decimal(1)
    out = []
    for r in rows:
        food = foods[r.id]
        portion_g = D(r.portion)
        n = Nutrients({k: D(getattr(food, k)) * portion_g / 100 for k in target.values})
        similarity = max(Decimal(0), Decimal(100) - D(r.distance) / scale_ref * 100)
        out.append({"food": food, "portion_g": portion_g, "nutrients": n, "delta": n - target, "similarity": similarity})
    return out

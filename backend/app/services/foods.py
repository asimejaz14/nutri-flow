"""Food library access: visibility, search, portions, preferences, copy-on-write for system foods."""
from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import and_, case, exists, func, literal, or_, select, update
from sqlalchemy.orm import Session

from app.core.errors import DomainError, not_found
from app.models import (
    DayMealItem, Food, FoodAlias, FoodLogItem, FoodNutrient, FoodServingUnit, MealTemplate, MealTemplateItem,
    PlannedMealItem, Recipe, RecipeIngredient, UserFoodPref,
)
from app.services.nutrition import FoodProfile, Nutrients, food_portion, nutrients_for_grams, recipe_portion, recipe_profile
from app.services.units import ServingDef


# ------------------------------------------------------------------ profiles
def food_per100(food: Food) -> Nutrients:
    extra = {fn.nutrient.code: float(fn.amount_per_100g) for fn in food.nutrients if fn.nutrient is not None}
    return Nutrients(
        kcal=float(food.kcal), protein_g=float(food.protein_g), carbs_g=float(food.carbs_g), fat_g=float(food.fat_g),
        fiber_g=float(food.fiber_g or 0), sugar_g=float(food.sugar_g or 0), extra=extra,
    )


def food_profile(food: Food) -> FoodProfile:
    return FoodProfile(
        per100=food_per100(food),
        servings=tuple(ServingDef(s.name, float(s.grams)) for s in food.servings),
        density_g_per_ml=float(food.density_g_per_ml) if food.density_g_per_ml else None,
    )


def recipe_prof(recipe: Recipe):
    totals = Nutrients(
        kcal=float(recipe.kcal), protein_g=float(recipe.protein_g), carbs_g=float(recipe.carbs_g),
        fat_g=float(recipe.fat_g), fiber_g=float(recipe.fiber_g), sugar_g=float(recipe.sugar_g),
    )
    from app.services.nutrition import RecipeProfile

    yield_w = float(recipe.cooked_weight_g) if recipe.cooked_weight_g else (float(recipe.raw_weight_g) or None)
    return RecipeProfile(totals=totals, servings=float(recipe.servings), yield_weight_g=yield_w)


def resolve_portion(db: Session, user_id: int, *, food_id: int | None, recipe_id: int | None, quantity: float, unit: str):
    """-> (grams | None, Nutrients, display name, Food|None, Recipe|None)"""
    if (food_id is None) == (recipe_id is None):
        raise DomainError("Provide exactly one of food_id or recipe_id")
    if food_id is not None:
        food = get_visible_food(db, user_id, food_id)
        grams, n = food_portion(food_profile(food), quantity, unit)
        return grams, n, food.name, food, None
    recipe = db.get(Recipe, recipe_id)
    if recipe is None or recipe.user_id != user_id:
        raise not_found("Recipe")
    grams, n = recipe_portion(recipe_prof(recipe), quantity, unit)
    return grams, n, recipe.name, None, recipe


def item_nutrients(item) -> Nutrients:
    """Nutrients for a plan/template/day item from its *current* food/recipe data (plans are forward-looking)."""
    try:
        if item.food is not None:
            return food_portion(food_profile(item.food), float(item.quantity), item.unit)[1]
        if item.recipe is not None:
            return recipe_portion(recipe_prof(item.recipe), float(item.quantity), item.unit)[1]
    except DomainError:
        if item.grams and item.food is not None:
            return nutrients_for_grams(food_per100(item.food), float(item.grams))
    return Nutrients()


# ------------------------------------------------------------------ visibility
def visible_foods_clause(user_id: int):
    overridden = select(Food.overrides_food_id).where(Food.user_id == user_id, Food.overrides_food_id.is_not(None))
    return or_(Food.user_id == user_id, and_(Food.user_id.is_(None), Food.id.not_in(overridden)))


def get_visible_food(db: Session, user_id: int, food_id: int, allow_archived: bool = True) -> Food:
    food = db.get(Food, food_id)
    if food is None or (food.user_id is not None and food.user_id != user_id):
        raise not_found("Food")
    if not allow_archived and food.is_archived:
        raise DomainError("This food is archived")
    return food


def search_foods(
    db: Session, user_id: int, *, q: str | None, category_id: int | None = None, scope: str = "all",
    include_archived: bool = False, favorites_only: bool = False, limit: int = 30, offset: int = 0,
):
    pref = (
        select(UserFoodPref.is_favorite, UserFoodPref.use_count, UserFoodPref.last_used_at, UserFoodPref.is_hidden)
        .where(UserFoodPref.user_id == user_id, UserFoodPref.food_id == Food.id)
        .correlate(Food)
    )
    fav = pref.with_only_columns(UserFoodPref.is_favorite).scalar_subquery()
    uses = pref.with_only_columns(UserFoodPref.use_count).scalar_subquery()
    hidden = pref.with_only_columns(UserFoodPref.is_hidden).scalar_subquery()

    stmt = select(Food, func.coalesce(fav, False).label("fav")).where(visible_foods_clause(user_id))
    stmt = stmt.where(func.coalesce(hidden, False).is_(False))
    if not include_archived:
        stmt = stmt.where(Food.is_archived.is_(False))
    if category_id:
        stmt = stmt.where(Food.category_id == category_id)
    if scope == "mine":
        stmt = stmt.where(Food.user_id == user_id)
    elif scope == "system":
        stmt = stmt.where(Food.user_id.is_(None))
    if favorites_only:
        stmt = stmt.where(func.coalesce(fav, False).is_(True))

    order = []
    if q and q.strip():
        ql = q.strip().lower()
        like = f"%{ql}%"
        alias_sim = (
            select(func.max(func.word_similarity(ql, func.lower(FoodAlias.alias))))
            .where(FoodAlias.food_id == Food.id).correlate(Food).scalar_subquery()
        )
        alias_like = exists().where(FoodAlias.food_id == Food.id, func.lower(FoodAlias.alias).like(like))
        score = func.greatest(func.word_similarity(ql, func.lower(Food.name)), func.coalesce(alias_sim, 0))
        stmt = stmt.where(or_(func.lower(Food.name).like(like), alias_like, score > 0.45))
        order = [
            case((func.lower(Food.name).like(f"{ql}%"), 0), (func.lower(Food.name).like(like), 1), else_=2),
            score.desc(),
        ]
    order += [func.coalesce(uses, 0).desc(), func.length(Food.name), Food.name]
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    rows = db.execute(stmt.order_by(*order).limit(limit).offset(offset)).unique().all()
    return total, [(r[0], bool(r[1])) for r in rows]


def recent_foods(db: Session, user_id: int, limit: int = 12):
    rows = db.execute(
        select(Food, UserFoodPref)
        .join(UserFoodPref, and_(UserFoodPref.food_id == Food.id, UserFoodPref.user_id == user_id))
        .where(UserFoodPref.last_used_at.is_not(None), Food.is_archived.is_(False))
        .order_by(UserFoodPref.last_used_at.desc()).limit(limit)
    ).unique().all()
    return rows


def touch_food_use(db: Session, user_id: int, food_id: int, quantity: float, unit: str) -> None:
    pref = db.get(UserFoodPref, (user_id, food_id))
    if pref is None:
        pref = UserFoodPref(user_id=user_id, food_id=food_id, use_count=0)
        db.add(pref)
    pref.use_count = (pref.use_count or 0) + 1
    pref.last_used_at = datetime.now(UTC)
    pref.last_quantity = quantity
    pref.last_unit = unit


def set_pref(db: Session, user_id: int, food_id: int, **fields) -> UserFoodPref:
    pref = db.get(UserFoodPref, (user_id, food_id))
    if pref is None:
        pref = UserFoodPref(user_id=user_id, food_id=food_id, use_count=0)
        db.add(pref)
    for k, v in fields.items():
        setattr(pref, k, v)
    return pref


# ------------------------------------------------------------------ CRUD helpers
FOOD_FIELDS = (
    "name", "brand", "description", "category_id", "preparation", "nutrient_basis", "kcal", "protein_g", "carbs_g",
    "fat_g", "fiber_g", "sugar_g", "density_g_per_ml", "default_unit", "source_ref", "confidence",
)


def _replace_collection(food: Food, attr: str, new: list) -> None:
    """Delete old children before inserting new ones (unique (food_id, lower(name)) indexes)."""
    from sqlalchemy.orm import object_session

    getattr(food, attr).clear()
    sess = object_session(food)
    if sess is not None and food.id is not None:
        sess.flush()
    setattr(food, attr, new)


def _apply(food: Food, data: dict, nutrient_ids: dict[str, int]) -> None:
    for f in FOOD_FIELDS:
        if f in data:
            setattr(food, f, data[f])
    if "aliases" in data and data["aliases"] is not None:
        seen, aliases = set(), []
        for a in data["aliases"]:
            a = a.strip()
            if a and a.lower() not in seen:
                seen.add(a.lower())
                aliases.append(FoodAlias(alias=a))
        _replace_collection(food, "aliases", aliases)
    if "servings" in data and data["servings"] is not None:
        seen, servings = set(), []
        for s in data["servings"]:
            key = s["name"].strip().lower()
            if key in seen:
                raise DomainError(f"Duplicate serving unit '{s['name']}'")
            seen.add(key)
            servings.append(FoodServingUnit(name=s["name"].strip(), label=s.get("label"), grams=s["grams"]))
        _replace_collection(food, "servings", servings)
    if "extra_nutrients" in data and data["extra_nutrients"] is not None:
        rows = []
        for code, amt in data["extra_nutrients"].items():
            if amt is None:
                continue
            if code not in nutrient_ids:
                raise DomainError(f"Unknown nutrient '{code}'")
            rows.append(FoodNutrient(nutrient_id=nutrient_ids[code], amount_per_100g=amt))
        _replace_collection(food, "nutrients", rows)
    if food.protein_g + food.carbs_g + food.fat_g > 100.5:
        raise DomainError("Protein + carbs + fat cannot exceed 100 g per 100 g")


def nutrient_id_map(db: Session) -> dict[str, int]:
    from app.models import Nutrient

    return {n.code: n.id for n in db.scalars(select(Nutrient))}


def create_food(db: Session, user_id: int, data: dict) -> Food:
    food = Food(user_id=user_id, data_quality=data.pop("data_quality", "user") or "user", fiber_g=0)
    _apply(food, data, nutrient_id_map(db))
    db.add(food)
    db.flush()
    return food


def update_food(db: Session, user_id: int, food: Food, data: dict) -> Food:
    """System foods are read-only: editing creates/updates the user's personal override copy."""
    if food.user_id is None:
        copy = db.scalar(select(Food).where(Food.user_id == user_id, Food.overrides_food_id == food.id))
        if copy is None:
            copy = clone_food(food, user_id)
            copy.overrides_food_id = food.id
            copy.data_quality = "user"
            db.add(copy)
        _apply(copy, data, nutrient_id_map(db))
        db.flush()
        _repoint_user_items(db, user_id, food.id, copy.id)
        recalc_dependents(db, copy.id)
        return copy
    if food.user_id != user_id:
        raise not_found("Food")
    _apply(food, data, nutrient_id_map(db))
    if food.data_quality == "reference":
        food.data_quality = "user"
    db.flush()
    recalc_dependents(db, food.id)
    return food


def _repoint_user_items(db: Session, user_id: int, old_id: int, new_id: int) -> None:
    """Forward-looking items (recipes, saved meals, plans, upcoming day meals) follow the user's edited copy.
    Food logs are snapshots and are deliberately NOT touched."""
    from app.models import DayMeal, DietPlan, PlanDay, PlannedMeal

    db.execute(update(RecipeIngredient).where(
        RecipeIngredient.food_id == old_id,
        RecipeIngredient.recipe_id.in_(select(Recipe.id).where(Recipe.user_id == user_id)),
    ).values(food_id=new_id))
    db.execute(update(MealTemplateItem).where(
        MealTemplateItem.food_id == old_id,
        MealTemplateItem.template_id.in_(select(MealTemplate.id).where(MealTemplate.user_id == user_id)),
    ).values(food_id=new_id))
    db.execute(update(PlannedMealItem).where(
        PlannedMealItem.food_id == old_id,
        PlannedMealItem.planned_meal_id.in_(
            select(PlannedMeal.id).join(PlanDay).join(DietPlan).where(DietPlan.user_id == user_id)
        ),
    ).values(food_id=new_id))
    db.execute(update(DayMealItem).where(
        DayMealItem.food_id == old_id,
        DayMealItem.day_meal_id.in_(select(DayMeal.id).where(DayMeal.user_id == user_id, DayMeal.status == "planned")),
    ).values(food_id=new_id))
    db.expire_all()


def clone_food(food: Food, user_id: int) -> Food:
    copy = Food(
        user_id=user_id, name=food.name, brand=food.brand, description=food.description, category_id=food.category_id,
        preparation=food.preparation, nutrient_basis=food.nutrient_basis, kcal=food.kcal, protein_g=food.protein_g,
        carbs_g=food.carbs_g, fat_g=food.fat_g, fiber_g=food.fiber_g, sugar_g=food.sugar_g,
        density_g_per_ml=food.density_g_per_ml, default_unit=food.default_unit, source_id=food.source_id,
        source_ref=food.source_ref, data_quality=food.data_quality, confidence=food.confidence,
    )
    copy.aliases = [FoodAlias(alias=a.alias) for a in food.aliases]
    copy.servings = [FoodServingUnit(name=s.name, label=s.label, grams=s.grams) for s in food.servings]
    copy.nutrients = [FoodNutrient(nutrient_id=n.nutrient_id, amount_per_100g=n.amount_per_100g) for n in food.nutrients]
    return copy


def duplicate_food(db: Session, user_id: int, food: Food) -> Food:
    copy = clone_food(food, user_id)
    copy.name = f"{food.name} (copy)"
    copy.duplicated_from_id = food.id
    if copy.data_quality == "reference":
        copy.data_quality = "user"
    db.add(copy)
    db.flush()
    return copy


def food_is_referenced(db: Session, food_id: int) -> bool:
    for model in (RecipeIngredient, MealTemplateItem, PlannedMealItem, DayMealItem, FoodLogItem):
        if db.scalar(select(literal(1)).where(model.food_id == food_id).limit(1)):
            return True
    return bool(db.scalar(select(literal(1)).where(Food.overrides_food_id == food_id).limit(1)))


def delete_food(db: Session, user_id: int, food: Food) -> str:
    """Hard-delete only unreferenced custom foods; otherwise archive so history stays intact."""
    if food.user_id is None:
        set_pref(db, user_id, food.id, is_hidden=True)
        return "hidden"
    if food.user_id != user_id:
        raise not_found("Food")
    if food_is_referenced(db, food.id):
        food.is_archived = True
        return "archived"
    db.delete(food)
    return "deleted"


# ------------------------------------------------------------------ cached totals
def recalc_recipe(recipe: Recipe) -> None:
    ns, gs = [], []
    for ing in recipe.ingredients:
        try:
            grams, n = food_portion(food_profile(ing.food), float(ing.quantity), ing.unit)
        except DomainError:
            grams = float(ing.grams)
            n = nutrients_for_grams(food_per100(ing.food), grams)
        ing.grams = grams
        ns.append(n)
        gs.append(grams)
    prof = recipe_profile(ns, gs, float(recipe.servings), float(recipe.cooked_weight_g) if recipe.cooked_weight_g else None)
    for k, v in prof.totals.as_dict().items():
        setattr(recipe, k, v)
    recipe.raw_weight_g = sum(gs)


def recalc_template(tpl: MealTemplate) -> None:
    acc = Nutrients()
    for it in tpl.items:
        acc = acc + item_nutrients(it)
    for k, v in acc.as_dict().items():
        setattr(tpl, k, v)


def recalc_dependents(db: Session, food_id: int) -> None:
    for r in db.scalars(select(Recipe).join(RecipeIngredient).where(RecipeIngredient.food_id == food_id).distinct()):
        db.refresh(r)
        recalc_recipe(r)
        for t in db.scalars(select(MealTemplate).join(MealTemplateItem).where(MealTemplateItem.recipe_id == r.id).distinct()):
            recalc_template(t)
    for t in db.scalars(select(MealTemplate).join(MealTemplateItem).where(MealTemplateItem.food_id == food_id).distinct()):
        db.refresh(t)
        recalc_template(t)

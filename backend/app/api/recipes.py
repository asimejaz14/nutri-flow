

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.deps import DB, CurrentUser
from app.api.serializers import recipe_out, template_out
from app.core.errors import not_found
from app.models import MealTemplate, MealTemplateItem, Recipe, RecipeIngredient
from app.services.foods import get_visible_food, recalc_recipe, recalc_template, resolve_portion
from app.services.units import to_grams

router = APIRouter(tags=["recipes"])


class IngredientIn(BaseModel):
    food_id: int
    quantity: float = Field(gt=0)
    unit: str = "g"
    note: str | None = Field(default=None, max_length=200)


class RecipeIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = None
    instructions: str | None = None
    servings: float = Field(default=1, gt=0, le=200)
    cooked_weight_g: float | None = Field(default=None, gt=0, le=50000)
    ingredients: list[IngredientIn] = Field(default_factory=list)


def _owned_recipe(db, user_id, rid) -> Recipe:
    r = db.get(Recipe, rid)
    if r is None or r.user_id != user_id:
        raise not_found("Recipe")
    return r


def _apply_recipe(db, user_id: int, r: Recipe, body: RecipeIn):
    r.name, r.description, r.instructions = body.name.strip(), body.description, body.instructions
    r.servings, r.cooked_weight_g = body.servings, body.cooked_weight_g
    ings = []
    for pos, i in enumerate(body.ingredients):
        f = get_visible_food(db, user_id, i.food_id)
        from app.services.foods import food_profile
        prof = food_profile(f)
        grams = to_grams(i.quantity, i.unit, servings=prof.servings, density_g_per_ml=prof.density_g_per_ml)
        ings.append(RecipeIngredient(food_id=f.id, quantity=i.quantity, unit=i.unit, grams=grams, position=pos, note=i.note))
    r.ingredients = ings
    db.flush()
    for ing in r.ingredients:
        db.refresh(ing)
    recalc_recipe(r)


@router.get("/recipes")
def list_recipes(user: CurrentUser, db: DB, q: str | None = None, include_archived: bool = False):
    stmt = select(Recipe).where(Recipe.user_id == user.id)
    if not include_archived:
        stmt = stmt.where(Recipe.is_archived.is_(False))
    if q:
        stmt = stmt.where(Recipe.name.ilike(f"%{q}%"))
    return [recipe_out(r, full=False) for r in db.scalars(stmt.order_by(Recipe.updated_at.desc()))]


@router.get("/recipes/{rid}")
def get_recipe(rid: int, user: CurrentUser, db: DB):
    return recipe_out(_owned_recipe(db, user.id, rid))


@router.post("/recipes", status_code=201)
def create_recipe(body: RecipeIn, user: CurrentUser, db: DB):
    r = Recipe(user_id=user.id, name=body.name)
    db.add(r)
    _apply_recipe(db, user.id, r, body)
    db.commit()
    return recipe_out(r)


@router.put("/recipes/{rid}")
def update_recipe(rid: int, body: RecipeIn, user: CurrentUser, db: DB):
    r = _owned_recipe(db, user.id, rid)
    _apply_recipe(db, user.id, r, body)
    for t in db.scalars(select(MealTemplate).join(MealTemplateItem).where(MealTemplateItem.recipe_id == r.id).distinct()):
        recalc_template(t)
    db.commit()
    return recipe_out(r)


@router.post("/recipes/{rid}/duplicate", status_code=201)
def duplicate_recipe(rid: int, user: CurrentUser, db: DB):
    src = _owned_recipe(db, user.id, rid)
    r = Recipe(user_id=user.id, name=f"{src.name} (copy)", description=src.description, instructions=src.instructions,
               servings=src.servings, cooked_weight_g=src.cooked_weight_g, duplicated_from_id=src.id)
    r.ingredients = [RecipeIngredient(food_id=i.food_id, quantity=i.quantity, unit=i.unit, grams=i.grams, position=i.position, note=i.note)
                     for i in src.ingredients]
    db.add(r)
    db.flush()
    for ing in r.ingredients:
        db.refresh(ing)
    recalc_recipe(r)
    db.commit()
    return recipe_out(r)


@router.post("/recipes/{rid}/archive")
def archive_recipe(rid: int, user: CurrentUser, db: DB, archived: bool = True):
    _owned_recipe(db, user.id, rid).is_archived = archived
    db.commit()
    return {"ok": True}


@router.delete("/recipes/{rid}")
def delete_recipe(rid: int, user: CurrentUser, db: DB):
    from sqlalchemy import literal
    from app.models import DayMealItem, PlannedMealItem
    r = _owned_recipe(db, user.id, rid)
    used = any(db.scalar(select(literal(1)).where(m.recipe_id == rid).limit(1)) for m in (MealTemplateItem, PlannedMealItem, DayMealItem))
    if used:
        r.is_archived = True
        db.commit()
        return {"result": "archived"}
    db.delete(r)  # journal entries keep their snapshot (recipe_id SET NULL)
    db.commit()
    return {"result": "deleted"}


# ------------------------------------------------------------------ saved meals (meal templates)
class TemplateItemIn(BaseModel):
    food_id: int | None = None
    recipe_id: int | None = None
    quantity: float = Field(gt=0)
    unit: str = "g"


class TemplateIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = None
    meal_category_id: int | None = None
    items: list[TemplateItemIn] = Field(default_factory=list)


def _owned_tpl(db, user_id, tid) -> MealTemplate:
    t = db.get(MealTemplate, tid)
    if t is None or t.user_id != user_id:
        raise not_found("Saved meal")
    return t


def _apply_tpl(db, user_id, t: MealTemplate, body: TemplateIn):
    t.name, t.description, t.meal_category_id = body.name.strip(), body.description, body.meal_category_id
    items = []
    for pos, i in enumerate(body.items):
        grams, *_ = resolve_portion(db, user_id, food_id=i.food_id, recipe_id=i.recipe_id, quantity=i.quantity, unit=i.unit)
        items.append(MealTemplateItem(food_id=i.food_id, recipe_id=i.recipe_id, quantity=i.quantity, unit=i.unit, grams=grams, position=pos))
    t.items = items
    db.flush()
    for it in t.items:
        db.refresh(it)
    recalc_template(t)


@router.get("/meal-templates")
def list_templates(user: CurrentUser, db: DB, include_archived: bool = False):
    stmt = select(MealTemplate).where(MealTemplate.user_id == user.id)
    if not include_archived:
        stmt = stmt.where(MealTemplate.is_archived.is_(False))
    return [template_out(t) for t in db.scalars(stmt.order_by(MealTemplate.updated_at.desc()))]


@router.get("/meal-templates/{tid}")
def get_template(tid: int, user: CurrentUser, db: DB):
    return template_out(_owned_tpl(db, user.id, tid))


@router.post("/meal-templates", status_code=201)
def create_template(body: TemplateIn, user: CurrentUser, db: DB):
    t = MealTemplate(user_id=user.id, name=body.name)
    db.add(t)
    _apply_tpl(db, user.id, t, body)
    db.commit()
    return template_out(t)


@router.put("/meal-templates/{tid}")
def update_template(tid: int, body: TemplateIn, user: CurrentUser, db: DB):
    t = _owned_tpl(db, user.id, tid)
    _apply_tpl(db, user.id, t, body)
    db.commit()
    return template_out(t)


@router.post("/meal-templates/{tid}/duplicate", status_code=201)
def duplicate_template(tid: int, user: CurrentUser, db: DB):
    src = _owned_tpl(db, user.id, tid)
    body = TemplateIn(name=f"{src.name} (copy)", description=src.description, meal_category_id=src.meal_category_id,
                      items=[TemplateItemIn(food_id=i.food_id, recipe_id=i.recipe_id, quantity=float(i.quantity), unit=i.unit) for i in src.items])
    return create_template(body, user, db)


@router.delete("/meal-templates/{tid}")
def delete_template(tid: int, user: CurrentUser, db: DB):
    db.delete(_owned_tpl(db, user.id, tid))
    db.commit()
    return {"result": "deleted"}



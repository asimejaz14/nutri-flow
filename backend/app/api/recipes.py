from decimal import Decimal

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field

from app.deps import DB, CurrentUser
from app.schemas.common import ItemIn
from app.services import items as item_svc
from app.services import recipes as recipe_svc

router = APIRouter(tags=["recipes"])


class IngredientIn(ItemIn):
    note: str | None = Field(default=None, max_length=200)


class RecipeIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    instructions: str | None = Field(default=None, max_length=20000)
    servings: Decimal = Field(gt=0, le=1000)
    cooked_weight_g: Decimal | None = Field(default=None, gt=0, lt=100000)
    ingredients: list[IngredientIn] | None = Field(default=None, max_length=200)


@router.get("/recipes")
def list_recipes(user: CurrentUser, db: DB, q: str | None = Query(default=None, max_length=100), archived: bool = False):
    return [item_svc.serialize_recipe(r, detail=False) for r in recipe_svc.list_recipes(db, user.id, q, include_archived=archived)]


@router.post("/recipes")
def create_recipe(data: RecipeIn, user: CurrentUser, db: DB):
    r = recipe_svc.save_recipe(db, user.id, data)
    db.commit()
    return item_svc.serialize_recipe(r)


@router.post("/recipes/preview")
def preview_recipe(data: RecipeIn, user: CurrentUser, db: DB):
    """Calculate nutrition for an unsaved recipe draft (rolled back, nothing is stored)."""
    try:
        r = recipe_svc.save_recipe(db, user.id, data)
        return item_svc.serialize_recipe(r)
    finally:
        db.rollback()


@router.get("/recipes/{recipe_id}")
def get_recipe(recipe_id: int, user: CurrentUser, db: DB):
    r = item_svc.get_recipe(db, user.id, recipe_id, allow_deleted=True)
    out = item_svc.serialize_recipe(r)
    out["usage"] = recipe_svc.recipe_usage(db, recipe_id)
    out["deleted"] = r.deleted_at is not None
    return out


@router.put("/recipes/{recipe_id}")
def update_recipe(recipe_id: int, data: RecipeIn, user: CurrentUser, db: DB):
    r = recipe_svc.save_recipe(db, user.id, data, recipe_id)
    db.commit()
    return item_svc.serialize_recipe(r)


@router.post("/recipes/{recipe_id}/duplicate")
def duplicate_recipe(recipe_id: int, user: CurrentUser, db: DB):
    r = recipe_svc.duplicate_recipe(db, user.id, recipe_id)
    db.commit()
    return item_svc.serialize_recipe(r)


@router.post("/recipes/{recipe_id}/archive")
def archive_recipe(recipe_id: int, user: CurrentUser, db: DB, archived: bool = True):
    recipe_svc.set_recipe_archived(db, user.id, recipe_id, archived)
    db.commit()
    return {"ok": True}


@router.delete("/recipes/{recipe_id}")
def delete_recipe(recipe_id: int, user: CurrentUser, db: DB):
    usage = recipe_svc.recipe_usage(db, recipe_id)
    recipe_svc.delete_recipe(db, user.id, recipe_id)
    db.commit()
    return {"ok": True, "usage": usage}


# ---------------- saved meals ----------------


class SavedMealIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    meal_category_id: int | None = None
    items: list[ItemIn] | None = Field(default=None, max_length=100)


@router.get("/saved-meals")
def list_saved_meals(user: CurrentUser, db: DB, archived: bool = False):
    return [recipe_svc.serialize_saved_meal(t) for t in recipe_svc.list_saved_meals(db, user.id, include_archived=archived)]


@router.post("/saved-meals")
def create_saved_meal(data: SavedMealIn, user: CurrentUser, db: DB):
    t = recipe_svc.save_saved_meal(db, user.id, data)
    db.commit()
    return recipe_svc.serialize_saved_meal(t)


class FromLogIn(BaseModel):
    log_id: int
    name: str = Field(min_length=1, max_length=200)


@router.post("/saved-meals/from-log")
def saved_meal_from_log(data: FromLogIn, user: CurrentUser, db: DB):
    t = recipe_svc.saved_meal_from_log(db, user.id, data.log_id, data.name)
    db.commit()
    return recipe_svc.serialize_saved_meal(t)


@router.get("/saved-meals/{meal_id}")
def get_saved_meal(meal_id: int, user: CurrentUser, db: DB):
    return recipe_svc.serialize_saved_meal(recipe_svc.get_saved_meal(db, user.id, meal_id))


@router.put("/saved-meals/{meal_id}")
def update_saved_meal(meal_id: int, data: SavedMealIn, user: CurrentUser, db: DB):
    t = recipe_svc.save_saved_meal(db, user.id, data, meal_id)
    db.commit()
    return recipe_svc.serialize_saved_meal(t)


@router.post("/saved-meals/{meal_id}/duplicate")
def duplicate_saved_meal(meal_id: int, user: CurrentUser, db: DB):
    src = recipe_svc.get_saved_meal(db, user.id, meal_id)

    class _Data:
        name = f"{src.name} (copy)"
        description = src.description
        meal_category_id = src.meal_category_id
        items = [
            ItemIn(food_id=i.food_id, recipe_id=i.recipe_id, quantity=i.quantity, unit=i.unit, serving_unit_id=i.serving_unit_id) for i in src.items
        ]

    t = recipe_svc.save_saved_meal(db, user.id, _Data)
    db.commit()
    return recipe_svc.serialize_saved_meal(t)


@router.post("/saved-meals/{meal_id}/archive")
def archive_saved_meal(meal_id: int, user: CurrentUser, db: DB, archived: bool = True):
    t = recipe_svc.get_saved_meal(db, user.id, meal_id)
    t.is_archived = archived
    db.commit()
    return {"ok": True}


@router.delete("/saved-meals/{meal_id}")
def delete_saved_meal(meal_id: int, user: CurrentUser, db: DB):
    t = recipe_svc.get_saved_meal(db, user.id, meal_id)
    db.delete(t)
    db.commit()
    return {"ok": True}

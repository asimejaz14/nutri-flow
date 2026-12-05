from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field, model_validator

from app.deps import DB, CurrentUser
from app.errors import BadRequest
from app.services import foods as food_svc
from app.services import items as item_svc
from app.services.nutrition import D, UnitConversionError, food_grams, food_nutrients, recipe_portion_nutrients

router = APIRouter(prefix="/foods", tags=["foods"])

Preparation = Literal["raw", "cooked", "boiled", "grilled", "fried", "baked", "roasted", "steamed", "dried", "prepared", "as_sold"]
Basis = Literal["raw_weight", "cooked_weight", "as_sold", "prepared"]


class ServingIn(BaseModel):
    id: int | None = None
    name: str = Field(min_length=1, max_length=60)
    grams: Decimal = Field(gt=0, lt=100000)
    is_default: bool = False


class FoodIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    brand: str | None = Field(default=None, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    category_id: int | None = None
    preparation: Preparation = "raw"
    nutrition_basis: Basis = "raw_weight"
    energy_kcal: Decimal = Field(ge=0, le=950)
    protein_g: Decimal = Field(ge=0, le=100)
    carbs_g: Decimal = Field(ge=0, le=100)
    fat_g: Decimal = Field(ge=0, le=100)
    fiber_g: Decimal = Field(default=Decimal(0), ge=0, le=100)
    sugar_g: Decimal = Field(default=Decimal(0), ge=0, le=100)
    density_g_per_ml: Decimal | None = Field(default=None, gt=0, lt=5)
    source_note: str | None = Field(default=None, max_length=1000)
    confidence: Literal["verified", "reference", "estimate"] = "estimate"
    aliases: list[str] = Field(default_factory=list, max_length=40)
    servings: list[ServingIn] = Field(default_factory=list, max_length=40)
    extras: dict[str, Decimal | None] = Field(default_factory=dict)


@router.get("")
def search(
    user: CurrentUser,
    db: DB,
    q: str | None = Query(default=None, max_length=100),
    category_id: int | None = None,
    scope: Literal["all", "mine", "system", "favorites", "archived"] = "all",
    limit: int = Query(default=30, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
):
    foods, total = food_svc.search_foods(db, user.id, q, category_id=category_id, scope=scope, limit=limit, offset=offset)
    favs = food_svc.favorite_ids(db, user.id)
    last = food_svc.last_used_portion(db, user.id, [f.id for f in foods])
    return {"total": total, "items": [item_svc.serialize_food(f, favs, last.get(f.id)) for f in foods]}


@router.get("/quick")
def quick(user: CurrentUser, db: DB):
    """Favourites and recently logged foods, with the last portion used — powers one-tap logging."""
    favs = food_svc.favorite_ids(db, user.id)
    recent = food_svc.recent_foods(db, user.id, 12)
    fav_foods, _ = food_svc.search_foods(db, user.id, None, scope="favorites", limit=24)
    last = food_svc.last_used_portion(db, user.id, [f.id for f in recent + fav_foods])
    return {
        "recent": [item_svc.serialize_food(f, favs, last.get(f.id)) for f in recent],
        "favorites": [item_svc.serialize_food(f, favs, last.get(f.id)) for f in fav_foods],
    }


@router.post("")
def create(data: FoodIn, user: CurrentUser, db: DB):
    food = food_svc.create_food(db, user.id, data.model_dump(exclude={"servings"}) | {"servings": [s.model_dump() for s in data.servings]})
    db.commit()
    return item_svc.serialize_food(food_svc.get_food(db, user.id, food.id), detail=True)


@router.get("/{food_id}")
def detail(food_id: int, user: CurrentUser, db: DB):
    food = food_svc.get_food(db, user.id, food_id, allow_deleted=True)
    out = item_svc.serialize_food(food, food_svc.favorite_ids(db, user.id), detail=True)
    out["usage"] = food_svc.food_usage(db, food.id)
    out["deleted"] = food.deleted_at is not None
    return out


@router.put("/{food_id}")
def update(food_id: int, data: FoodIn, user: CurrentUser, db: DB):
    food = food_svc.update_food(db, user.id, food_id, data.model_dump(exclude={"servings"}) | {"servings": [s.model_dump() for s in data.servings]})
    db.commit()
    return item_svc.serialize_food(food_svc.get_food(db, user.id, food.id), food_svc.favorite_ids(db, user.id), detail=True)


@router.post("/{food_id}/duplicate")
def duplicate(food_id: int, user: CurrentUser, db: DB, customise: bool = False):
    food = food_svc.duplicate_food(db, user.id, food_id, as_customisation=customise)
    db.commit()
    return item_svc.serialize_food(food_svc.get_food(db, user.id, food.id), food_svc.favorite_ids(db, user.id), detail=True)


@router.post("/{food_id}/archive")
def archive(food_id: int, user: CurrentUser, db: DB, archived: bool = True):
    food_svc.set_archived(db, user.id, food_id, archived)
    db.commit()
    return {"ok": True, "archived": archived}


@router.delete("/{food_id}")
def delete(food_id: int, user: CurrentUser, db: DB):
    usage = food_svc.food_usage(db, food_id)
    food_svc.delete_food(db, user.id, food_id)
    db.commit()
    return {"ok": True, "usage": usage}


@router.put("/{food_id}/favorite")
def favorite(food_id: int, user: CurrentUser, db: DB, favorite: bool = True):
    food_svc.set_favorite(db, user.id, food_id, favorite)
    db.commit()
    return {"ok": True, "favorite": favorite}


class PortionIn(BaseModel):
    quantity: Decimal = Field(gt=0)
    unit: str
    serving_unit_id: int | None = None


@router.post("/{food_id}/portion")
def portion(food_id: int, data: PortionIn, user: CurrentUser, db: DB):
    """Preview nutrition for a quantity of a food (no data is written)."""
    food = food_svc.get_food(db, user.id, food_id)
    try:
        grams = food_grams(food, data.quantity, data.unit, data.serving_unit_id)
    except UnitConversionError as exc:
        raise BadRequest(str(exc)) from exc
    n = food_nutrients(food, grams)
    return {"grams": grams, "nutrients": dict(n.values), "extras": n.extras}


class AlternativesIn(BaseModel):
    food_id: int | None = None
    recipe_id: int | None = None
    quantity: Decimal = Field(gt=0)
    unit: str
    serving_unit_id: int | None = None
    mode: Literal["energy", "protein"] = "energy"
    same_category: bool = False
    q: str | None = Field(default=None, max_length=100)
    limit: int = Field(default=12, ge=1, le=40)

    @model_validator(mode="after")
    def _one(self):
        if (self.food_id is None) == (self.recipe_id is None):
            raise ValueError("Provide food_id or recipe_id")
        return self


@router.post("/alternatives")
def alternatives(data: AlternativesIn, user: CurrentUser, db: DB):
    """Foods ranked by nutritional similarity to an item, with a matched portion for each."""
    food, recipe = item_svc.resolve_ref(db, user.id, data.food_id, data.recipe_id)
    grams = item_svc.resolve_quantity(food, recipe, data.quantity, data.unit, data.serving_unit_id)
    if food is not None:
        target = food_nutrients(food, grams)
        category_id = food.category_id
    else:
        target = recipe_portion_nutrients(recipe, D(data.quantity), data.unit)
        category_id = None
    ranked = food_svc.rank_alternatives(
        db,
        user.id,
        target,
        grams,
        exclude_food_id=food.id if food else None,
        category_id=category_id,
        only_category=data.same_category,
        mode=data.mode,
        q=data.q,
        limit=data.limit,
    )
    favs = food_svc.favorite_ids(db, user.id)
    out = []
    for r in ranked:
        f = r["food"]
        default = next((s for s in f.servings if s.is_default), None)
        suggestion = {"quantity": r["portion_g"], "unit": "g", "serving_unit_id": None}
        if default is not None:
            qty = r["portion_g"] / D(default.grams)
            rounded = max(Decimal("0.25"), (qty * 4).quantize(Decimal(1)) / 4)
            suggestion = {"quantity": rounded, "unit": default.name, "serving_unit_id": default.id, "grams": rounded * D(default.grams)}
        out.append(
            {
                "food": item_svc.serialize_food(f, favs),
                "portion_g": r["portion_g"],
                "suggested": suggestion,
                "nutrients": dict(r["nutrients"].values),
                "delta": dict(r["delta"].values),
                "similarity": r["similarity"],
            }
        )
    return {"original": {"grams": grams, "nutrients": dict(target.values)}, "mode": data.mode, "items": out}



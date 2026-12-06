from typing import Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select

from app.api.deps import DB, CurrentUser
from app.api.serializers import food_brief, food_full, nut

from app.models import Food, UserFoodPref
from app.services import foods as svc
from app.services.nutrition import food_portion
from app.services.similarity import Candidate, rank_alternatives

router = APIRouter(prefix="/foods", tags=["foods"])
Prep = Literal["raw", "cooked", "boiled", "grilled", "fried", "baked", "roasted", "steamed", "dried", "prepared", "other"]


class ServingIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    label: str | None = Field(default=None, max_length=80)
    grams: float = Field(gt=0, le=5000)


class FoodIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    brand: str | None = Field(default=None, max_length=120)
    description: str | None = None
    category_id: int | None = None
    preparation: Prep = "raw"
    nutrient_basis: Literal["raw", "cooked", "as_sold"] = "as_sold"
    kcal: float = Field(ge=0, le=950)
    protein_g: float = Field(ge=0, le=100)
    carbs_g: float = Field(ge=0, le=100)
    fat_g: float = Field(ge=0, le=100)
    fiber_g: float = Field(default=0, ge=0, le=100)
    sugar_g: float | None = Field(default=None, ge=0, le=100)
    density_g_per_ml: float | None = Field(default=None, gt=0.2, le=3)
    default_unit: str | None = None
    source_ref: str | None = Field(default=None, max_length=300)
    confidence: Literal["high", "medium", "low"] = "medium"
    data_quality: Literal["user", "estimate"] = "user"
    aliases: list[str] | None = None
    servings: list[ServingIn] | None = None
    extra_nutrients: dict[str, float | None] | None = None

    @model_validator(mode="after")
    def check(self):
        if self.protein_g + self.carbs_g + self.fat_g > 100.5:
            raise ValueError("Protein + carbs + fat cannot exceed 100 g per 100 g")
        if self.fiber_g > self.carbs_g + 0.01:
            raise ValueError("Fibre cannot exceed total carbohydrate")
        if self.sugar_g is not None and self.sugar_g > self.carbs_g + 0.01:
            raise ValueError("Sugar cannot exceed total carbohydrate")
        return self


class FoodPatch(FoodIn):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    kcal: float | None = Field(default=None, ge=0, le=950)
    protein_g: float | None = Field(default=None, ge=0, le=100)
    carbs_g: float | None = Field(default=None, ge=0, le=100)
    fat_g: float | None = Field(default=None, ge=0, le=100)

    @model_validator(mode="after")
    def check(self):
        return self


class PrefIn(BaseModel):
    is_favorite: bool | None = None
    is_hidden: bool | None = None


def _fav(db, user_id, food_id) -> bool:
    p = db.get(UserFoodPref, (user_id, food_id))
    return bool(p and p.is_favorite)


@router.get("")
def search(user: CurrentUser, db: DB, q: str | None = None, category_id: int | None = None,
           scope: Literal["all", "mine", "system"] = "all", favorites: bool = False, include_archived: bool = False,
           limit: int = Query(30, le=100), offset: int = 0):
    total, rows = svc.search_foods(db, user.id, q=q, category_id=category_id, scope=scope, favorites_only=favorites,
                                   include_archived=include_archived, limit=limit, offset=offset)
    return {"total": total, "items": [food_brief(f, fav) for f, fav in rows]}


@router.get("/recent")
def recent(user: CurrentUser, db: DB, limit: int = Query(12, le=50)):
    out = []
    for f, p in svc.recent_foods(db, user.id, limit):
        d = food_brief(f, p.is_favorite)
        d["last_quantity"] = float(p.last_quantity) if p.last_quantity else None
        d["last_unit"] = p.last_unit
        d["use_count"] = p.use_count
        out.append(d)
    return out


@router.get("/{food_id}")
def get_food(food_id: int, user: CurrentUser, db: DB):
    f = svc.get_visible_food(db, user.id, food_id)
    return food_full(f, _fav(db, user.id, f.id))


@router.post("", status_code=201)
def create(body: FoodIn, user: CurrentUser, db: DB):
    data = body.model_dump()
    data["servings"] = [s.model_dump() for s in body.servings] if body.servings else []
    f = svc.create_food(db, user.id, data)
    db.commit()
    return food_full(f)


@router.patch("/{food_id}")
def update(food_id: int, body: FoodPatch, user: CurrentUser, db: DB):
    f = svc.get_visible_food(db, user.id, food_id)
    data = body.model_dump(exclude_unset=True)
    if "servings" in data and data["servings"] is not None:
        data["servings"] = [s.model_dump() for s in body.servings]
    out = svc.update_food(db, user.id, f, data)
    db.commit()
    db.refresh(out)
    return food_full(out, _fav(db, user.id, out.id))


@router.post("/{food_id}/duplicate", status_code=201)
def duplicate(food_id: int, user: CurrentUser, db: DB):
    f = svc.duplicate_food(db, user.id, svc.get_visible_food(db, user.id, food_id))
    db.commit()
    return food_full(f)


@router.post("/{food_id}/archive")
def archive(food_id: int, user: CurrentUser, db: DB, archived: bool = True):
    f = svc.get_visible_food(db, user.id, food_id)
    if f.user_id is None:
        svc.set_pref(db, user.id, f.id, is_hidden=archived)
    else:
        f.is_archived = archived
    db.commit()
    return {"ok": True, "archived": archived}


@router.delete("/{food_id}")
def delete(food_id: int, user: CurrentUser, db: DB):
    result = svc.delete_food(db, user.id, svc.get_visible_food(db, user.id, food_id))
    db.commit()
    return {"result": result}


@router.put("/{food_id}/pref")
def set_pref(food_id: int, body: PrefIn, user: CurrentUser, db: DB):
    svc.get_visible_food(db, user.id, food_id)
    p = svc.set_pref(db, user.id, food_id, **body.model_dump(exclude_none=True))
    db.commit()
    return {"is_favorite": p.is_favorite, "is_hidden": p.is_hidden}


@router.get("/{food_id}/portion")
def portion(food_id: int, user: CurrentUser, db: DB, quantity: float = Query(gt=0), unit: str = "g"):
    f = svc.get_visible_food(db, user.id, food_id)
    grams, n = food_portion(svc.food_profile(f), quantity, unit)
    return {"grams": grams, "nutrients": nut(n, extra=True)}


@router.get("/{food_id}/alternatives")
def alternatives(food_id: int, user: CurrentUser, db: DB, quantity: float = Query(100, gt=0), unit: str = "g",
                 same_category: bool = False, limit: int = Query(12, le=40)):
    f = svc.get_visible_food(db, user.id, food_id)
    grams, original = food_portion(svc.food_profile(f), quantity, unit)
    return rank_for(db, user.id, original, f.category_id, exclude_id=f.id, same_category=same_category, limit=limit,
                    original_grams=grams, original_basis=f.nutrient_basis)


PANTRY_SLUGS = {"flours", "oils-fats", "spices-condiments"}


def rank_for(db, user_id: int, original, category_id, *, exclude_id: int | None, same_category: bool, limit: int,
             original_grams: float | None = None, original_basis: str | None = None):
    stmt = select(Food).where(svc.visible_foods_clause(user_id), Food.is_archived.is_(False), Food.kcal > 0)
    if exclude_id:
        stmt = stmt.where(Food.id != exclude_id)
    if same_category and category_id:
        stmt = stmt.where(Food.category_id == category_id)
    foods = {f.id: f for f in db.scalars(stmt).unique()}
    cands = [Candidate(f.id, f.name, f.category_id, svc.food_per100(f), f.nutrient_basis,
                       bool(f.category and f.category.slug in PANTRY_SLUGS)) for f in foods.values()]
    ranked = rank_alternatives(original, category_id, cands, limit=limit, original_grams=original_grams, original_basis=original_basis)
    return {"original": nut(original), "items": [
        {"food": food_brief(foods[r.food_id]), "suggested_quantity": r.suggested_grams, "suggested_unit": "g",
         "nutrients": nut(r.nutrients), "delta": nut(r.delta), "score": r.score} for r in ranked]}



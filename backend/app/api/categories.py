import re
from datetime import time

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select

from app.api.deps import DB, CurrentUser
from app.core.errors import DomainError, not_found
from app.models import Food, FoodCategory, MealCategory

router = APIRouter(tags=["categories"])


def slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:60] or "category"


class CategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    default_time: time | None = None
    position: int | None = None


@router.get("/food-categories")
def food_categories(user: CurrentUser, db: DB):
    counts = dict(db.execute(select(Food.category_id, func.count()).where(or_(Food.user_id.is_(None), Food.user_id == user.id),
                                                                       Food.is_archived.is_(False)).group_by(Food.category_id)).all())
    rows = db.scalars(select(FoodCategory).where(or_(FoodCategory.user_id.is_(None), FoodCategory.user_id == user.id))
                      .order_by(FoodCategory.user_id.nulls_first(), FoodCategory.position, FoodCategory.name))
    return [{"id": c.id, "name": c.name, "slug": c.slug, "is_system": c.user_id is None, "food_count": counts.get(c.id, 0)} for c in rows]


@router.post("/food-categories", status_code=201)
def create_food_category(body: CategoryIn, user: CurrentUser, db: DB):
    slug = slugify(body.name)
    if db.scalar(select(FoodCategory.id).where(FoodCategory.slug == slug, or_(FoodCategory.user_id.is_(None), FoodCategory.user_id == user.id))):
        raise DomainError("A category with this name already exists")
    c = FoodCategory(user_id=user.id, name=body.name.strip(), slug=slug, position=100)
    db.add(c)
    db.commit()
    return {"id": c.id, "name": c.name, "slug": c.slug, "is_system": False, "food_count": 0}


@router.patch("/food-categories/{cid}")
def rename_food_category(cid: int, body: CategoryIn, user: CurrentUser, db: DB):
    c = db.get(FoodCategory, cid)
    if c is None or c.user_id != user.id:
        raise not_found("Category")
    c.name = body.name.strip()
    db.commit()
    return {"id": c.id, "name": c.name}


@router.delete("/food-categories/{cid}")
def delete_food_category(cid: int, user: CurrentUser, db: DB):
    c = db.get(FoodCategory, cid)
    if c is None or c.user_id != user.id:
        raise not_found("Category")
    db.delete(c)  # foods keep existing; category_id is SET NULL
    db.commit()
    return {"ok": True}


def meal_cat_out(c: MealCategory) -> dict:
    return {"id": c.id, "name": c.name, "slug": c.slug, "position": c.position, "is_archived": c.is_archived,
            "default_time": c.default_time.strftime("%H:%M") if c.default_time else None}


@router.get("/meal-categories")
def meal_categories(user: CurrentUser, db: DB, include_archived: bool = False):
    stmt = select(MealCategory).where(MealCategory.user_id == user.id)
    if not include_archived:
        stmt = stmt.where(MealCategory.is_archived.is_(False))
    return [meal_cat_out(c) for c in db.scalars(stmt.order_by(MealCategory.position, MealCategory.id))]


@router.post("/meal-categories", status_code=201)
def create_meal_category(body: CategoryIn, user: CurrentUser, db: DB):
    slug = slugify(body.name)
    if db.scalar(select(MealCategory.id).where(MealCategory.user_id == user.id, MealCategory.slug == slug)):
        raise DomainError("A meal category with this name already exists")
    pos = body.position if body.position is not None else (db.scalar(select(func.max(MealCategory.position)).where(MealCategory.user_id == user.id)) or 0) + 1
    c = MealCategory(user_id=user.id, name=body.name.strip(), slug=slug, position=pos, default_time=body.default_time)
    db.add(c)
    db.commit()
    return meal_cat_out(c)


@router.patch("/meal-categories/{cid}")
def update_meal_category(cid: int, body: CategoryIn, user: CurrentUser, db: DB):
    c = db.get(MealCategory, cid)
    if c is None or c.user_id != user.id:
        raise not_found("Meal category")
    c.name = body.name.strip()
    c.default_time = body.default_time
    if body.position is not None:
        c.position = body.position
    db.commit()
    return meal_cat_out(c)


@router.delete("/meal-categories/{cid}")
def archive_meal_category(cid: int, user: CurrentUser, db: DB):
    c = db.get(MealCategory, cid)
    if c is None or c.user_id != user.id:
        raise not_found("Meal category")
    c.is_archived = True  # journal entries keep their category
    db.commit()
    return {"ok": True}

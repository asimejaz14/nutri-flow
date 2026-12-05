import datetime as dt
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field, model_validator

from app.deps import DB, CurrentUser
from app.errors import BadRequest
from app.services import day as day_svc
from app.services import foods as food_svc
from app.services import items as item_svc
from app.services import journal, nlp

router = APIRouter(tags=["journal"])


class EstimateIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    energy_kcal: Decimal = Field(ge=0, lt=10000)
    protein_g: Decimal = Field(default=Decimal(0), ge=0, lt=1000)
    carbs_g: Decimal = Field(default=Decimal(0), ge=0, lt=2000)
    fat_g: Decimal = Field(default=Decimal(0), ge=0, lt=1000)
    fiber_g: Decimal = Field(default=Decimal(0), ge=0, lt=300)
    sugar_g: Decimal = Field(default=Decimal(0), ge=0, lt=2000)
    grams: Decimal | None = Field(default=None, gt=0, lt=100000)


class LogItemIn(BaseModel):
    id: int | None = None
    keep_snapshot: bool = False
    food_id: int | None = None
    recipe_id: int | None = None
    quantity: Decimal = Field(gt=0, lt=100000)
    unit: str = Field(min_length=1, max_length=60)
    serving_unit_id: int | None = None
    estimate: EstimateIn | None = None

    @model_validator(mode="after")
    def _ref(self):
        if self.keep_snapshot:
            return self
        refs = sum(x is not None for x in (self.food_id, self.recipe_id, self.estimate))
        if refs != 1:
            raise ValueError("Each item needs exactly one of: a food, a recipe, or an estimate.")
        return self


class LogIn(BaseModel):
    log_date: dt.date
    logged_time: dt.time | None = None
    meal_category_id: int | None = None
    meal_label: str | None = Field(default=None, max_length=120)
    source: Literal["manual", "natural_language", "estimate"] | None = None
    note: str | None = Field(default=None, max_length=2000)
    items: list[LogItemIn] = Field(default_factory=list, max_length=100)
    saved_meal_id: int | None = None
    multiplier: Decimal | None = Field(default=None, gt=0, le=10)


class LogPatch(BaseModel):
    log_date: dt.date | None = None
    logged_time: dt.time | None = None
    meal_category_id: int | None = None
    meal_label: str | None = Field(default=None, max_length=120)
    note: str | None = Field(default=None, max_length=2000)
    items: list[LogItemIn] | None = Field(default=None, max_length=100)


def _refresh_days(db, user, *dates: dt.date) -> None:
    db.flush()
    db.expire_all()
    for d in sorted(set(dates)):
        day_svc.overview(db, user, d)  # recomputes and stores the snapshot (incl. planned totals)


@router.get("/logs")
def list_logs(user: CurrentUser, db: DB, date: dt.date | None = None, start: dt.date | None = None, end: dt.date | None = None):
    if date:
        return [day_svc.serialize_log(entry) for entry in day_svc.day_logs(db, user.id, date)]
    if not (start and end):
        raise BadRequest("Pass a date, or a start and end date.")
    if (end - start).days > 92:
        raise BadRequest("Choose a range of at most 3 months.")
    from sqlalchemy import select
    from sqlalchemy.orm import selectinload

    from app.models import FoodLog

    rows = db.scalars(
        select(FoodLog)
        .where(FoodLog.owner_id == user.id, FoodLog.log_date.between(start, end))
        .options(selectinload(FoodLog.items))
        .order_by(FoodLog.log_date, FoodLog.logged_time.nulls_last(), FoodLog.id)
    )
    return [day_svc.serialize_log(entry) for entry in rows]


@router.post("/logs")
def create_log(data: LogIn, user: CurrentUser, db: DB):
    log = journal.create_log(db, user, data)
    _refresh_days(db, user, log.log_date)
    db.commit()
    return day_svc.serialize_log(journal.get_log(db, user.id, log.id))


@router.get("/logs/{log_id}")
def get_log(log_id: int, user: CurrentUser, db: DB):
    return day_svc.serialize_log(journal.get_log(db, user.id, log_id))


@router.patch("/logs/{log_id}")
def update_log(log_id: int, data: LogPatch, user: CurrentUser, db: DB):
    log, old_date = journal.update_log(db, user, log_id, data)
    _refresh_days(db, user, old_date, log.log_date)
    db.commit()
    return day_svc.serialize_log(journal.get_log(db, user.id, log_id))


@router.delete("/logs/{log_id}")
def delete_log(log_id: int, user: CurrentUser, db: DB):
    date = journal.delete_log(db, user.id, log_id)
    _refresh_days(db, user, date)
    db.commit()
    return {"ok": True}


@router.delete("/logs/{log_id}/items/{item_id}")
def delete_log_item(log_id: int, item_id: int, user: CurrentUser, db: DB):
    date, log_deleted = journal.delete_log_item(db, user.id, log_id, item_id)
    _refresh_days(db, user, date)
    db.commit()
    return {"ok": True, "log_deleted": log_deleted}


class SaveEstimateIn(BaseModel):
    category_id: int | None = None
    serving_name: str | None = Field(default=None, max_length=60)


@router.post("/logs/{log_id}/items/{item_id}/save-as-food")
def save_estimate_as_food(log_id: int, item_id: int, data: SaveEstimateIn, user: CurrentUser, db: DB):
    """Turn an estimated entry into a reusable custom food (marked as an estimate)."""
    log = journal.get_log(db, user.id, log_id)
    item = next((i for i in log.items if i.id == item_id), None)
    if item is None:
        raise BadRequest("Journal item not found.")
    if item.food_id is not None or item.recipe_id is not None:
        raise BadRequest("This item already comes from your food library.")
    if not item.grams or item.grams <= 0:
        # no weight known: store values per serving, expressed as a 100 g reference serving
        grams = Decimal(100)
        serving_grams = Decimal(100)
    else:
        grams = item.grams
        serving_grams = item.grams / item.quantity
    factor = Decimal(100) / grams
    per100 = {k: getattr(item, k) * factor for k in ("energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g")}
    if per100["protein_g"] + per100["carbs_g"] + per100["fat_g"] > Decimal("100.5") or per100["energy_kcal"] > 950:
        raise BadRequest("Add the portion weight in grams before saving this estimate as a food.")
    food = food_svc.create_food(
        db,
        user.id,
        {
            "name": item.name_snapshot,
            "category_id": data.category_id,
            "preparation": "prepared",
            "nutrition_basis": "prepared",
            "confidence": "estimate",
            "source_note": "Saved from an estimated journal entry.",
            **per100,
            "servings": [{"name": data.serving_name or item.unit_label or "serving", "grams": serving_grams, "is_default": True}],
        },
    )
    item.food_id = food.id
    db.commit()
    return item_svc.serialize_food(food_svc.get_food(db, user.id, food.id), detail=True)


class ParseIn(BaseModel):
    text: str = Field(min_length=1, max_length=1000)


@router.post("/parse")
def parse(data: ParseIn, user: CurrentUser, db: DB):
    """Interpret free text against the internal food library. Nothing is logged."""
    return nlp.parse_text(db, user.id, data.text)



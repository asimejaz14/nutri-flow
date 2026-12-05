import datetime as dt
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.deps import DB, CurrentUser
from app.schemas.common import ItemIn
from app.services import adaptive
from app.services import day as day_svc
from app.services.targets import today_for

router = APIRouter(prefix="/day", tags=["day"])


def _done(db, user, date: dt.date) -> dict:
    db.flush()
    db.expire_all()
    ov = day_svc.overview(db, user, date)
    db.commit()
    return ov


@router.get("/today")
def today(user: CurrentUser, db: DB):
    return _done(db, user, today_for(user))


@router.get("/{date}")
def get_day(date: dt.date, user: CurrentUser, db: DB):
    return _done(db, user, date)


class SwapIn(BaseModel):
    meal_a: str
    meal_b: str


@router.post("/{date}/swap")
def swap(date: dt.date, data: SwapIn, user: CurrentUser, db: DB):
    day_svc.swap_meals(db, user, date, data.meal_a, data.meal_b)
    return _done(db, user, date)


class ReplaceMealIn(BaseModel):
    saved_meal_id: int | None = None
    planned_meal_id: int | None = None


@router.post("/{date}/meals/{meal_ref}/replace")
def replace_meal(date: dt.date, meal_ref: str, data: ReplaceMealIn, user: CurrentUser, db: DB):
    day_svc.replace_meal(db, user, date, meal_ref, saved_meal_id=data.saved_meal_id, planned_meal_id=data.planned_meal_id)
    return _done(db, user, date)


@router.post("/{date}/meals/{meal_ref}/items")
def add_item(date: dt.date, meal_ref: str, data: ItemIn, user: CurrentUser, db: DB):
    day_svc.add_item(db, user, date, meal_ref, data)
    return _done(db, user, date)


class StatusIn(BaseModel):
    status: Literal["planned", "skipped"]


@router.post("/{date}/meals/{meal_ref}/status")
def set_status(date: dt.date, meal_ref: str, data: StatusIn, user: CurrentUser, db: DB):
    day_svc.set_meal_status(db, user, date, meal_ref, data.status)
    return _done(db, user, date)


class LogMealIn(BaseModel):
    logged_time: dt.time | None = None
    scale: Decimal = Field(default=Decimal(1), gt=0, le=5)


@router.post("/{date}/meals/{meal_ref}/log")
def log_meal(date: dt.date, meal_ref: str, data: LogMealIn, user: CurrentUser, db: DB):
    day_svc.log_planned_meal(db, user, date, meal_ref, data.logged_time, data.scale)
    return _done(db, user, date)


class AddMealIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    time_of_day: dt.time | None = None
    meal_category_id: int | None = None


@router.post("/{date}/meals")
def add_meal(date: dt.date, data: AddMealIn, user: CurrentUser, db: DB):
    day_svc.add_meal(db, user, date, data.name, data.time_of_day, data.meal_category_id)
    return _done(db, user, date)


@router.put("/{date}/items/{item_ref}")
def replace_item(date: dt.date, item_ref: str, data: ItemIn, user: CurrentUser, db: DB):
    day_svc.replace_item(db, user, date, item_ref, data)
    return _done(db, user, date)


class AdjustIn(BaseModel):
    quantity: Decimal = Field(gt=0)
    unit: str | None = None


@router.patch("/{date}/items/{item_ref}")
def adjust_item(date: dt.date, item_ref: str, data: AdjustIn, user: CurrentUser, db: DB):
    day_svc.adjust_item(db, user, date, item_ref, data.quantity, data.unit)
    return _done(db, user, date)


@router.post("/{date}/items/{item_ref}/restore")
def restore_item(date: dt.date, item_ref: str, user: CurrentUser, db: DB):
    day_svc.restore_item(db, user, date, item_ref)
    return _done(db, user, date)


@router.delete("/{date}/items/{item_ref}")
def remove_item(date: dt.date, item_ref: str, user: CurrentUser, db: DB):
    day_svc.remove_item(db, user, date, item_ref)
    return _done(db, user, date)


@router.post("/{date}/reset")
def reset(date: dt.date, user: CurrentUser, db: DB):
    day_svc.reset_day(db, user, date)
    return _done(db, user, date)


@router.get("/{date}/suggestions")
def suggestions(date: dt.date, user: CurrentUser, db: DB):
    return adaptive.suggest(db, user, date)


class ApplyAdjustment(BaseModel):
    item_ref: str
    quantity: Decimal = Field(gt=0)
    unit: str | None = None


class ApplyIn(BaseModel):
    adjustments: list[ApplyAdjustment] = Field(min_length=1, max_length=50)


@router.post("/{date}/suggestions/apply")
def apply_suggestions(date: dt.date, data: ApplyIn, user: CurrentUser, db: DB):
    """Apply only the adjustments the user accepted. Changes the day plan, never the template."""
    for adj in data.adjustments:
        day_svc.adjust_item(db, user, date, adj.item_ref, adj.quantity, adj.unit, action="adaptive_adjust")
    return _done(db, user, date)

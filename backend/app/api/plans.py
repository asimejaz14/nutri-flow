import datetime as dt
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.deps import DB, CurrentUser
from app.schemas.common import ItemIn
from app.services import plans as plan_svc
from app.services.targets import today_for

router = APIRouter(tags=["plans"])


def _out(db, user, plan_id: int) -> dict:
    db.expire_all()
    return plan_svc.serialize_plan(db, plan_svc.get_plan(db, user.id, plan_id), today_for(user))


class PlanIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    layout: Literal["daily", "weekly", "gym_rest"] = "daily"


class PlanPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    is_archived: bool | None = None


@router.get("/plans")
def list_plans(user: CurrentUser, db: DB, archived: bool = False):
    today = today_for(user)
    return [plan_svc.serialize_plan(db, p, today, detail=False) for p in plan_svc.list_plans(db, user.id, include_archived=archived)]


@router.post("/plans")
def create_plan(data: PlanIn, user: CurrentUser, db: DB):
    plan = plan_svc.create_plan(db, user.id, data.name, data.description, data.layout)
    db.commit()
    return _out(db, user, plan.id)


@router.get("/plans/{plan_id}")
def get_plan(plan_id: int, user: CurrentUser, db: DB):
    return _out(db, user, plan_id)


@router.patch("/plans/{plan_id}")
def patch_plan(plan_id: int, data: PlanPatch, user: CurrentUser, db: DB):
    plan_svc.update_plan(db, user.id, plan_id, data.model_dump(exclude_unset=True))
    db.commit()
    return _out(db, user, plan_id)


@router.post("/plans/{plan_id}/activate")
def activate(plan_id: int, user: CurrentUser, db: DB, active: bool = True):
    plan_svc.activate_plan(db, user.id, plan_id, active)
    db.commit()
    return _out(db, user, plan_id)


@router.post("/plans/{plan_id}/duplicate")
def duplicate(plan_id: int, user: CurrentUser, db: DB):
    plan = plan_svc.duplicate_plan(db, user.id, plan_id)
    db.commit()
    return _out(db, user, plan.id)


@router.delete("/plans/{plan_id}")
def delete(plan_id: int, user: CurrentUser, db: DB):
    plan_svc.delete_plan(db, user.id, plan_id)
    db.commit()
    return {"ok": True}


class DayIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    weekdays: list[int] = Field(default_factory=list)
    day_type: Literal["any", "gym", "rest"] | None = None
    copy_from_day_id: int | None = None


class DayPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    weekdays: list[int] | None = None
    day_type: Literal["any", "gym", "rest"] | None = None


@router.post("/plans/{plan_id}/days")
def add_day(plan_id: int, data: DayIn, user: CurrentUser, db: DB):
    plan_svc.add_day(db, user.id, plan_id, data)
    db.commit()
    return _out(db, user, plan_id)


@router.patch("/plan-days/{day_id}")
def patch_day(day_id: int, data: DayPatch, user: CurrentUser, db: DB):
    day = plan_svc.update_day(db, user.id, day_id, data.model_dump(exclude_unset=True))
    db.commit()
    return _out(db, user, day.plan_id)


@router.delete("/plan-days/{day_id}")
def delete_day(day_id: int, user: CurrentUser, db: DB):
    day = plan_svc.get_day(db, user.id, day_id)
    plan_id = day.plan_id
    plan_svc.delete_day(db, user.id, day_id)
    db.commit()
    return _out(db, user, plan_id)


class MealIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    meal_category_id: int | None = None
    time_of_day: dt.time | None = None


class MealPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    meal_category_id: int | None = None
    time_of_day: dt.time | None = None


def _plan_id_for_day(db, user, day_id: int) -> int:
    return plan_svc.get_day(db, user.id, day_id).plan_id


def _plan_id_for_meal(db, user, meal_id: int) -> int:
    return plan_svc.get_day(db, user.id, plan_svc.get_meal(db, user.id, meal_id).plan_day_id).plan_id


@router.post("/plan-days/{day_id}/meals")
def add_meal(day_id: int, data: MealIn, user: CurrentUser, db: DB):
    plan_svc.add_meal(db, user.id, day_id, data)
    db.commit()
    return _out(db, user, _plan_id_for_day(db, user, day_id))


@router.put("/plan-days/{day_id}/meal-order")
def reorder(day_id: int, meal_ids: list[int], user: CurrentUser, db: DB):
    plan_svc.reorder_meals(db, user.id, day_id, meal_ids)
    db.commit()
    return _out(db, user, _plan_id_for_day(db, user, day_id))


@router.patch("/planned-meals/{meal_id}")
def patch_meal(meal_id: int, data: MealPatch, user: CurrentUser, db: DB):
    plan_svc.update_meal(db, user.id, meal_id, data.model_dump(exclude_unset=True))
    db.commit()
    return _out(db, user, _plan_id_for_meal(db, user, meal_id))


@router.delete("/planned-meals/{meal_id}")
def delete_meal(meal_id: int, user: CurrentUser, db: DB):
    plan_id = _plan_id_for_meal(db, user, meal_id)
    plan_svc.delete_meal(db, user.id, meal_id)
    db.commit()
    return _out(db, user, plan_id)


@router.post("/planned-meals/{meal_id}/swap/{other_id}")
def swap_template_meals(meal_id: int, other_id: int, user: CurrentUser, db: DB):
    plan_svc.swap_meal_contents(db, user.id, meal_id, other_id)
    db.commit()
    return _out(db, user, _plan_id_for_meal(db, user, meal_id))


class LoadSavedIn(BaseModel):
    saved_meal_id: int
    replace: bool = False


@router.post("/planned-meals/{meal_id}/load-saved-meal")
def load_saved(meal_id: int, data: LoadSavedIn, user: CurrentUser, db: DB):
    plan_svc.load_saved_meal(db, user.id, meal_id, data.saved_meal_id, data.replace)
    db.commit()
    return _out(db, user, _plan_id_for_meal(db, user, meal_id))


@router.post("/planned-meals/{meal_id}/items")
def add_item(meal_id: int, data: ItemIn, user: CurrentUser, db: DB):
    plan_svc.add_item(db, user.id, meal_id, data)
    db.commit()
    return _out(db, user, _plan_id_for_meal(db, user, meal_id))


@router.put("/planned-meal-items/{item_id}")
def update_item(item_id: int, data: ItemIn, user: CurrentUser, db: DB):
    item = plan_svc.update_item(db, user.id, item_id, data)
    db.commit()
    return _out(db, user, _plan_id_for_meal(db, user, item.planned_meal_id))


@router.delete("/planned-meal-items/{item_id}")
def delete_item(item_id: int, user: CurrentUser, db: DB):
    item = plan_svc.get_item(db, user.id, item_id)
    meal_id = item.planned_meal_id
    plan_svc.delete_item(db, user.id, item_id)
    db.commit()
    return _out(db, user, _plan_id_for_meal(db, user, meal_id))

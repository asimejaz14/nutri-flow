from datetime import time
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select, update

from app.api.deps import DB, CurrentUser
from app.api.serializers import item_out, nut
from app.core.errors import DomainError, not_found
from app.models import DietPlan, MealTemplate, PlanDay, PlannedMeal, PlannedMealItem
from app.services.daily import today_for
from app.services.foods import resolve_portion
from app.services.nutrition import Nutrients

router = APIRouter(prefix="/plans", tags=["plans"])


class PlanItemIn(BaseModel):
    id: int | None = None
    food_id: int | None = None
    recipe_id: int | None = None
    quantity: float = Field(gt=0)
    unit: str = "g"

    @model_validator(mode="after")
    def xor(self):
        if (self.food_id is None) == (self.recipe_id is None):
            raise ValueError("Each item needs a food or a recipe")
        return self


class PlanMealIn(BaseModel):
    id: int | None = None
    name: str = Field(min_length=1, max_length=120)
    meal_category_id: int | None = None
    scheduled_time: time | None = None
    shared_with: list[int] | None = None
    items: list[PlanItemIn] = Field(default_factory=list)


class PlanDayIn(BaseModel):
    weekday: int | None = Field(default=None, ge=0, le=6)
    meals: list[PlanMealIn] = Field(default_factory=list)


class PlanIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = None
    kind: Literal["daily", "weekly"] = "daily"
    days: list[PlanDayIn] = Field(default_factory=list)


def _owned(db, user_id, pid) -> DietPlan:
    p = db.get(DietPlan, pid)
    if p is None or p.user_id != user_id:
        raise not_found("Plan")
    return p


def plan_out(p: DietPlan, full: bool = True) -> dict:
    days = []
    for d in p.days:
        meals, day_tot = [], Nutrients()
        for m in d.meals:
            items = [item_out(i) for i in m.items]
            mt = Nutrients()
            for i in items:
                mt = mt + Nutrients(**i["nutrients"])
            day_tot = day_tot + mt
            meals.append({"id": m.id, "name": m.name, "meal_category_id": m.meal_category_id,
                          "scheduled_time": m.scheduled_time.strftime("%H:%M") if m.scheduled_time else None,
                          "shared_with": m.shared_with, "items": items, "totals": nut(mt)})
        days.append({"id": d.id, "weekday": d.weekday, "meals": meals if full else [], "meal_count": len(meals), "totals": nut(day_tot)})
    return {"id": p.id, "name": p.name, "description": p.description, "kind": p.kind, "is_active": p.is_active,
            "is_archived": p.is_archived, "days": days, "updated_at": p.updated_at.isoformat() if p.updated_at else None}


def _sync(db, user_id: int, plan: DietPlan, body: PlanIn) -> None:
    """Merge by id so materialised days keep their link to the plan."""
    plan.name, plan.description, plan.kind = body.name.strip(), body.description, body.kind
    wanted = [d for d in body.days if (d.weekday is None) == (body.kind == "daily")]
    if body.kind == "daily" and not wanted:
        wanted = [PlanDayIn(weekday=None)]
    if len({d.weekday for d in wanted}) != len(wanted):
        raise DomainError("Each weekday can appear only once")
    by_wd = {d.weekday: d for d in plan.days}
    keep_days = []
    for dd in wanted:
        day = by_wd.get(dd.weekday) or PlanDay(weekday=dd.weekday)
        meals_by_id = {m.id: m for m in day.meals}
        new_meals = []
        for pos, mm in enumerate(dd.meals):
            meal = meals_by_id.get(mm.id) if mm.id else None
            meal = meal or PlannedMeal()
            meal.name, meal.meal_category_id, meal.scheduled_time, meal.position = mm.name.strip(), mm.meal_category_id, mm.scheduled_time, pos
            meal.shared_with = mm.shared_with
            items_by_id = {i.id: i for i in meal.items}
            new_items = []
            for ipos, ii in enumerate(mm.items):
                grams, *_ = resolve_portion(db, user_id, food_id=ii.food_id, recipe_id=ii.recipe_id, quantity=ii.quantity, unit=ii.unit)
                it = (items_by_id.get(ii.id) if ii.id else None) or PlannedMealItem()
                it.food_id, it.recipe_id, it.quantity, it.unit, it.grams, it.position = ii.food_id, ii.recipe_id, ii.quantity, ii.unit, grams, ipos
                new_items.append(it)
            meal.items = new_items
            new_meals.append(meal)
        day.meals = new_meals
        keep_days.append(day)
    plan.days = keep_days
    db.flush()
    db.expire_all()


@router.get("")
def list_plans(user: CurrentUser, db: DB, include_archived: bool = False):
    stmt = select(DietPlan).where(DietPlan.user_id == user.id)
    if not include_archived:
        stmt = stmt.where(DietPlan.is_archived.is_(False))
    return [plan_out(p, full=False) for p in db.scalars(stmt.order_by(DietPlan.is_active.desc(), DietPlan.updated_at.desc()))]


@router.get("/{pid}")
def get_plan(pid: int, user: CurrentUser, db: DB):
    return plan_out(_owned(db, user.id, pid))


@router.post("", status_code=201)
def create_plan(body: PlanIn, user: CurrentUser, db: DB):
    p = DietPlan(user_id=user.id, name=body.name, kind=body.kind)
    db.add(p)
    db.flush()
    _sync(db, user.id, p, body)
    db.commit()
    return plan_out(_owned(db, user.id, p.id))


@router.put("/{pid}")
def update_plan(pid: int, body: PlanIn, user: CurrentUser, db: DB):
    p = _owned(db, user.id, pid)
    _sync(db, user.id, p, body)
    db.commit()
    return plan_out(_owned(db, user.id, pid))


@router.post("/{pid}/activate")
def activate(pid: int, user: CurrentUser, db: DB, reset_today: bool = False):
    p = _owned(db, user.id, pid)
    if p.is_archived:
        raise DomainError("Unarchive the plan before activating it")
    db.execute(update(DietPlan).where(DietPlan.user_id == user.id, DietPlan.id != pid).values(is_active=False))
    db.flush()
    p.is_active = True
    db.flush()
    if reset_today:
        from app.services.daily import reset_day
        reset_day(db, user.id, today_for(db, user.id))
    db.commit()
    return {"ok": True}


@router.post("/{pid}/deactivate")
def deactivate(pid: int, user: CurrentUser, db: DB):
    _owned(db, user.id, pid).is_active = False
    db.commit()
    return {"ok": True}


@router.post("/{pid}/duplicate", status_code=201)
def duplicate(pid: int, user: CurrentUser, db: DB):
    src = _owned(db, user.id, pid)
    body = PlanIn(name=f"{src.name} (copy)", description=src.description, kind=src.kind, days=[
        PlanDayIn(weekday=d.weekday, meals=[
            PlanMealIn(name=m.name, meal_category_id=m.meal_category_id, scheduled_time=m.scheduled_time, shared_with=m.shared_with,
                       items=[PlanItemIn(food_id=i.food_id, recipe_id=i.recipe_id, quantity=float(i.quantity), unit=i.unit) for i in m.items])
            for m in d.meals])
        for d in src.days])
    p = DietPlan(user_id=user.id, name=body.name, kind=body.kind, duplicated_from_id=src.id)
    db.add(p)
    db.flush()
    _sync(db, user.id, p, body)
    db.commit()
    return plan_out(_owned(db, user.id, p.id))


@router.post("/{pid}/archive")
def archive(pid: int, user: CurrentUser, db: DB, archived: bool = True):
    p = _owned(db, user.id, pid)
    p.is_archived = archived
    if archived:
        p.is_active = False
    db.commit()
    return {"ok": True}


@router.delete("/{pid}")
def delete(pid: int, user: CurrentUser, db: DB):
    db.delete(_owned(db, user.id, pid))  # materialised days and journal keep their own copies
    db.commit()
    return {"result": "deleted"}


@router.get("/from-template/{tid}")
def template_as_meal(tid: int, user: CurrentUser, db: DB):
    """Helper for the planner: a saved meal expressed as plan items."""
    t = db.get(MealTemplate, tid)
    if t is None or t.user_id != user.id:
        raise not_found("Saved meal")
    return {"name": t.name, "meal_category_id": t.meal_category_id,
            "items": [{"food_id": i.food_id, "recipe_id": i.recipe_id, "quantity": float(i.quantity), "unit": i.unit} for i in t.items]}

from datetime import date, time
from datetime import date as Date, time as Time
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select

from app.api.deps import DB, CurrentUser
from app.api.serializers import log_out, nut
from app.models import Food, FoodAlias, Recipe
from app.services import logs as svc
from app.services.foods import food_profile, recipe_prof, visible_foods_clause
from app.services.nlparse import parse_entry
from app.services.nutrition import food_portion, recipe_portion
from app.core.errors import DomainError

router = APIRouter(tags=["journal"])


class EstimateIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    kcal: float = Field(ge=0, le=10000)
    protein_g: float | None = Field(default=0, ge=0, le=1000)
    carbs_g: float | None = Field(default=0, ge=0, le=2000)
    fat_g: float | None = Field(default=0, ge=0, le=1000)
    fiber_g: float | None = Field(default=0, ge=0, le=300)
    sugar_g: float | None = Field(default=0, ge=0, le=2000)
    note: str | None = Field(default=None, max_length=300)


class LogItemIn(BaseModel):
    food_id: int | None = None
    recipe_id: int | None = None
    quantity: float | None = Field(default=None, gt=0)
    unit: str | None = None
    estimate: EstimateIn | None = None

    @model_validator(mode="after")
    def check(self):
        sources = sum(x is not None for x in (self.food_id, self.recipe_id, self.estimate))
        if sources != 1:
            raise ValueError("Each item needs exactly one of food, recipe or estimate")
        if self.estimate is None and (self.quantity is None or not self.unit):
            raise ValueError("Quantity and unit are required")
        return self


EntryType = Literal["food", "meal", "recipe", "restaurant", "quick", "natural_language", "planned_meal"]


class LogIn(BaseModel):
    date: Date
    time: Time | None = None
    meal_category_id: int | None = None
    title: str | None = Field(default=None, max_length=200)
    entry_type: EntryType = "food"
    note: str | None = None
    template_id: int | None = None
    items: list[LogItemIn] = Field(default_factory=list)


class LogPatch(BaseModel):
    date: Date | None = None
    time: Time | None = None
    meal_category_id: int | None = None
    title: str | None = None
    note: str | None = None
    items: list[LogItemIn] | None = None


@router.get("/logs")
def list_logs(user: CurrentUser, db: DB, d: date):
    return [log_out(l) for l in svc.day_logs(db, user.id, d)]


@router.post("/logs", status_code=201)
def create_log(body: LogIn, user: CurrentUser, db: DB):
    log = svc.create_log(db, user.id, d=body.date, t=body.time, meal_category_id=body.meal_category_id, title=body.title,
                         entry_type=body.entry_type, note=body.note, template_id=body.template_id,
                         items=[i.model_dump() for i in body.items])
    db.commit()
    return log_out(log)


@router.patch("/logs/{log_id}")
def update_log(log_id: int, body: LogPatch, user: CurrentUser, db: DB):
    data = body.model_dump(exclude_unset=True)
    if body.items is not None:
        data["items"] = [i.model_dump() for i in body.items]
    log = svc.update_log(db, user.id, log_id, data)
    db.commit()
    return log_out(log)


@router.delete("/logs/{log_id}")
def delete_log(log_id: int, user: CurrentUser, db: DB):
    svc.delete_log(db, user.id, log_id)
    db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ natural language
class ParseIn(BaseModel):
    text: str = Field(min_length=1, max_length=1000)


def _choices(db, user_id: int) -> dict:
    choices: dict[str, tuple[int, str, str]] = {}
    foods = db.execute(select(Food.id, Food.name).where(visible_foods_clause(user_id), Food.is_archived.is_(False))).all()
    for fid, name in foods:
        choices.setdefault(name.lower(), (fid, name, "food"))
    names = {fid: name for fid, name in foods}
    for fid, alias in db.execute(select(FoodAlias.food_id, FoodAlias.alias).where(FoodAlias.food_id.in_(list(names)))).all():
        choices.setdefault(alias.lower(), (fid, names[fid], "food"))
    for rid, name in db.execute(select(Recipe.id, Recipe.name).where(Recipe.user_id == user_id, Recipe.is_archived.is_(False))).all():
        choices[name.lower()] = (rid, name, "recipe")
    return choices


@router.post("/parse")
def parse(body: ParseIn, user: CurrentUser, db: DB):
    """Interpret free text against the internal database. Nothing is logged until the user confirms."""
    items = parse_entry(body.text, _choices(db, user.id))
    out = []
    for it in items:
        cands = []
        for c in it.candidates:
            entry = {"id": c.food_id, "name": c.name, "kind": c.kind, "score": c.score}
            if c.kind == "food":
                f = db.get(Food, c.food_id)
                prof = food_profile(f)
                entry["units"] = [s.name for s in prof.servings] + ["g"]
                entry["default_unit"] = f.default_unit or "g"
                entry["data_quality"] = f.data_quality
            else:
                entry["units"] = ["serving", "g"]
                entry["default_unit"] = "serving"
            cands.append(entry)
        resolved = None
        if it.status == "matched" and cands:
            top = cands[0]
            unit = it.unit or top["default_unit"]
            try:
                if top["kind"] == "food":
                    grams, n = food_portion(food_profile(db.get(Food, top["id"])), it.quantity, unit)
                else:
                    grams, n = recipe_portion(recipe_prof(db.get(Recipe, top["id"])), it.quantity, unit)
                resolved = {"grams": grams, "unit": unit, "nutrients": nut(n)}
            except DomainError as e:
                resolved = {"error": e.message, "unit": unit}
        out.append({"raw": it.raw, "query": it.query, "quantity": it.quantity, "unit": it.unit, "status": it.status,
                    "candidates": cands, "resolved": resolved})
    return {"items": out}

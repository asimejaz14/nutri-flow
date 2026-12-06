from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.deps import DB, CurrentUser
from app.core.errors import not_found
from app.models import HouseholdMember, NutritionTargetSet
from app.services.daily import target_set_for, today_for
from app.services.household import estimate_member_kcal, round_factor, suggest_factor

router = APIRouter(prefix="/household", tags=["household"])
Activity = Literal["sedentary", "light", "moderate", "active", "very_active"]


class MemberIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    relation: str | None = Field(default=None, max_length=40)
    portion_factor: float = Field(default=1.0, gt=0, le=3)
    sex: Literal["male", "female"] | None = None
    age: int | None = Field(default=None, ge=1, le=120)
    activity_level: Activity | None = None
    meal_category_ids: list[int] = Field(default_factory=list)
    is_active: bool = True


class EstimateIn(BaseModel):
    sex: Literal["male", "female"] | None = None
    age: int | None = Field(default=None, ge=1, le=120)
    activity_level: Activity | None = None


def member_out(m: HouseholdMember) -> dict:
    return {"id": m.id, "name": m.name, "relation": m.relation, "portion_factor": float(m.portion_factor), "sex": m.sex, "age": m.age,
            "activity_level": m.activity_level, "meal_category_ids": list(m.meal_category_ids or []), "is_active": m.is_active}


def _owned(db, uid, mid) -> HouseholdMember:
    m = db.get(HouseholdMember, mid)
    if m is None or m.user_id != uid:
        raise not_found("Household member")
    return m


def _your_kcal(db, uid) -> float | None:
    d = today_for(db, uid)
    t: NutritionTargetSet | None = target_set_for(db, uid, d, "default")
    return float(t.kcal) if t else None


@router.get("")
def list_members(user: CurrentUser, db: DB):
    rows = db.scalars(select(HouseholdMember).where(HouseholdMember.user_id == user.id).order_by(HouseholdMember.position, HouseholdMember.id))
    return [member_out(m) for m in rows]


@router.post("", status_code=201)
def create_member(body: MemberIn, user: CurrentUser, db: DB):
    m = HouseholdMember(user_id=user.id, **body.model_dump())
    m.portion_factor = round_factor(body.portion_factor)
    db.add(m)
    db.commit()
    return member_out(m)


@router.put("/{mid}")
def update_member(mid: int, body: MemberIn, user: CurrentUser, db: DB):
    m = _owned(db, user.id, mid)
    for k, v in body.model_dump().items():
        setattr(m, k, v)
    m.portion_factor = round_factor(body.portion_factor)
    db.commit()
    return member_out(m)


@router.delete("/{mid}")
def delete_member(mid: int, user: CurrentUser, db: DB):
    db.delete(_owned(db, user.id, mid))
    db.commit()
    return {"ok": True}


@router.post("/estimate")
def estimate(body: EstimateIn, user: CurrentUser, db: DB):
    """A rough starting portion size; the user adjusts it to what the person really eats."""
    member_kcal = estimate_member_kcal(body.sex, body.age, body.activity_level)
    yours = _your_kcal(db, user.id)
    return {"member_kcal": member_kcal, "your_target_kcal": yours, "portion_factor": suggest_factor(member_kcal, yours),
            "note": "Rough estimate from typical adult needs — adjust to how much they actually eat."}

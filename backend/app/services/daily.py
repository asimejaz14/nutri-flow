"""Day-level services: day type, targets, snapshots, the materialised day plan, swaps/replacements, adaptive suggestions."""
from __future__ import annotations

from datetime import UTC, date, datetime, time
from zoneinfo import ZoneInfo

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.errors import DomainError, not_found
from app.models import (
    ActivitySchedule, DailyNutritionSnapshot, DayMeal, DayMealItem, DayState, DayTypeOverride, DietPlan, FoodLog,
    FoodLogItem, NutritionTargetSet, PlanDay, UserProfile,
)
from app.services import adaptive
from app.services.foods import item_nutrients, resolve_portion, touch_food_use
from app.services.nutrition import Nutrients


# ------------------------------------------------------------------ time helpers
def user_tz(db: Session, user_id: int) -> ZoneInfo:
    prof = db.get(UserProfile, user_id)
    try:
        return ZoneInfo(prof.timezone if prof and prof.timezone else "UTC")
    except Exception:
        return ZoneInfo("UTC")


def today_for(db: Session, user_id: int) -> date:
    return datetime.now(user_tz(db, user_id)).date()


def combine_local(db: Session, user_id: int, d: date, t: time | None) -> datetime:
    tz = user_tz(db, user_id)
    if t is None:
        now = datetime.now(tz)
        t = now.time() if now.date() == d else time(12, 0)
    return datetime.combine(d, t, tzinfo=tz).astimezone(UTC)


# ------------------------------------------------------------------ day type & targets
def day_type_for(db: Session, user_id: int, d: date) -> str:
    ov = db.scalar(select(DayTypeOverride).where(DayTypeOverride.user_id == user_id, DayTypeOverride.date == d))
    if ov:
        return ov.day_type
    sched = db.scalar(select(ActivitySchedule).where(ActivitySchedule.user_id == user_id, ActivitySchedule.weekday == d.weekday()))
    return sched.day_type if sched else "rest"


def target_set_for(db: Session, user_id: int, d: date, day_type: str) -> NutritionTargetSet | None:
    for dt in (day_type, "default"):
        t = db.scalar(
            select(NutritionTargetSet)
            .where(NutritionTargetSet.user_id == user_id, NutritionTargetSet.day_type == dt, NutritionTargetSet.effective_from <= d)
            .order_by(NutritionTargetSet.effective_from.desc(), NutritionTargetSet.id.desc()).limit(1)
        )
        if t and t.is_active:
            return t
    # Nothing effective yet on that date: fall back to the earliest set (so brand-new users see targets on past days)
    return db.scalar(
        select(NutritionTargetSet).where(NutritionTargetSet.user_id == user_id, NutritionTargetSet.is_active.is_(True),
                                         NutritionTargetSet.day_type.in_([day_type, "default"]))
        .order_by(NutritionTargetSet.effective_from.asc()).limit(1)
    )


def target_nutrients(t: NutritionTargetSet | None) -> Nutrients | None:
    if t is None:
        return None
    return Nutrients(kcal=float(t.kcal), protein_g=float(t.protein_g), carbs_g=float(t.carbs_g), fat_g=float(t.fat_g), fiber_g=float(t.fiber_g))


# ------------------------------------------------------------------ snapshots
def recompute_snapshot(db: Session, user_id: int, d: date) -> DailyNutritionSnapshot:
    """Totals are re-summed from log items in the same transaction as every log change (no drift)."""
    db.flush()
    sums = db.execute(
        select(
            func.coalesce(func.sum(FoodLogItem.kcal), 0), func.coalesce(func.sum(FoodLogItem.protein_g), 0),
            func.coalesce(func.sum(FoodLogItem.carbs_g), 0), func.coalesce(func.sum(FoodLogItem.fat_g), 0),
            func.coalesce(func.sum(FoodLogItem.fiber_g), 0), func.coalesce(func.sum(FoodLogItem.sugar_g), 0),
            func.count(func.distinct(FoodLog.id)), func.coalesce(func.bool_or(FoodLogItem.is_estimate), False),
        ).select_from(FoodLog).join(FoodLogItem, FoodLogItem.log_id == FoodLog.id, isouter=True)
        .where(FoodLog.user_id == user_id, FoodLog.date == d)
    ).one()
    snap = db.scalar(select(DailyNutritionSnapshot).where(DailyNutritionSnapshot.user_id == user_id, DailyNutritionSnapshot.date == d))
    if snap is None:
        snap = DailyNutritionSnapshot(user_id=user_id, date=d)
        db.add(snap)
    dt = day_type_for(db, user_id, d)
    ts = target_set_for(db, user_id, d, dt)
    snap.day_type = dt
    snap.target_set_id = ts.id if ts else None
    snap.target_kcal = ts.kcal if ts else None
    snap.target_protein_g = ts.protein_g if ts else None
    snap.target_carbs_g = ts.carbs_g if ts else None
    snap.target_fat_g = ts.fat_g if ts else None
    snap.target_fiber_g = ts.fiber_g if ts else None
    (snap.kcal, snap.protein_g, snap.carbs_g, snap.fat_g, snap.fiber_g, snap.sugar_g) = (float(x) for x in sums[:6])
    snap.log_count = int(sums[6])
    snap.has_estimates = bool(sums[7])
    db.flush()
    return snap


def snapshot_nutrients(s: DailyNutritionSnapshot) -> Nutrients:
    return Nutrients(kcal=float(s.kcal), protein_g=float(s.protein_g), carbs_g=float(s.carbs_g), fat_g=float(s.fat_g),
                     fiber_g=float(s.fiber_g), sugar_g=float(s.sugar_g))


# ------------------------------------------------------------------ plan materialisation
def active_plan(db: Session, user_id: int) -> DietPlan | None:
    return db.scalar(select(DietPlan).where(DietPlan.user_id == user_id, DietPlan.is_active.is_(True), DietPlan.is_archived.is_(False)))


def plan_day_for(plan: DietPlan, d: date) -> PlanDay | None:
    if plan.kind == "daily":
        return next((pd for pd in plan.days if pd.weekday is None), plan.days[0] if plan.days else None)
    return next((pd for pd in plan.days if pd.weekday == d.weekday()), None)


def _copy_planned_meal(user_id: int, d: date, pm) -> DayMeal:
    dm = DayMeal(user_id=user_id, date=d, source_planned_meal_id=pm.id, name=pm.name, meal_category_id=pm.meal_category_id,
                 scheduled_time=pm.scheduled_time, position=pm.position, status="planned", shared_with=pm.shared_with)
    dm.items = [
        DayMealItem(food_id=it.food_id, recipe_id=it.recipe_id, quantity=it.quantity, unit=it.unit, grams=it.grams,
                    position=it.position, change_type="original", source_planned_item_id=it.id)
        for it in pm.items
    ]
    return dm


def ensure_day(db: Session, user_id: int, d: date) -> None:
    """Materialise the active plan into a day working copy once, for today and future dates only."""
    if db.scalar(select(DayState.id).where(DayState.user_id == user_id, DayState.date == d)):
        return
    if d < today_for(db, user_id):
        return  # never fabricate plans for the past
    plan = active_plan(db, user_id)
    if plan is None:
        return
    db.add(DayState(user_id=user_id, date=d, plan_id=plan.id))
    pd = plan_day_for(plan, d)
    if pd:
        for pm in pd.meals:
            db.add(_copy_planned_meal(user_id, d, pm))
    db.flush()


def reset_day(db: Session, user_id: int, d: date) -> None:
    """Drop un-eaten modifications and re-copy the plan. Eaten meals (already logged) stay."""
    meals = list(db.scalars(select(DayMeal).where(DayMeal.user_id == user_id, DayMeal.date == d)))
    kept_sources = {m.source_planned_meal_id for m in meals if m.status == "eaten"}
    for m in meals:
        if m.status != "eaten":
            db.delete(m)
    db.execute(delete(DayState).where(DayState.user_id == user_id, DayState.date == d))
    db.flush()
    plan = active_plan(db, user_id)
    db.add(DayState(user_id=user_id, date=d, plan_id=plan.id if plan else None))
    if plan and (pd := plan_day_for(plan, d)):
        for pm in pd.meals:
            if pm.id not in kept_sources:
                db.add(_copy_planned_meal(user_id, d, pm))
    db.flush()


DAY_STARTS_AT = time(4, 0)


def day_order(col):
    """Sort meals by time within the user's day: anything before 04:00 (a late-night snack) belongs at the end."""
    from sqlalchemy import case, literal

    return case((col.is_(None), literal(3)), (col < DAY_STARTS_AT, literal(2)), else_=literal(1)), col


def get_day_meals(db: Session, user_id: int, d: date) -> list[DayMeal]:
    return list(db.scalars(
        select(DayMeal).where(DayMeal.user_id == user_id, DayMeal.date == d)
        .order_by(*day_order(DayMeal.scheduled_time), DayMeal.position, DayMeal.id)
    ))


def get_day_meal(db: Session, user_id: int, meal_id: int) -> DayMeal:
    m = db.get(DayMeal, meal_id)
    if m is None or m.user_id != user_id:
        raise not_found("Meal")
    return m


def get_day_item(db: Session, user_id: int, item_id: int) -> DayMealItem:
    it = db.get(DayMealItem, item_id)
    if it is None:
        raise not_found("Item")
    get_day_meal(db, user_id, it.day_meal_id)
    return it


def _require_editable(meal: DayMeal) -> None:
    if meal.status == "eaten":
        raise DomainError("This meal is already logged as eaten. Edit the food journal entry instead.", "meal_eaten")


def _remember_original(it: DayMealItem) -> None:
    if it.change_type == "original":
        it.original_food_id = it.food_id
        it.original_recipe_id = it.recipe_id
        it.original_quantity = it.quantity
        it.original_unit = it.unit
        it.original_name = it.food.name if it.food else (it.recipe.name if it.recipe else None)


# ------------------------------------------------------------------ day operations
def swap_meals(db: Session, user_id: int, a_id: int, b_id: int) -> None:
    """Swap the complete contents of two meal slots. Slot names/times stay; foods move."""
    if a_id == b_id:
        raise DomainError("Choose two different meals to swap")
    a, b = get_day_meal(db, user_id, a_id), get_day_meal(db, user_id, b_id)
    if a.date != b.date:
        raise DomainError("Meals must be on the same day")
    _require_editable(a)
    _require_editable(b)
    a_items, b_items = list(a.items), list(b.items)
    for it in a_items:
        it.day_meal_id = b.id
    for it in b_items:
        it.day_meal_id = a.id
    a.is_modified = b.is_modified = True
    db.flush()
    db.expire(a, ["items"])
    db.expire(b, ["items"])


def replace_item(db: Session, user_id: int, item_id: int, *, food_id: int | None, recipe_id: int | None, quantity: float, unit: str) -> DayMealItem:
    it = get_day_item(db, user_id, item_id)
    meal = get_day_meal(db, user_id, it.day_meal_id)
    _require_editable(meal)
    grams, _, _, _, _ = resolve_portion(db, user_id, food_id=food_id, recipe_id=recipe_id, quantity=quantity, unit=unit)
    _remember_original(it)
    it.food_id, it.recipe_id, it.quantity, it.unit, it.grams = food_id, recipe_id, quantity, unit, grams
    if it.change_type != "added":
        same = it.original_food_id == food_id and it.original_recipe_id == recipe_id
        it.change_type = "portion_adjusted" if same else "replaced"
    meal.is_modified = True
    db.flush()
    db.refresh(it)
    return it


def adjust_item(db: Session, user_id: int, item_id: int, quantity: float, unit: str | None = None) -> DayMealItem:
    it = get_day_item(db, user_id, item_id)
    meal = get_day_meal(db, user_id, it.day_meal_id)
    _require_editable(meal)
    unit = unit or it.unit
    grams, _, _, _, _ = resolve_portion(db, user_id, food_id=it.food_id, recipe_id=it.recipe_id, quantity=quantity, unit=unit)
    _remember_original(it)
    it.quantity, it.unit, it.grams = quantity, unit, grams
    if it.change_type == "original":
        it.change_type = "portion_adjusted"
    meal.is_modified = True
    db.flush()
    return it


def revert_item(db: Session, user_id: int, item_id: int) -> DayMealItem:
    it = get_day_item(db, user_id, item_id)
    meal = get_day_meal(db, user_id, it.day_meal_id)
    _require_editable(meal)
    if it.change_type in ("original", "added"):
        return it
    it.food_id, it.recipe_id = it.original_food_id, it.original_recipe_id
    it.quantity, it.unit = it.original_quantity, it.original_unit
    it.change_type = "original"
    it.original_food_id = it.original_recipe_id = it.original_quantity = it.original_unit = it.original_name = None
    db.flush()
    db.refresh(it)
    meal.is_modified = any(i.change_type != "original" for i in meal.items)
    return it


def add_item(db: Session, user_id: int, meal_id: int, *, food_id: int | None, recipe_id: int | None, quantity: float, unit: str) -> DayMealItem:
    meal = get_day_meal(db, user_id, meal_id)
    _require_editable(meal)
    grams, *_ = resolve_portion(db, user_id, food_id=food_id, recipe_id=recipe_id, quantity=quantity, unit=unit)
    it = DayMealItem(day_meal_id=meal.id, food_id=food_id, recipe_id=recipe_id, quantity=quantity, unit=unit, grams=grams,
                     change_type="added", position=len(meal.items))
    db.add(it)
    meal.is_modified = True
    db.flush()
    db.refresh(meal)
    return it


def remove_item(db: Session, user_id: int, item_id: int) -> None:
    it = get_day_item(db, user_id, item_id)
    meal = get_day_meal(db, user_id, it.day_meal_id)
    _require_editable(meal)
    db.delete(it)
    meal.is_modified = True
    db.flush()


def add_meal(db: Session, user_id: int, d: date, name: str, meal_category_id: int | None, scheduled_time: time | None) -> DayMeal:
    ensure_day(db, user_id, d)
    if not db.scalar(select(DayState.id).where(DayState.user_id == user_id, DayState.date == d)):
        db.add(DayState(user_id=user_id, date=d, plan_id=None))
    m = DayMeal(user_id=user_id, date=d, name=name, meal_category_id=meal_category_id, scheduled_time=scheduled_time,
                status="planned", is_modified=True, position=99)
    db.add(m)
    db.flush()
    return m


def delete_meal(db: Session, user_id: int, meal_id: int) -> None:
    m = get_day_meal(db, user_id, meal_id)
    _require_editable(m)
    db.delete(m)
    db.flush()


def set_status(db: Session, user_id: int, meal_id: int, status: str) -> DayMeal:
    m = get_day_meal(db, user_id, meal_id)
    if status not in ("planned", "skipped"):
        raise DomainError("Use 'mark eaten' to log a meal")
    if m.status == "eaten":
        raise DomainError("Delete the journal entry to un-mark an eaten meal", "meal_eaten")
    m.status = status
    db.flush()
    return m


def mark_eaten(db: Session, user_id: int, meal_id: int, logged_time: time | None = None, note: str | None = None) -> FoodLog:
    """Copy the (possibly modified) planned meal into the food journal. The log is the single source of 'consumed'."""
    m = get_day_meal(db, user_id, meal_id)
    if m.status == "eaten":
        raise DomainError("Already logged", "meal_eaten")
    if not m.items:
        raise DomainError("This meal has no foods to log")
    log = FoodLog(user_id=user_id, date=m.date, logged_at=combine_local(db, user_id, m.date, logged_time or m.scheduled_time),
                  meal_category_id=m.meal_category_id, day_meal_id=m.id, title=m.name, entry_type="planned_meal", note=note)
    for pos, it in enumerate(m.items):
        grams, n, name, food, recipe = resolve_portion(db, user_id, food_id=it.food_id, recipe_id=it.recipe_id,
                                                       quantity=float(it.quantity), unit=it.unit)
        log.items.append(_log_item(pos, name, food, recipe, float(it.quantity), it.unit, grams, n))
        if food is not None:
            touch_food_use(db, user_id, food.id, float(it.quantity), it.unit)
    db.add(log)
    m.status = "eaten"
    db.flush()
    recompute_snapshot(db, user_id, m.date)
    return log


def _log_item(pos, name, food, recipe, quantity, unit, grams, n: Nutrients, is_estimate=False, note=None) -> FoodLogItem:
    estimated = is_estimate or bool(food is not None and food.data_quality == "estimate")
    return FoodLogItem(
        position=pos, name_snapshot=name, food_id=food.id if food else None, recipe_id=recipe.id if recipe else None,
        quantity=quantity, unit=unit, grams=grams, kcal=n.kcal, protein_g=n.protein_g, carbs_g=n.carbs_g, fat_g=n.fat_g,
        fiber_g=n.fiber_g, sugar_g=n.sugar_g, extra=dict(n.extra), is_estimate=estimated,
        estimate_note=note or ("Based on an estimated food entry" if estimated and food is not None else None),
    )


# ------------------------------------------------------------------ budget & suggestions
def upcoming_items(meals: list[DayMeal]) -> list[adaptive.UpcomingItem]:
    out = []
    for m in meals:
        if m.status != "planned":
            continue
        for it in m.items:
            name = it.food.name if it.food else (it.recipe.name if it.recipe else "Item")
            out.append(adaptive.UpcomingItem(it.id, m.id, m.name, name, float(it.quantity), it.unit, item_nutrients(it)))
    return out


def suggestions(db: Session, user_id: int, d: date) -> tuple[adaptive.AdaptiveResult, Nutrients, Nutrients | None]:
    ensure_day(db, user_id, d)
    snap = recompute_snapshot(db, user_id, d)
    consumed = snapshot_nutrients(snap)
    target = target_nutrients(db.get(NutritionTargetSet, snap.target_set_id)) if snap.target_set_id else None
    meals = get_day_meals(db, user_id, d)
    return adaptive.analyse(consumed, target, upcoming_items(meals)), consumed, target


def accept_adjustments(db: Session, user_id: int, adjustments: list[tuple[int, float]]) -> None:
    for item_id, qty in adjustments:
        adjust_item(db, user_id, item_id, qty)

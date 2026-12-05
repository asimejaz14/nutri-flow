"""Export (JSON / CSV), import (JSON, merge), and reset."""

from __future__ import annotations

import csv
import datetime as dt
import io
import zipfile
from decimal import Decimal
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session, selectinload

from app.errors import BadRequest
from app.models import (
    ActivitySchedule,
    AppUser,
    DailyNutritionSnapshot,
    DayPlan,
    DietPlan,
    Food,
    FoodAlias,
    FoodCategory,
    FoodLog,
    FoodLogItem,
    FoodNutrient,
    FoodServingUnit,
    MealCategory,
    MealTemplate,
    MealTemplateItem,
    NutritionTarget,
    PlanDay,
    PlannedMeal,
    PlannedMealItem,
    ProfileHistory,
    Recipe,
    RecipeIngredient,
    UserFoodFavorite,
    UserProfile,
    WeightEntry,
)
from app.services.account import bootstrap_user

EXPORT_VERSION = 1


def _s(v: Any) -> Any:
    if isinstance(v, Decimal):
        return str(v)
    if isinstance(v, (dt.date, dt.time, dt.datetime)):
        return v.isoformat()
    return v


def _food_ref(db: Session, food_id: int | None, cache: dict[int, dict]) -> dict | None:
    if food_id is None:
        return None
    if food_id not in cache:
        f = db.get(Food, food_id)
        cache[food_id] = {"seed_key": f.seed_key} if f is not None and f.seed_key else {"id": food_id}
    return cache[food_id]


def export_json(db: Session, user: AppUser) -> dict:
    uid = user.id
    refs: dict[int, dict] = {}
    profile = db.scalar(select(UserProfile).where(UserProfile.owner_id == uid))
    foods = db.scalars(
        select(Food).where(Food.owner_id == uid).options(selectinload(Food.aliases), selectinload(Food.servings), selectinload(Food.nutrients))
    ).all()
    recipes = db.scalars(select(Recipe).where(Recipe.owner_id == uid).options(selectinload(Recipe.ingredients))).all()
    saved = db.scalars(select(MealTemplate).where(MealTemplate.owner_id == uid).options(selectinload(MealTemplate.items))).all()
    plans = db.scalars(
        select(DietPlan).where(DietPlan.owner_id == uid).options(selectinload(DietPlan.days).selectinload(PlanDay.meals).selectinload(PlannedMeal.items))
    ).all()
    logs = db.scalars(select(FoodLog).where(FoodLog.owner_id == uid).options(selectinload(FoodLog.items)).order_by(FoodLog.log_date)).all()
    cats = {c.id: c.name for c in db.scalars(select(MealCategory).where(MealCategory.owner_id == uid))}
    food_cats = {c.id: c.slug for c in db.scalars(select(FoodCategory))}

    def item(i) -> dict:
        return {
            "food": _food_ref(db, i.food_id, refs),
            "recipe_id": i.recipe_id,
            "quantity": _s(i.quantity),
            "unit": i.unit,
            "grams": _s(i.grams),
            "position": i.position,
        }

    return {
        "app": "NutriLoop",
        "export_version": EXPORT_VERSION,
        "exported_at": dt.datetime.now(dt.UTC).isoformat(),
        "preferences": user.preferences,
        "profile": (
            {k: _s(getattr(profile, k)) for k in ("name", "birth_date", "sex", "height_cm", "current_weight_kg", "target_weight_kg", "goal", "activity_level", "unit_system")}
            if profile
            else None
        ),
        "targets": [
            {k: _s(getattr(t, k)) for k in ("day_type", "effective_from", "energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "enabled")}
            for t in db.scalars(select(NutritionTarget).where(NutritionTarget.owner_id == uid))
        ],
        "schedule": [
            {k: _s(getattr(s, k)) for k in ("weekday", "day_type", "workout_label", "workout_time")}
            for s in db.scalars(select(ActivitySchedule).where(ActivitySchedule.owner_id == uid))
        ],
        "meal_categories": [
            {k: _s(getattr(c, k)) for k in ("name", "position", "default_time")}
            for c in db.scalars(select(MealCategory).where(MealCategory.owner_id == uid))
        ],
        "foods": [
            {
                "id": f.id,
                **{
                    k: _s(getattr(f, k))
                    for k in ("name", "brand", "description", "preparation", "nutrition_basis", "energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "density_g_per_ml", "source_note", "confidence", "is_archived", "deleted_at", "version")
                },
                "category": food_cats.get(f.category_id),
                "derived_from": _food_ref(db, f.derived_from_id, refs),
                "aliases": [a.alias for a in f.aliases],
                "servings": [{"name": s.name, "grams": _s(s.grams), "is_default": s.is_default} for s in f.servings],
                "extras": {n.nutrient_code: _s(n.amount_per_100g) for n in f.nutrients},
            }
            for f in foods
        ],
        "favorites": [_food_ref(db, fid, refs) for fid in db.scalars(select(UserFoodFavorite.food_id).where(UserFoodFavorite.owner_id == uid))],
        "recipes": [
            {
                "id": r.id,
                **{k: _s(getattr(r, k)) for k in ("name", "description", "instructions", "servings", "cooked_weight_g", "is_archived", "deleted_at")},
                "ingredients": [
                    {"food": _food_ref(db, i.food_id, refs), "quantity": _s(i.quantity), "unit": i.unit, "grams": _s(i.grams), "position": i.position, "note": i.note}
                    for i in r.ingredients
                ],
            }
            for r in recipes
        ],
        "saved_meals": [
            {"name": t.name, "description": t.description, "meal_category": cats.get(t.meal_category_id), "is_archived": t.is_archived, "items": [item(i) for i in t.items]}
            for t in saved
        ],
        "plans": [
            {
                "name": p.name,
                "description": p.description,
                "is_active": p.is_active,
                "is_archived": p.is_archived,
                "days": [
                    {
                        "name": d.name,
                        "position": d.position,
                        "weekdays": list(d.weekdays or []),
                        "day_type": d.day_type,
                        "meals": [
                            {"name": m.name, "meal_category": cats.get(m.meal_category_id), "position": m.position, "time_of_day": _s(m.time_of_day), "items": [item(i) for i in m.items]}
                            for m in d.meals
                        ],
                    }
                    for d in p.days
                ],
            }
            for p in plans
        ],
        "food_logs": [
            {
                "log_date": _s(lg.log_date),
                "logged_time": _s(lg.logged_time),
                "meal_category": cats.get(lg.meal_category_id),
                "meal_label": lg.meal_label,
                "source": lg.source,
                "note": lg.note,
                "planned": lg.day_meal_id is not None,
                "items": [
                    {
                        "food": _food_ref(db, i.food_id, refs),
                        "recipe_id": i.recipe_id,
                        **{k: _s(getattr(i, k)) for k in ("name_snapshot", "quantity", "unit_label", "grams", "energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "extra_nutrients", "basis_per_100g", "food_version", "is_estimate")},
                    }
                    for i in lg.items
                ],
            }
            for lg in logs
        ],
        "daily_snapshots": [
            {
                k: _s(getattr(s, k))
                for k in (
                    "snapshot_date", "day_type", "day_type_override", "target_energy_kcal", "target_protein_g", "target_carbs_g", "target_fat_g", "target_fiber_g",
                    "energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "planned_energy_kcal", "planned_protein_g", "planned_carbs_g", "planned_fat_g", "planned_fiber_g",
                    "entry_count", "unplanned_entry_count", "planned_meal_count", "completed_meal_count", "note",
                )
            }
            for s in db.scalars(select(DailyNutritionSnapshot).where(DailyNutritionSnapshot.owner_id == uid).order_by(DailyNutritionSnapshot.snapshot_date))
        ],
        "weights": [
            {k: _s(getattr(w, k)) for k in ("entry_date", "weight_kg", "body_fat_pct", "measurements", "note")}
            for w in db.scalars(select(WeightEntry).where(WeightEntry.owner_id == uid).order_by(WeightEntry.entry_date))
        ],
    }


def export_csv_zip(db: Session, user: AppUser) -> bytes:
    data = export_json(db, user)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:

        def write(name: str, header: list[str], rows: list[list]) -> None:
            s = io.StringIO()
            w = csv.writer(s)
            w.writerow(header)
            w.writerows(rows)
            z.writestr(name, s.getvalue())

        write(
            "food_journal.csv",
            ["date", "time", "meal", "food", "quantity", "unit", "grams", "energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "estimate", "planned", "source"],
            [
                [lg["log_date"], lg["logged_time"] or "", lg["meal_label"] or lg["meal_category"] or "", i["name_snapshot"], i["quantity"], i["unit_label"], i["grams"],
                 i["energy_kcal"], i["protein_g"], i["carbs_g"], i["fat_g"], i["fiber_g"], i["sugar_g"], i["is_estimate"], lg["planned"], lg["source"]]
                for lg in data["food_logs"]
                for i in lg["items"]
            ],
        )
        snap_keys = list(data["daily_snapshots"][0].keys()) if data["daily_snapshots"] else ["snapshot_date"]
        write("daily_nutrition.csv", snap_keys, [[s.get(k) for k in snap_keys] for s in data["daily_snapshots"]])
        write(
            "weights.csv",
            ["date", "weight_kg", "body_fat_pct", "waist_cm", "chest_cm", "hips_cm", "arm_cm", "thigh_cm", "neck_cm", "note"],
            [
                [w["entry_date"], w["weight_kg"], w["body_fat_pct"] or "", *[(w["measurements"] or {}).get(k, "") for k in ("waist", "chest", "hips", "arm", "thigh", "neck")], w["note"] or ""]
                for w in data["weights"]
            ],
        )
        write(
            "custom_foods.csv",
            ["name", "category", "preparation", "basis", "energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "confidence", "aliases", "servings", "deleted"],
            [
                [f["name"], f["category"] or "", f["preparation"], f["nutrition_basis"], f["energy_kcal"], f["protein_g"], f["carbs_g"], f["fat_g"], f["fiber_g"], f["sugar_g"],
                 f["confidence"], ";".join(f["aliases"]), ";".join(f"{s['name']}:{s['grams']}" for s in f["servings"]), bool(f["deleted_at"])]
                for f in data["foods"]
            ],
        )
        write("targets.csv", ["day_type", "effective_from", "energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "enabled"],
              [[t[k] for k in ("day_type", "effective_from", "energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "enabled")] for t in data["targets"]])
    return buf.getvalue()


# --------------------------------------------------------------------------------------
# Import (merge into the current account)
# --------------------------------------------------------------------------------------


def _d(v: Any) -> Decimal | None:
    return None if v in (None, "") else Decimal(str(v))


def _date(v: Any) -> dt.date | None:
    return dt.date.fromisoformat(v) if v else None


def _time(v: Any) -> dt.time | None:
    return dt.time.fromisoformat(v) if v else None


def import_json(db: Session, user: AppUser, data: dict) -> dict[str, int]:
    if data.get("app") != "NutriLoop" or data.get("export_version") != EXPORT_VERSION:
        raise BadRequest("This file isn't a NutriLoop export (version 1).")
    uid = user.id
    stats = {"foods": 0, "recipes": 0, "saved_meals": 0, "plans": 0, "food_logs": 0, "weights": 0, "targets": 0, "skipped": 0}
    seed_ids = {k: i for k, i in db.execute(select(Food.seed_key, Food.id).where(Food.seed_key.is_not(None))).all()}
    food_cats = {c.slug: c.id for c in db.scalars(select(FoodCategory).where(FoodCategory.owner_id.is_(None)))}
    meal_cats = {c.name: c.id for c in db.scalars(select(MealCategory).where(MealCategory.owner_id == uid))}
    food_map: dict[int, int] = {}
    recipe_map: dict[int, int] = {}

    def resolve_food(ref: dict | None) -> int | None:
        if not ref:
            return None
        if "seed_key" in ref:
            return seed_ids.get(ref["seed_key"])
        return food_map.get(ref.get("id"))

    for c in data.get("meal_categories", []):
        if c["name"] not in meal_cats:
            mc = MealCategory(owner_id=uid, name=c["name"], position=c.get("position", 99), default_time=_time(c.get("default_time")))
            db.add(mc)
            db.flush()
            meal_cats[c["name"]] = mc.id

    if data.get("profile"):
        p = db.scalar(select(UserProfile).where(UserProfile.owner_id == uid))
        src = data["profile"]
        for k in ("name", "sex", "goal", "activity_level", "unit_system"):
            if src.get(k) is not None:
                setattr(p, k, src[k])
        for k in ("height_cm", "current_weight_kg", "target_weight_kg"):
            if src.get(k) is not None:
                setattr(p, k, _d(src[k]))
        if src.get("birth_date"):
            p.birth_date = _date(src["birth_date"])

    for s in data.get("schedule", []):
        row = db.scalar(select(ActivitySchedule).where(ActivitySchedule.owner_id == uid, ActivitySchedule.weekday == s["weekday"]))
        if row:
            row.day_type, row.workout_label, row.workout_time = s["day_type"], s.get("workout_label"), _time(s.get("workout_time"))

    for t in data.get("targets", []):
        row = db.scalar(
            select(NutritionTarget).where(NutritionTarget.owner_id == uid, NutritionTarget.day_type == t["day_type"], NutritionTarget.effective_from == _date(t["effective_from"]))
        )
        if row is None:
            row = NutritionTarget(owner_id=uid, day_type=t["day_type"], effective_from=_date(t["effective_from"]))
            db.add(row)
        for k in ("energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g"):
            setattr(row, k, _d(t[k]))
        row.enabled = t.get("enabled", True)
        stats["targets"] += 1

    for f in data.get("foods", []):
        food = Food(
            owner_id=uid,
            name=f["name"],
            brand=f.get("brand"),
            description=f.get("description"),
            preparation=f.get("preparation") or "raw",
            nutrition_basis=f.get("nutrition_basis") or "raw_weight",
            category_id=food_cats.get(f.get("category")),
            confidence=f.get("confidence") or "estimate",
            source_note=f.get("source_note"),
            is_archived=bool(f.get("is_archived")),
            deleted_at=dt.datetime.fromisoformat(f["deleted_at"]) if f.get("deleted_at") else None,
            density_g_per_ml=_d(f.get("density_g_per_ml")),
            derived_from_id=resolve_food(f.get("derived_from")),
            version=int(f.get("version") or 1),
            **{k: _d(f[k]) or Decimal(0) for k in ("energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g")},
            aliases=[FoodAlias(alias=a) for a in f.get("aliases", [])],
            servings=[FoodServingUnit(name=s["name"], grams=_d(s["grams"]), is_default=bool(s.get("is_default")), position=i) for i, s in enumerate(f.get("servings", []))],
            nutrients=[FoodNutrient(nutrient_code=k, amount_per_100g=_d(v)) for k, v in (f.get("extras") or {}).items()],
        )
        db.add(food)
        db.flush()
        food_map[f["id"]] = food.id
        stats["foods"] += 1

    for ref in data.get("favorites", []):
        fid = resolve_food(ref)
        if fid and db.get(UserFoodFavorite, (uid, fid)) is None:
            db.add(UserFoodFavorite(owner_id=uid, food_id=fid))

    for r in data.get("recipes", []):
        ings = []
        for i in r.get("ingredients", []):
            fid = resolve_food(i.get("food"))
            if fid is None:
                stats["skipped"] += 1
                continue
            ings.append(RecipeIngredient(food_id=fid, quantity=_d(i["quantity"]), unit=i["unit"], grams=_d(i["grams"]), position=i.get("position", 0), note=i.get("note")))
        recipe = Recipe(
            owner_id=uid,
            name=r["name"],
            description=r.get("description"),
            instructions=r.get("instructions"),
            servings=_d(r.get("servings")) or Decimal(1),
            cooked_weight_g=_d(r.get("cooked_weight_g")),
            is_archived=bool(r.get("is_archived")),
            deleted_at=dt.datetime.fromisoformat(r["deleted_at"]) if r.get("deleted_at") else None,
            ingredients=ings,
        )
        db.add(recipe)
        db.flush()
        recipe_map[r["id"]] = recipe.id
        stats["recipes"] += 1

    def make_items(model, rows) -> list:
        out = []
        for i in rows:
            fid = resolve_food(i.get("food"))
            rid = recipe_map.get(i.get("recipe_id")) if i.get("recipe_id") else None
            if (fid is None) == (rid is None):
                stats["skipped"] += 1
                continue
            out.append(model(food_id=fid, recipe_id=rid, quantity=_d(i["quantity"]), unit=i["unit"], grams=_d(i["grams"]), position=i.get("position", 0)))
        return out

    for t in data.get("saved_meals", []):
        db.add(MealTemplate(owner_id=uid, name=t["name"], description=t.get("description"), meal_category_id=meal_cats.get(t.get("meal_category")), is_archived=bool(t.get("is_archived")), items=make_items(MealTemplateItem, t.get("items", []))))
        stats["saved_meals"] += 1

    for p in data.get("plans", []):
        plan = DietPlan(owner_id=uid, name=p["name"], description=p.get("description"), is_active=False, is_archived=bool(p.get("is_archived")))
        for d in p.get("days", []):
            day = PlanDay(name=d["name"], position=d.get("position", 0), weekdays=d.get("weekdays", []), day_type=d.get("day_type", "any"))
            for m in d.get("meals", []):
                day.meals.append(PlannedMeal(name=m["name"], meal_category_id=meal_cats.get(m.get("meal_category")), position=m.get("position", 0), time_of_day=_time(m.get("time_of_day")), items=make_items(PlannedMealItem, m.get("items", []))))
            plan.days.append(day)
        db.add(plan)
        stats["plans"] += 1

    touched_dates: set[dt.date] = set()
    for lg in data.get("food_logs", []):
        log = FoodLog(owner_id=uid, log_date=_date(lg["log_date"]), logged_time=_time(lg.get("logged_time")), meal_category_id=meal_cats.get(lg.get("meal_category")), meal_label=lg.get("meal_label"), source="import", note=lg.get("note"))
        for i in lg.get("items", []):
            log.items.append(
                FoodLogItem(
                    food_id=resolve_food(i.get("food")),
                    recipe_id=recipe_map.get(i.get("recipe_id")) if i.get("recipe_id") else None,
                    name_snapshot=i["name_snapshot"],
                    quantity=_d(i["quantity"]),
                    unit_label=i["unit_label"],
                    grams=_d(i["grams"]) or Decimal(0),
                    extra_nutrients=i.get("extra_nutrients") or {},
                    basis_per_100g=i.get("basis_per_100g"),
                    food_version=i.get("food_version"),
                    is_estimate=bool(i.get("is_estimate")),
                    **{k: _d(i[k]) or Decimal(0) for k in ("energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g")},
                )
            )
        db.add(log)
        touched_dates.add(log.log_date)
        stats["food_logs"] += 1

    for s in data.get("daily_snapshots", []):
        date = _date(s["snapshot_date"])
        row = db.scalar(select(DailyNutritionSnapshot).where(DailyNutritionSnapshot.owner_id == uid, DailyNutritionSnapshot.snapshot_date == date))
        if row is None:
            row = DailyNutritionSnapshot(owner_id=uid, snapshot_date=date)
            db.add(row)
        row.day_type = s.get("day_type") or "rest"
        row.day_type_override = s.get("day_type_override")
        for k in ("target_energy_kcal", "target_protein_g", "target_carbs_g", "target_fat_g", "target_fiber_g", "planned_energy_kcal", "planned_protein_g", "planned_carbs_g", "planned_fat_g", "planned_fiber_g"):
            setattr(row, k, _d(s.get(k)) if k.startswith("target_") else (_d(s.get(k)) or Decimal(0)))
        row.planned_meal_count = s.get("planned_meal_count") or 0
        row.completed_meal_count = s.get("completed_meal_count") or 0
        row.note = s.get("note")

    for w in data.get("weights", []):
        date = _date(w["entry_date"])
        row = db.scalar(select(WeightEntry).where(WeightEntry.owner_id == uid, WeightEntry.entry_date == date))
        if row is None:
            row = WeightEntry(owner_id=uid, entry_date=date)
            db.add(row)
        row.weight_kg, row.body_fat_pct, row.measurements, row.note = _d(w["weight_kg"]), _d(w.get("body_fat_pct")), w.get("measurements") or {}, w.get("note")
        stats["weights"] += 1

    db.flush()
    # consumed totals for imported days are recomputed from the imported journal
    from app.services.snapshots import refresh_snapshot

    for date in sorted(touched_dates | {_date(s["snapshot_date"]) for s in data.get("daily_snapshots", [])}):
        refresh_snapshot(db, user, date)
    return stats


# --------------------------------------------------------------------------------------
# Reset
# --------------------------------------------------------------------------------------


def reset_data(db: Session, user: AppUser, scope: str) -> None:
    uid = user.id
    journal_tables = [FoodLog, DailyNutritionSnapshot, DayPlan, WeightEntry]
    for model in journal_tables:
        db.execute(delete(model).where(model.owner_id == uid))
    if scope == "all":
        for model in (DietPlan, MealTemplate):
            db.execute(delete(model).where(model.owner_id == uid))
        db.execute(delete(UserFoodFavorite).where(UserFoodFavorite.owner_id == uid))
        # recipes and foods may be referenced by each other; remove in dependency order
        db.execute(delete(RecipeIngredient).where(RecipeIngredient.recipe_id.in_(select(Recipe.id).where(Recipe.owner_id == uid))))
        db.execute(delete(Recipe).where(Recipe.owner_id == uid))
        db.execute(delete(Food).where(Food.owner_id == uid))
        db.execute(delete(FoodCategory).where(FoodCategory.owner_id == uid))
        for model in (NutritionTarget, ActivitySchedule, MealCategory, ProfileHistory, UserProfile):
            db.execute(delete(model).where(model.owner_id == uid))
        db.flush()
        name = ""
        bootstrap_user(db, user, name)
    db.flush()



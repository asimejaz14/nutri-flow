"""Export (JSON / CSV zip), import (JSON from a NutriLoop export) and reset."""
import csv
import io
import json
import zipfile
from datetime import UTC, date, datetime

from fastapi import APIRouter, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import delete, select

from app.api.deps import DB, CurrentUser
from app.api.serializers import food_full, log_out, recipe_out, target_out, template_out
from app.api.plans import plan_out
from app.core.errors import DomainError
from app.models import (
    ActivitySchedule, DailyNutritionSnapshot, DayMeal, DayState, DayTypeOverride, DietPlan, Food, FoodCategory, FoodLog,
    HouseholdMember, MealCategory, MealTemplate, NutritionTargetSet, ProfileHistory, Recipe, UserFoodPref, UserProfile, WeightEntry,
)
from app.api.profile import profile_out
from app.api.progress import w_out
from app.api.household import member_out
from app.services.bootstrap import bootstrap_user

router = APIRouter(prefix="/data", tags=["data"])
EXPORT_VERSION = 1


def _export(db, uid: int) -> dict:
    return {
        "format": "nutriloop-export", "version": EXPORT_VERSION, "exported_at": datetime.now(UTC).isoformat(),
        "profile": profile_out(db, db.get(UserProfile, uid), uid),
        "targets": [target_out(t) for t in db.scalars(select(NutritionTargetSet).where(NutritionTargetSet.user_id == uid))],
        "schedule": [{"weekday": s.weekday, "day_type": s.day_type} for s in db.scalars(select(ActivitySchedule).where(ActivitySchedule.user_id == uid))],
        "meal_categories": [{"id": c.id, "name": c.name, "slug": c.slug, "position": c.position} for c in db.scalars(select(MealCategory).where(MealCategory.user_id == uid))],
        "food_categories": [{"id": c.id, "name": c.name, "slug": c.slug} for c in db.scalars(select(FoodCategory).where(FoodCategory.user_id == uid))],
        "foods": [food_full(f) for f in db.scalars(select(Food).where(Food.user_id == uid)).unique()],
        "recipes": [recipe_out(r) for r in db.scalars(select(Recipe).where(Recipe.user_id == uid))],
        "meal_templates": [template_out(t) for t in db.scalars(select(MealTemplate).where(MealTemplate.user_id == uid))],
        "plans": [plan_out(p) for p in db.scalars(select(DietPlan).where(DietPlan.user_id == uid))],
        "logs": [log_out(l) for l in db.scalars(select(FoodLog).where(FoodLog.user_id == uid).order_by(FoodLog.date, FoodLog.logged_at))],
        "weights": [w_out(w) for w in db.scalars(select(WeightEntry).where(WeightEntry.user_id == uid).order_by(WeightEntry.date))],
        "household": [member_out(m) for m in db.scalars(select(HouseholdMember).where(HouseholdMember.user_id == uid))],
    }


@router.get("/export.json")
def export_json(user: CurrentUser, db: DB):
    body = json.dumps(_export(db, user.id), indent=2, default=str)
    return Response(body, media_type="application/json",
                    headers={"Content-Disposition": f'attachment; filename="nutriloop-{date.today()}.json"'})


@router.get("/export.zip")
def export_csv(user: CurrentUser, db: DB):
    data = _export(db, user.id)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        def write(name, header, rows):
            s = io.StringIO()
            w = csv.writer(s)
            w.writerow(header)
            w.writerows(rows)
            z.writestr(name, s.getvalue())

        write("food_journal.csv", ["date", "time", "meal", "entry", "food", "quantity", "unit", "grams", "kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "estimate"],
              [[l["date"], l["logged_at"], l["meal_category"], l["title"], i["name"], i["quantity"], i["unit"], i["grams"],
                *(i["nutrients"][k] for k in ("kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g")), i["is_estimate"]]
               for l in data["logs"] for i in l["items"]])
        write("weights.csv", ["date", "weight_kg", "body_fat_pct", "waist_cm", "chest_cm", "hips_cm", "arm_cm", "thigh_cm", "note"],
              [[w["date"], w["weight_kg"], w["body_fat_pct"], w["waist_cm"], w["chest_cm"], w["hips_cm"], w["arm_cm"], w["thigh_cm"], w["note"]] for w in data["weights"]])
        write("custom_foods.csv", ["name", "category", "preparation", "basis", "kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "quality", "aliases"],
              [[f["name"], f["category"], f["preparation"], f["nutrient_basis"], *(f["per100"][k] for k in ("kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g")),
                f["data_quality"], ";".join(f["aliases"])] for f in data["foods"]])
        snaps = db.scalars(select(DailyNutritionSnapshot).where(DailyNutritionSnapshot.user_id == user.id).order_by(DailyNutritionSnapshot.date))
        write("daily_totals.csv", ["date", "day_type", "kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "target_kcal", "target_protein_g", "target_carbs_g", "target_fat_g", "target_fiber_g"],
              [[s.date, s.day_type, s.kcal, s.protein_g, s.carbs_g, s.fat_g, s.fiber_g, s.target_kcal, s.target_protein_g, s.target_carbs_g, s.target_fat_g, s.target_fiber_g] for s in snaps])
        z.writestr("full_export.json", json.dumps(data, indent=2, default=str))
    return Response(buf.getvalue(), media_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="nutriloop-{date.today()}.zip"'})


@router.post("/import")
async def import_json(file: UploadFile, user: CurrentUser, db: DB):
    """Imports custom foods, weights and journal entries (as snapshots) from a NutriLoop JSON export. Additive; never deletes."""
    try:
        data = json.loads((await file.read()).decode("utf-8"))
    except Exception:
        raise DomainError("File is not valid JSON")
    if data.get("format") != "nutriloop-export":
        raise DomainError("This file is not a NutriLoop export")
    from app.models import FoodLogItem
    from app.services.foods import create_food
    from app.services.daily import recompute_snapshot
    counts = {"foods": 0, "weights": 0, "logs": 0, "skipped": 0}
    existing_names = {n.lower() for n in db.scalars(select(Food.name).where(Food.user_id == user.id))}
    for f in data.get("foods", []):
        if f["name"].lower() in existing_names:
            counts["skipped"] += 1
            continue
        p = f["per100"]
        create_food(db, user.id, {"name": f["name"], "preparation": f.get("preparation", "other"), "nutrient_basis": f.get("nutrient_basis", "as_sold"),
                                  "kcal": p["kcal"], "protein_g": p["protein_g"], "carbs_g": p["carbs_g"], "fat_g": p["fat_g"],
                                  "fiber_g": p.get("fiber_g", 0), "sugar_g": p.get("sugar_g"), "aliases": f.get("aliases", []),
                                  "servings": f.get("servings", []), "density_g_per_ml": f.get("density_g_per_ml"),
                                  "data_quality": "estimate" if f.get("data_quality") == "estimate" else "user"})
        counts["foods"] += 1
    for w in data.get("weights", []):
        d = date.fromisoformat(w["date"])
        if db.scalar(select(WeightEntry.id).where(WeightEntry.user_id == user.id, WeightEntry.date == d)):
            counts["skipped"] += 1
            continue
        db.add(WeightEntry(user_id=user.id, date=d, **{k: w.get(k) for k in ("weight_kg", "body_fat_pct", "waist_cm", "chest_cm", "hips_cm", "arm_cm", "thigh_cm", "note")}))
        counts["weights"] += 1
    touched = set()
    for l in data.get("logs", []):
        d = date.fromisoformat(l["date"])
        log = FoodLog(user_id=user.id, date=d, logged_at=datetime.fromisoformat(l["logged_at"]), title=l.get("title"),
                      entry_type=l.get("entry_type") or "food", note=l.get("note"))
        log.items = [FoodLogItem(position=i, name_snapshot=it["name"], quantity=it["quantity"], unit=it["unit"], grams=it.get("grams"),
                                 is_estimate=it.get("is_estimate", False), estimate_note=it.get("estimate_note"), extra=it.get("extra") or {},
                                 **{k: it["nutrients"][k] for k in ("kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g")})
                     for i, it in enumerate(l["items"])]
        db.add(log)
        touched.add(d)
        counts["logs"] += 1
    db.flush()
    for d in touched:
        recompute_snapshot(db, user.id, d)
    db.commit()
    return counts


class ResetIn(BaseModel):
    confirm: str
    keep_profile: bool = True


@router.post("/reset")
def reset(body: ResetIn, user: CurrentUser, db: DB):
    if body.confirm != "RESET":
        raise DomainError("Type RESET to confirm")
    uid = user.id
    for model in (FoodLog, DayMeal, DayState, DailyNutritionSnapshot, WeightEntry, DietPlan, MealTemplate, Recipe,
                  UserFoodPref, NutritionTargetSet, DayTypeOverride, ProfileHistory, HouseholdMember):
        db.execute(delete(model).where(model.user_id == uid))
    db.execute(delete(Food).where(Food.user_id == uid, Food.overrides_food_id.is_not(None)))
    db.execute(delete(Food).where(Food.user_id == uid))
    db.execute(delete(FoodCategory).where(FoodCategory.user_id == uid))
    db.execute(delete(MealCategory).where(MealCategory.user_id == uid))
    db.execute(delete(ActivitySchedule).where(ActivitySchedule.user_id == uid))
    if not body.keep_profile:
        db.execute(delete(UserProfile).where(UserProfile.user_id == uid))
    db.flush()
    bootstrap_user(db, uid, with_profile=not body.keep_profile)
    if not body.keep_profile:
        pass
    db.commit()
    return {"ok": True}

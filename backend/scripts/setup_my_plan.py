"""Set up Asim's starting profile, targets and weekly diet plan (noon training) for an existing account.

Based on "Muscle-Building Diet Plan — 72 kg" (2,650 kcal · 150 g P · 345 g C · 75 g F), re-timed for:
wake ~10:30–11:00 with coffee + breakfast, gym at 12:00 noon, 6 sessions a week (Sunday rest assumed).

Usage (from the backend folder; uses DATABASE_URL from .env):
    .venv\\Scripts\\python scripts\\setup_my_plan.py --email you@example.com
Safe to re-run: custom foods/recipes are reused by name and the plan is rebuilt.
Does not touch the account's password, journal or weigh-ins.
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import func, select  # noqa: E402

from app.core.db import SessionLocal  # noqa: E402
from app.core.security import get_current_user  # noqa: E402
from app.main import app  # noqa: E402
from app.models import User  # noqa: E402

PLAN_NAME = "Muscle building — noon gym"
API = "/api/v1"

PROFILE = {
    "sex": "male", "birth_date": "1996-06-15", "height_cm": 178, "current_weight_kg": 72,
    "goal": "maintenance", "activity_level": "moderate", "timezone": "Asia/Karachi", "onboarding_complete": True,
}
TARGETS = {"day_type": "default", "kcal": 2650, "protein_g": 150, "carbs_g": 345, "fat_g": 75, "fiber_g": 40, "source": "manual"}

# Meal slots and their default times (existing categories are retimed; missing ones are created)
SLOTS = [
    ("Breakfast", "breakfast", "10:45"), ("Post-workout", "post-workout", "13:15"), ("Lunch", "lunch", "15:00"),
    ("Snacks", "snacks", "18:30"), ("Dinner", "dinner", "21:30"), ("Before bed", "before-bed", "00:30"),
]

# Custom foods not in the seed library. Values are per 100 g of the food as weighed.
CUSTOM_FOODS = [
    {"name": "Plain chapati (40 g atta)", "category": "Breads", "preparation": "baked", "nutrient_basis": "raw",
     "kcal": 340, "protein_g": 13.2, "carbs_g": 72, "fat_g": 2.5, "fiber_g": 10.7, "sugar_g": 0.4,
     "servings": [{"name": "piece", "grams": 40}], "default_unit": "piece", "data_quality": "user", "confidence": "high",
     "source_ref": "Whole-wheat atta values; 1 piece = one chapati made from 40 g dry atta, no ghee",
     "aliases": ["chapati", "my chapati"], "description": "Weighed as dry atta: 1 piece = 40 g atta. Matches the diet plan's 135 kcal per chapati."},
    {"name": "Bhuna chana (roasted, with chilka)", "category": "Daal & legumes", "preparation": "roasted", "nutrient_basis": "as_sold",
     "kcal": 375, "protein_g": 20, "carbs_g": 57.5, "fat_g": 5, "fiber_g": 17, "sugar_g": 8,
     "servings": [{"name": "cup", "grams": 110}, {"name": "handful", "grams": 30}], "default_unit": "g", "data_quality": "estimate", "confidence": "medium",
     "source_ref": "From the diet plan: 40 g ≈ 150 kcal, 8 g P, 23 g C, 2 g F", "aliases": ["bhuna chana", "roasted chana", "bhunay chanay"]},
    {"name": "Creatine monohydrate", "category": "Packaged foods", "preparation": "other", "nutrient_basis": "as_sold",
     "kcal": 0, "protein_g": 0, "carbs_g": 0, "fat_g": 0, "fiber_g": 0, "servings": [{"name": "scoop", "grams": 5}],
     "default_unit": "g", "data_quality": "user", "confidence": "high", "source_ref": "No calories", "aliases": ["creatine"]},
]

# Recipes = one portion of a dish, so 1 serving = your plate.
# Each entry: name, ingredients [(food search, exact food name, qty, unit)], cooked weight (optional)
RECIPES = {
    "Anda bhurji (3 eggs)": [("Egg, whole, raw", 3, "piece"), ("Vegetable / canola oil", 1, "tsp"), ("Onion, raw", 0.5, "piece"),
                             ("Tomato, raw", 1, "piece"), ("Green chili, raw", 1, "piece")],
    "Chicken salan (my portion)": [("Chicken breast, skinless, raw", 150, "g"), ("Vegetable / canola oil", 2, "tsp"),
                                   ("Onion, raw", 0.5, "piece"), ("Tomato, raw", 1, "piece")],
    "Chicken karahi (my portion)": [("Chicken breast, skinless, raw", 150, "g"), ("Vegetable / canola oil", 2, "tsp"),
                                    ("Tomato, raw", 1.5, "piece"), ("Green chili, raw", 2, "piece"), ("Ginger, raw", 1, "tsp")],
    "Beef salan (my portion)": [("Beef, boneless lean cuts, raw", 150, "g"), ("Vegetable / canola oil", 1, "tsp"),
                                ("Onion, raw", 0.5, "piece"), ("Tomato, raw", 1, "piece")],
    "Fish tawa or salan (my portion)": [("Rohu fish, raw", 190, "g"), ("Vegetable / canola oil", 2, "tsp"),
                                        ("Onion, raw", 0.5, "piece"), ("Tomato, raw", 1, "piece")],
    "Kachumber salad (full)": [("Cucumber, raw", 1, "piece"), ("Tomato, raw", 1, "piece"), ("Carrot, raw", 1, "piece"),
                               ("Onion, raw", 0.5, "piece"), ("Lemon, raw", 0.5, "piece")],
    "Masoor daal (60 g dry + tarka)": [("Masoor daal (red lentils), dry", 60, "g"), ("Vegetable / canola oil", 2, "tsp"), ("Onion, raw", 0.25, "piece"), ("Garlic, raw", 2, "piece")],
    "Moong daal (60 g dry + tarka)": [("Moong daal (mung beans), dry", 60, "g"), ("Vegetable / canola oil", 2, "tsp"), ("Onion, raw", 0.25, "piece"), ("Garlic, raw", 2, "piece")],
    "Lobia (60 g dry + tarka)": [("Lobia (black-eyed beans), dry", 60, "g"), ("Vegetable / canola oil", 2, "tsp"), ("Onion, raw", 0.25, "piece"), ("Garlic, raw", 2, "piece")],
    "Kala chana (60 g dry + tarka)": [("Black chickpeas (kala chana), dry", 60, "g"), ("Vegetable / canola oil", 2, "tsp"), ("Onion, raw", 0.25, "piece"), ("Garlic, raw", 2, "piece")],
    "Mash daal (60 g dry + tarka)": [("Mash daal (urad, black gram), dry", 60, "g"), ("Vegetable / canola oil", 2, "tsp"), ("Onion, raw", 0.25, "piece"), ("Garlic, raw", 2, "piece")],
    "Seasonal sabzi (200 g + 1 tsp oil)": [("Cauliflower, raw", 125, "g"), ("Spinach, raw", 125, "g"), ("Vegetable / canola oil", 1, "tsp")],
}
COOKED = {"Seasonal sabzi (200 g + 1 tsp oil)": 200}

# Weekly rotation from the plan (Mon..Sun)
ROTATION = [
    ("Chicken salan (my portion)", "Masoor daal (60 g dry + tarka)"),
    ("Chicken karahi (my portion)", "Moong daal (60 g dry + tarka)"),
    ("Beef salan (my portion)", "Masoor daal (60 g dry + tarka)"),
    ("Chicken salan (my portion)", "Lobia (60 g dry + tarka)"),
    ("Fish tawa or salan (my portion)", "Moong daal (60 g dry + tarka)"),
    ("Chicken salan (my portion)", "Kala chana (60 g dry + tarka)"),
    ("Chicken salan (my portion)", "Mash daal (60 g dry + tarka)"),
]


def main(email: str) -> None:
    with SessionLocal() as db:
        user = db.scalar(select(User).where(func.lower(User.email) == email.lower()))
        if user is None:
            raise SystemExit(f"No account for {email}. Register in the app first, then run this again.")
        db.expunge(user)
    app.dependency_overrides[get_current_user] = lambda: user
    c = TestClient(app)

    def ok(r, what):
        if r.status_code >= 400:
            raise SystemExit(f"{what} failed ({r.status_code}): {r.text}")
        return r.json()

    def exact_food(name: str) -> int:
        items = ok(c.get(f"{API}/foods", params={"q": name.split(",")[0].split("(")[0].strip(), "limit": 50}), f"search {name}")["items"]
        for f in items:
            if f["name"] == name:
                return f["id"]
        raise SystemExit(f"Food not found: {name}")

    ok(c.put(f"{API}/profile", json=PROFILE), "profile")
    ok(c.post(f"{API}/targets", json=[TARGETS]), "targets")
    ok(c.put(f"{API}/schedule", json=[{"weekday": w, "day_type": "gym" if w < 6 else "rest", "workout_time": "12:00" if w < 6 else None,
                                         "workout_label": ["Push", "Pull", "Legs", "Push", "Pull", "Legs", None][w]} for w in range(7)]), "schedule")

    cats = {m["slug"]: m for m in ok(c.get(f"{API}/meal-categories"), "categories")}
    for pos, (name, slug, t) in enumerate(SLOTS):
        if slug in cats:
            ok(c.patch(f"{API}/meal-categories/{cats[slug]['id']}", json={"name": name, "default_time": t, "position": pos}), f"category {name}")
        else:
            cats[slug] = ok(c.post(f"{API}/meal-categories", json={"name": name, "default_time": t, "position": pos}), f"category {name}")
    cat = {slug: cats[slug]["id"] for _, slug, _ in SLOTS}

    # Household: Ammi shares lunch and dinner at 75% of my portion (no targets of her own).
    ammi = {"name": "Ammi", "relation": "Mother", "portion_factor": 0.75, "sex": "female", "age": None,
            "activity_level": "light", "meal_category_ids": [cat["lunch"], cat["dinner"]], "is_active": True}
    current = {m["name"]: m["id"] for m in ok(c.get(f"{API}/household"), "household")}
    ok(c.put(f"{API}/household/{current['Ammi']}", json=ammi) if "Ammi" in current else c.post(f"{API}/household", json=ammi), "household Ammi")

    food_cats = {fc["name"]: fc["id"] for fc in ok(c.get(f"{API}/food-categories"), "food categories")}
    mine = {f["name"]: f["id"] for f in ok(c.get(f"{API}/foods", params={"scope": "mine", "limit": 100}), "my foods")["items"]}
    custom = {}
    for f in CUSTOM_FOODS:
        body = {k: v for k, v in f.items() if k != "category"} | {"category_id": food_cats.get(f["category"])}
        custom[f["name"]] = mine.get(f["name"]) or ok(c.post(f"{API}/foods", json=body), f"food {f['name']}")["id"]

    existing = {r["name"]: r["id"] for r in ok(c.get(f"{API}/recipes"), "recipes")}
    recipe = {}
    for name, ings in RECIPES.items():
        body = {"name": name, "servings": 1, "cooked_weight_g": COOKED.get(name),
                "description": "One portion from your diet plan.",
                "ingredients": [{"food_id": exact_food(fn), "quantity": q, "unit": u} for fn, q, u in ings]}
        recipe[name] = ok(c.put(f"{API}/recipes/{existing[name]}", json=body) if name in existing else c.post(f"{API}/recipes", json=body), f"recipe {name}")["id"]

    F = lambda name, q, u: {"food_id": exact_food(name), "quantity": q, "unit": u}  # noqa: E731
    R = lambda name: {"recipe_id": recipe[name], "quantity": 1, "unit": "serving"}  # noqa: E731
    chapati = {"food_id": custom["Plain chapati (40 g atta)"], "quantity": 2, "unit": "piece"}

    def day_meals(lunch: str, daal: str) -> list[dict]:
        return [
            {"name": "Breakfast", "meal_category_id": cat["breakfast"], "scheduled_time": "10:45",
             "items": [F("Coffee, black", 1, "cup"), R("Anda bhurji (3 eggs)"), chapati]},
            {"name": "Post-workout", "meal_category_id": cat["post-workout"], "scheduled_time": "13:15", "shared_with": [],
             "items": [F("Whey protein powder (typical)", 1, "scoop"), {"food_id": custom["Creatine monohydrate"], "quantity": 5, "unit": "g"},
                       F("Banana", 1, "piece"), F("Dates, deglet noor", 20, "g")]},
            {"name": "Lunch", "meal_category_id": cat["lunch"], "scheduled_time": "15:00",
             "items": [R(lunch), F("Rice, white basmati, dry", 65, "g"), R("Kachumber salad (full)"), F("Yogurt (dahi), plain whole milk", 150, "g")]},
            {"name": "Snacks", "meal_category_id": cat["snacks"], "scheduled_time": "18:30", "shared_with": [],
             "items": [{"food_id": custom["Bhuna chana (roasted, with chilka)"], "quantity": 40, "unit": "g"}, F("Guava", 120, "g"), F("Almonds", 10, "piece")]},
            {"name": "Dinner", "meal_category_id": cat["dinner"], "scheduled_time": "21:30",
             "items": [R(daal), R("Seasonal sabzi (200 g + 1 tsp oil)"), chapati]},
            {"name": "Before bed (optional)", "meal_category_id": cat["before-bed"], "scheduled_time": "00:30", "shared_with": [],
             "items": [F("Milk, whole (3.25%)", 200, "ml")]},
        ]

    for p in ok(c.get(f"{API}/plans", params={"include_archived": True}), "plans"):
        if p["name"] == PLAN_NAME:
            ok(c.delete(f"{API}/plans/{p['id']}"), "remove old plan")
    plan = ok(c.post(f"{API}/plans", json={
        "name": PLAN_NAME, "kind": "weekly",
        "description": "2,650 kcal recomposition plan, re-timed for waking ~10:45 and training at 12:00. Sunday is the rest day — same food.",
        "days": [{"weekday": w, "meals": day_meals(*ROTATION[w])} for w in range(7)],
    }), "plan")
    ok(c.post(f"{API}/plans/{plan['id']}/activate", params={"reset_today": True}), "activate")

    days = ok(c.get(f"{API}/plans/{plan['id']}"), "read plan")["days"]
    for d in days:
        t = d["totals"]
        print(f"{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][d['weekday']]}: {t['kcal']:.0f} kcal · P {t['protein_g']:.0f} · C {t['carbs_g']:.0f} · F {t['fat_g']:.0f} · fibre {t['fiber_g']:.0f}")
    print(f"Done — plan “{PLAN_NAME}” is active for {email}.")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--email", required=True)
    main(ap.parse_args().email)

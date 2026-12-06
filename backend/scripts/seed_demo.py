"""Create a demo account with a profile, targets, a weekly plan, journal history and weigh-ins.

Usage (API must be running):  python scripts/seed_demo.py [--base http://localhost:8000/api/v1]
Demo login:  demo@example.com / nutriloop-demo   (local development only)
Safe to re-run: if the account exists it just logs in and tops up today's data.
"""
import argparse
import random
from datetime import date, timedelta

import httpx

EMAIL, PASSWORD = "demo@example.com", "nutriloop-demo"


def main(base: str) -> None:
    c = httpx.Client(base_url=base, timeout=30)
    r = c.post("/auth/register", json={"email": EMAIL, "password": PASSWORD, "display_name": "Ali Raza"})
    fresh = r.status_code == 201
    if not fresh:
        r = c.post("/auth/login", json={"email": EMAIL, "password": PASSWORD})
    r.raise_for_status()
    c.headers["Authorization"] = f"Bearer {r.json()['access_token']}"

    def food(q: str) -> int:
        items = c.get("/foods", params={"q": q, "limit": 1}).json()["items"]
        assert items, q
        return items[0]["id"]

    today = date.fromisoformat(c.get("/profile").json()["today"])
    if fresh:
        c.put("/profile", json={"sex": "male", "birth_date": "1994-03-12", "height_cm": 176, "current_weight_kg": 82.4,
                                "target_weight_kg": 76, "goal": "fat_loss", "activity_level": "moderate", "onboarding_complete": True})
        c.post("/targets", json=[
            {"day_type": "default", "kcal": 2150, "protein_g": 165, "carbs_g": 210, "fat_g": 65, "fiber_g": 30, "effective_from": today.isoformat()},
            {"day_type": "gym", "kcal": 2300, "protein_g": 170, "carbs_g": 245, "fat_g": 65, "fiber_g": 32, "effective_from": today.isoformat()},
            {"day_type": "rest", "kcal": 2000, "protein_g": 160, "carbs_g": 180, "fat_g": 65, "fiber_g": 28, "effective_from": today.isoformat()},
        ]).raise_for_status()
        cats = {m["slug"]: m["id"] for m in c.get("/meal-categories").json()}
        ids = {k: food(q) for k, q in {
            "egg": "Egg, whole, hard-boiled", "paratha": "Paratha, plain", "chai": "Doodh pati chai", "roti": "Chapati / roti, whole wheat",
            "chicken": "Chicken breast, skinless, grilled", "rice": "Rice, white, boiled", "daal": "Daal masoor, home-cooked", "yogurt": "Yogurt (dahi)",
            "banana": "Banana", "almonds": "Almonds", "karahi": "Chicken karahi", "salad": "Kachumber salad", "oats": "Oats, rolled, dry",
            "milk": "Milk, whole", "greek": "Greek yogurt", "apple": "Apple", "chana": "Cholay (chickpea curry)", "whey": "Whey protein powder",
        }.items()}
        rec = c.post("/recipes", json={"name": "Chicken & chana pulao", "servings": 4, "cooked_weight_g": 1400, "ingredients": [
            {"food_id": food("Rice, white basmati, dry"), "quantity": 300, "unit": "g"},
            {"food_id": food("Chicken breast, skinless, raw"), "quantity": 500, "unit": "g"},
            {"food_id": food("Chickpeas (kabuli chana), boiled"), "quantity": 200, "unit": "g"},
            {"food_id": food("Vegetable / canola oil"), "quantity": 2, "unit": "tbsp"},
            {"food_id": food("Onion, raw"), "quantity": 1, "unit": "piece"},
        ]}).json()
        c.post("/meal-templates", json={"name": "Usual breakfast", "meal_category_id": cats["breakfast"], "items": [
            {"food_id": ids["egg"], "quantity": 2, "unit": "piece"}, {"food_id": ids["roti"], "quantity": 1, "unit": "piece"},
            {"food_id": ids["chai"], "quantity": 1, "unit": "cup"}]})
        c.post("/meal-templates", json={"name": "Post-gym shake", "meal_category_id": cats["snacks"], "items": [
            {"food_id": ids["whey"], "quantity": 1, "unit": "scoop"}, {"food_id": ids["milk"], "quantity": 300, "unit": "ml"}, {"food_id": ids["banana"], "quantity": 1, "unit": "piece"}]})

        def meals(dinner_main):
            return [
                {"name": "Breakfast", "meal_category_id": cats["breakfast"], "scheduled_time": "08:00", "items": [
                    {"food_id": ids["oats"], "quantity": 60, "unit": "g"}, {"food_id": ids["milk"], "quantity": 250, "unit": "ml"},
                    {"food_id": ids["egg"], "quantity": 2, "unit": "piece"}]},
                {"name": "Lunch", "meal_category_id": cats["lunch"], "scheduled_time": "13:30", "items": [
                    {"food_id": ids["chicken"], "quantity": 150, "unit": "g"}, {"food_id": ids["rice"], "quantity": 1, "unit": "cup"},
                    {"food_id": ids["salad"], "quantity": 1, "unit": "bowl"}]},
                {"name": "Snacks", "meal_category_id": cats["snacks"], "scheduled_time": "17:00", "items": [
                    {"food_id": ids["greek"], "quantity": 170, "unit": "g"}, {"food_id": ids["apple"], "quantity": 1, "unit": "piece"},
                    {"food_id": ids["almonds"], "quantity": 15, "unit": "piece"}]},
                {"name": "Dinner", "meal_category_id": cats["dinner"], "scheduled_time": "20:30", "items": dinner_main},
            ]
        dinner_a = [{"food_id": ids["roti"], "quantity": 2, "unit": "piece"}, {"food_id": ids["daal"], "quantity": 1, "unit": "bowl"},
                    {"food_id": ids["yogurt"], "quantity": 150, "unit": "g"}]
        dinner_b = [{"recipe_id": rec["id"], "quantity": 1, "unit": "serving"}, {"food_id": ids["salad"], "quantity": 1, "unit": "bowl"}]
        plan = c.post("/plans", json={"name": "Lean cut — weekly", "kind": "weekly", "description": "High protein, desi staples.",
                                      "days": [{"weekday": w, "meals": meals(dinner_b if w in (0, 2, 4) else dinner_a)} for w in range(7)]}).json()
        c.post(f"/plans/{plan['id']}/activate").raise_for_status()

        # history: 24 days of logs + weights
        rnd = random.Random(7)
        w = 83.6
        for back in range(24, 0, -1):
            d = (today - timedelta(days=back)).isoformat()
            if rnd.random() < 0.88:
                c.post("/logs", json={"date": d, "time": "08:15", "meal_category_id": cats["breakfast"], "entry_type": "meal", "template_id": None,
                                      "items": [{"food_id": ids["paratha" if rnd.random() < 0.3 else "roti"], "quantity": 1, "unit": "piece"},
                                                {"food_id": ids["egg"], "quantity": 2, "unit": "piece"}, {"food_id": ids["chai"], "quantity": 1, "unit": "cup"}]})
                c.post("/logs", json={"date": d, "time": "13:40", "meal_category_id": cats["lunch"], "items": [
                    {"food_id": ids["chicken"], "quantity": rnd.choice([120, 150, 180]), "unit": "g"}, {"food_id": ids["rice"], "quantity": rnd.choice([1, 1, 1.5]), "unit": "cup"}]})
                c.post("/logs", json={"date": d, "time": "17:10", "meal_category_id": cats["snacks"], "items": [
                    {"food_id": ids["yogurt"], "quantity": 200, "unit": "g"}, {"food_id": ids["banana"], "quantity": 1, "unit": "piece"}]})
                dinner = [{"food_id": ids["karahi"], "quantity": 1, "unit": "serving"}, {"food_id": ids["roti"], "quantity": 2, "unit": "piece"}] if rnd.random() < 0.35 else \
                         [{"food_id": ids["daal"], "quantity": 1, "unit": "bowl"}, {"food_id": ids["roti"], "quantity": 2, "unit": "piece"}, {"food_id": ids["salad"], "quantity": 1, "unit": "bowl"}]
                c.post("/logs", json={"date": d, "time": "20:45", "meal_category_id": cats["dinner"], "items": dinner})
            w -= rnd.uniform(-0.15, 0.32)
            if back % 2 == 0 or rnd.random() < 0.4:
                c.put("/weights", json={"date": d, "weight_kg": round(w, 1), "waist_cm": round(90 - (24 - back) * 0.08, 1) if back % 7 == 0 else None})

    # today: breakfast eaten from plan, one unplanned snack
    day = c.get(f"/days/{today.isoformat()}").json()
    if day["meals"] and day["meals"][0]["status"] == "planned":
        c.post(f"/days/{today.isoformat()}/meals/{day['meals'][0]['id']}/eat", json={})
    if not day["counts"]["unplanned_logs"]:
        c.post("/logs", json={"date": today.isoformat(), "time": "11:00", "entry_type": "food", "items": [
            {"food_id": food("Samosa"), "quantity": 2, "unit": "piece"}, {"food_id": food("Doodh pati chai"), "quantity": 1, "unit": "cup"}]})
    print(f"Demo ready — log in as {EMAIL} / {PASSWORD}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:8000/api/v1")
    main(ap.parse_args().base)

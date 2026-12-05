"""End-to-end API tests covering the acceptance criteria."""

import datetime as dt
from zoneinfo import ZoneInfo

import pytest

from tests.conftest import food_id
from tests.test_seed import _food_payload

TODAY = dt.datetime.now(ZoneInfo("Asia/Karachi")).date()
TARGETS = {"energy_kcal": 2200, "protein_g": 150, "carbs_g": 230, "fat_g": 70, "fiber_g": 30}


def set_targets(c, **over):
    r = c.put("/api/targets", json={"default": {**TARGETS, **over}})
    assert r.status_code == 200, r.text
    return r.json()


def approx(a, b, tol=0.01):
    return abs(float(a) - float(b)) <= tol


# ---------------------------------------------------------------- auth & profile


def test_auth_flow(client):
    assert client.get("/api/auth/me").status_code == 401
    r = client.post("/api/auth/register", json={"email": "A@Example.com", "password": "Str0ngPassw0rd"})
    assert r.status_code == 200
    assert client.post("/api/auth/register", json={"email": "a@example.com", "password": "Str0ngPassw0rd"}).status_code == 409
    client.post("/api/auth/logout")
    assert client.post("/api/auth/login", json={"email": "a@example.com", "password": "wrong"}).status_code == 400
    assert client.post("/api/auth/login", json={"email": "a@example.com", "password": "Str0ngPassw0rd"}).status_code == 200
    assert client.get("/api/auth/me").json()["email"] == "a@example.com"


def test_profile_estimates_and_targets(user_client):
    c = user_client
    r = c.put("/api/profile", json={"name": "Ali", "birth_date": "1995-06-01", "sex": "male", "height_cm": 178, "current_weight_kg": 80, "goal": "fat_loss", "activity_level": "moderate"})
    est = r.json()["estimates"]
    age = r.json()["age"]
    assert approx(est["bmr"], 10 * 80 + 6.25 * 178 - 5 * age + 5)
    assert approx(est["tdee"], est["bmr"] * 1.55)
    assert est["suggested"]["default"]["energy_kcal"] < est["tdee"]
    set_targets(c)
    t = c.get("/api/targets").json()
    assert t["current"]["default"]["energy_kcal"] == 2200
    # macros wildly inconsistent with energy are rejected
    assert c.put("/api/targets", json={"default": {**TARGETS, "carbs_g": 900}}).status_code == 400


def test_gym_and_rest_targets_follow_schedule(user_client):
    c = user_client
    c.put("/api/targets", json={"default": TARGETS, "use_day_types": True, "gym": {**TARGETS, "energy_kcal": 2500, "carbs_g": 300}, "rest": {**TARGETS, "energy_kcal": 2000, "carbs_g": 180}})
    c.put("/api/schedule", json=[{"weekday": TODAY.weekday(), "day_type": "gym"}])
    assert c.get(f"/api/day/{TODAY}").json()["target"]["energy_kcal"] == 2500
    c.put(f"/api/day-type/{TODAY}?day_type=rest")
    day = c.get(f"/api/day/{TODAY}").json()
    assert day["day_type"] == "rest" and day["day_type_source"] == "override"
    assert day["target"]["energy_kcal"] == 2000
    # turning day types off falls back to default
    c.put("/api/targets", json={"default": TARGETS, "use_day_types": False})
    assert c.get(f"/api/day/{TODAY}").json()["target"]["energy_kcal"] == 2200


# ---------------------------------------------------------------- foods


def test_search_matches_names_aliases_and_typos(db, user_client):
    c = user_client
    names = [f["name"] for f in c.get("/api/foods?q=chawal").json()["items"][:3]]
    assert any("Rice" in n for n in names)
    assert c.get("/api/foods?q=chapatti").json()["items"][0]["name"].startswith("Roti")
    assert c.get("/api/foods?q=lobia").json()["total"] >= 3
    assert c.get("/api/foods?q=zzzzqqq").json()["total"] == 0


def test_system_foods_read_only_and_customise_shadows(db, user_client):
    c = user_client
    rice = food_id(db, "rice_white_cooked")
    original = c.get(f"/api/foods/{rice}").json()
    assert original["is_system"] and original["source"]["key"] == "usda_sr_legacy"
    assert c.put(f"/api/foods/{rice}", json=_food_payload(original)).status_code == 403
    custom = c.post(f"/api/foods/{rice}/duplicate?customise=true").json()
    assert custom["derived_from_id"] == rice and not custom["is_system"]
    ids = [f["id"] for f in c.get("/api/foods?q=boiled rice").json()["items"]]
    assert custom["id"] in ids and rice not in ids  # user copy replaces the original in their search


def test_custom_food_crud_validation_and_units(db, user_client):
    c = user_client
    payload = {"name": "Protein oats (homemade)", "energy_kcal": 380, "protein_g": 25, "carbs_g": 50, "fat_g": 8, "fiber_g": 8, "sugar_g": 3, "servings": [{"name": "scoop", "grams": 40, "is_default": True}], "aliases": ["my oats"]}
    food = c.post("/api/foods", json=payload).json()
    assert food["confidence"] == "estimate" and food["servings"][0]["grams"] == 40
    assert c.post("/api/foods", json={**payload, "protein_g": 60, "carbs_g": 50}).status_code == 400  # macros > 100 g
    assert c.post("/api/foods", json={**payload, "fiber_g": 60}).status_code == 400  # fiber > carbs
    r = c.post(f"/api/foods/{food['id']}/portion", json={"quantity": 2, "unit": "scoop"})
    assert approx(r.json()["nutrients"]["energy_kcal"], 304)
    assert c.post(f"/api/foods/{food['id']}/portion", json={"quantity": 100, "unit": "ml"}).status_code == 400  # no density
    assert c.get("/api/foods?q=my oats").json()["items"][0]["id"] == food["id"]


def test_duplicate_names_allowed_for_user_foods(user_client):
    c = user_client
    p = {"name": "Chicken karahi", "energy_kcal": 200, "protein_g": 15, "carbs_g": 4, "fat_g": 14}
    a, b = c.post("/api/foods", json=p).json(), c.post("/api/foods", json=p).json()
    assert a["id"] != b["id"]


def test_editing_and_deleting_food_keeps_history(db, user_client):
    c = user_client
    set_targets(c)
    food = c.post("/api/foods", json={"name": "Shop kebab", "energy_kcal": 250, "protein_g": 20, "carbs_g": 5, "fat_g": 17, "servings": [{"name": "piece", "grams": 50, "is_default": True}]}).json()
    log = c.post("/api/logs", json={"log_date": str(TODAY), "items": [{"food_id": food["id"], "quantity": 2, "unit": "piece"}]}).json()
    assert approx(log["totals"]["energy_kcal"], 250)
    edited = c.put(f"/api/foods/{food['id']}", json={"name": "Shop kebab v2", "energy_kcal": 400, "protein_g": 20, "carbs_g": 5, "fat_g": 33, "servings": food["servings"]}).json()
    assert edited["version"] == 2
    again = c.get(f"/api/logs/{log['id']}").json()
    assert approx(again["totals"]["energy_kcal"], 250) and again["items"][0]["name"] == "Shop kebab"
    assert c.delete(f"/api/foods/{food['id']}").json()["usage"]["log_entries"] == 1
    assert approx(c.get(f"/api/logs/{log['id']}").json()["totals"]["energy_kcal"], 250)
    assert food["id"] not in [f["id"] for f in c.get("/api/foods?q=shop kebab").json()["items"]]
    assert approx(c.get(f"/api/day/{TODAY}").json()["consumed"]["energy_kcal"], 250)


def test_alternatives_ranked_by_similarity(db, user_client):
    c = user_client
    chicken = food_id(db, "chicken_breast_grilled")
    r = c.post("/api/foods/alternatives", json={"food_id": chicken, "quantity": 150, "unit": "g"}).json()
    assert approx(r["original"]["nutrients"]["energy_kcal"], 247.5)
    top = r["items"][:5]
    assert all(abs(i["nutrients"]["energy_kcal"] - 247.5) < 1 for i in top)  # calorie-matched portions
    assert all(i["nutrients"]["protein_g"] > 30 for i in top)  # protein-similar foods rank first
    assert r["items"][0]["similarity"] >= r["items"][-1]["similarity"]
    p = c.post("/api/foods/alternatives", json={"food_id": chicken, "quantity": 150, "unit": "g", "mode": "protein"}).json()
    assert all(abs(i["nutrients"]["protein_g"] - 46.5) < 0.5 for i in p["items"][:5])


# ---------------------------------------------------------------- recipes & saved meals


def test_recipe_nutrition_and_logging_by_serving(db, user_client):
    c = user_client
    set_targets(c)
    lentils, oil = food_id(db, "masoor_dal_dry"), food_id(db, "vegetable_oil")
    recipe = c.post("/api/recipes", json={"name": "My daal", "servings": 4, "cooked_weight_g": 1000, "ingredients": [{"food_id": lentils, "quantity": 250, "unit": "g"}, {"food_id": oil, "quantity": 2, "unit": "tbsp"}]}).json()
    oil_g = 2 * 13.6  # food-specific tbsp serving beats density
    total = 358 * 2.5 + 884 * oil_g / 100
    assert approx(recipe["total"]["energy_kcal"], total)
    assert approx(recipe["per_serving"]["energy_kcal"], total / 4)
    assert approx(recipe["per_100g"]["energy_kcal"], total / 10)
    log = c.post("/api/logs", json={"log_date": str(TODAY), "items": [{"recipe_id": recipe["id"], "quantity": 1.5, "unit": "serving"}]}).json()
    assert approx(log["totals"]["energy_kcal"], total / 4 * 1.5) and log["source"] == "recipe"
    # editing the recipe later doesn't change the logged entry
    c.put(f"/api/recipes/{recipe['id']}", json={"name": "My daal", "servings": 2, "cooked_weight_g": 1000, "ingredients": [{"food_id": lentils, "quantity": 250, "unit": "g"}]})
    assert approx(c.get(f"/api/logs/{log['id']}").json()["totals"]["energy_kcal"], total / 4 * 1.5)


def test_saved_meal_logging(db, user_client):
    c = user_client
    egg, roti = food_id(db, "egg_whole_boiled"), food_id(db, "roti_whole_wheat")
    meal = c.post("/api/saved-meals", json={"name": "Usual breakfast", "items": [{"food_id": egg, "quantity": 2, "unit": "egg"}, {"food_id": roti, "quantity": 1, "unit": "piece"}]}).json()
    expected = 155 * 1.0 + 264 * 0.4
    assert approx(meal["totals"]["energy_kcal"], expected)
    log = c.post("/api/logs", json={"log_date": str(TODAY), "saved_meal_id": meal["id"], "multiplier": 2}).json()
    assert log["source"] == "template" and approx(log["totals"]["energy_kcal"], expected * 2)


# ---------------------------------------------------------------- planning, swaps, replacements, journal


@pytest.fixture()
def planned(db, user_client):
    """A daily plan: breakfast (2 eggs + 1 roti), lunch (rice + chicken), dinner (roti + daal)."""
    c = user_client
    set_targets(c)
    plan = c.post("/api/plans", json={"name": "Cut plan", "layout": "daily"}).json()
    assert plan["is_active"]
    meals = {m["name"]: m["id"] for m in plan["days"][0]["meals"]}
    ids = {k: food_id(db, k) for k in ("egg_whole_boiled", "roti_whole_wheat", "rice_white_cooked", "chicken_breast_grilled", "daal_generic")}
    c.post(f"/api/planned-meals/{meals['Breakfast']}/items", json={"food_id": ids["egg_whole_boiled"], "quantity": 2, "unit": "egg"})
    c.post(f"/api/planned-meals/{meals['Breakfast']}/items", json={"food_id": ids["roti_whole_wheat"], "quantity": 1, "unit": "piece"})
    c.post(f"/api/planned-meals/{meals['Lunch']}/items", json={"food_id": ids["rice_white_cooked"], "quantity": 1, "unit": "cup"})
    c.post(f"/api/planned-meals/{meals['Lunch']}/items", json={"food_id": ids["chicken_breast_grilled"], "quantity": 150, "unit": "g"})
    c.post(f"/api/planned-meals/{meals['Dinner']}/items", json={"food_id": ids["roti_whole_wheat"], "quantity": 2, "unit": "piece"})
    p = c.post(f"/api/planned-meals/{meals['Dinner']}/items", json={"food_id": ids["daal_generic"], "quantity": 1, "unit": "bowl"}).json()
    return {"plan": p, "meals": meals, "ids": ids}


def _meal(day, name):
    return next(m for m in day["plan"]["meals"] if m["name"] == name)


def test_planned_meals_are_never_counted_as_consumed(user_client, planned):
    c = user_client
    day = c.get(f"/api/day/{TODAY}").json()
    assert day["plan"]["source"] == "template" and not day["plan"]["is_materialized"]
    assert day["consumed"]["energy_kcal"] == 0
    assert day["planned_total"]["energy_kcal"] > 1000
    assert day["remaining"]["energy_kcal"] == 2200


def test_log_planned_meal_then_no_double_counting(user_client, planned):
    c = user_client
    day = c.get(f"/api/day/{TODAY}").json()
    breakfast = _meal(day, "Breakfast")
    day = c.post(f"/api/day/{TODAY}/meals/{breakfast['ref']}/log", json={}).json()
    b = _meal(day, "Breakfast")
    assert b["status"] == "completed"
    assert approx(day["consumed"]["energy_kcal"], breakfast["totals"]["energy_kcal"])
    assert approx(day["projected"]["energy_kcal"], day["planned_total"]["energy_kcal"])  # consumed + remaining planned
    assert approx(day["planned_remaining"]["energy_kcal"], day["planned_total"]["energy_kcal"] - breakfast["totals"]["energy_kcal"])
    assert c.post(f"/api/day/{TODAY}/meals/{b['ref']}/log", json={}).status_code == 409
    # template untouched
    plan = c.get(f"/api/plans/{planned['plan']['id']}").json()
    assert len(plan["days"][0]["meals"][0]["items"]) == 2


def test_unplanned_food_updates_budget_immediately(user_client, planned, db):
    c = user_client
    samosa = food_id(db, "samosa")
    log = c.post("/api/logs", json={"log_date": str(TODAY), "logged_time": "16:30", "items": [{"food_id": samosa, "quantity": 2, "unit": "piece"}]}).json()
    assert log["is_unplanned"]
    day = c.get(f"/api/day/{TODAY}").json()
    assert approx(day["consumed"]["energy_kcal"], 296 * 1.4)
    assert approx(day["remaining"]["energy_kcal"], 2200 - 296 * 1.4)
    assert day["counts"]["unplanned_entries"] == 1
    # edit then delete keep totals right
    c.patch(f"/api/logs/{log['id']}", json={"items": [{"food_id": samosa, "quantity": 1, "unit": "piece"}]})
    assert approx(c.get(f"/api/day/{TODAY}").json()["consumed"]["energy_kcal"], 296 * 0.7)
    c.delete(f"/api/logs/{log['id']}")
    assert c.get(f"/api/day/{TODAY}").json()["consumed"]["energy_kcal"] == 0


def test_swap_meals_preserves_template_and_records_change(user_client, planned):
    c = user_client
    day = c.get(f"/api/day/{TODAY}").json()
    lunch, dinner = _meal(day, "Lunch"), _meal(day, "Dinner")
    day = c.post(f"/api/day/{TODAY}/swap", json={"meal_a": lunch["ref"], "meal_b": dinner["ref"]}).json()
    new_lunch, new_dinner = _meal(day, "Lunch"), _meal(day, "Dinner")
    assert {i["name"] for i in new_lunch["items"]} == {i["name"] for i in dinner["items"]}
    assert {i["name"] for i in new_dinner["items"]} == {i["name"] for i in lunch["items"]}
    assert new_lunch["is_modified"] and day["plan"]["source"] == "modified"
    assert all(i["change_type"] == "swapped_in" for i in new_lunch["items"])
    assert day["plan"]["changes"][-1]["action"] == "swap_meals"
    assert approx(day["planned_total"]["energy_kcal"], c.get(f"/api/plans/{planned['plan']['id']}").json()["days"][0]["totals"]["energy_kcal"])
    plan = c.get(f"/api/plans/{planned['plan']['id']}").json()
    lunch_tpl = next(m for m in plan["days"][0]["meals"] if m["name"] == "Lunch")
    assert {i["name"] for i in lunch_tpl["items"]} == {i["name"] for i in lunch["items"]}  # template unchanged
    # other dates still use the template
    tomorrow = c.get(f"/api/day/{TODAY + dt.timedelta(days=1)}").json()
    assert tomorrow["plan"]["source"] == "template"


def test_replace_item_shows_difference_and_can_restore(user_client, planned, db):
    c = user_client
    day = c.get(f"/api/day/{TODAY}").json()
    lunch = _meal(day, "Lunch")
    rice_item = next(i for i in lunch["items"] if "Rice" in i["name"])
    before_total = day["planned_total"]["energy_kcal"]
    quinoa = food_id(db, "quinoa_cooked")
    day = c.put(f"/api/day/{TODAY}/items/{rice_item['ref']}", json={"food_id": quinoa, "quantity": 185, "unit": "g"}).json()
    item = next(i for i in _meal(day, "Lunch")["items"] if i["name"].startswith("Quinoa"))
    assert item["change_type"] == "replaced" and item["original"]["name"].startswith("Rice")
    diff = 120 * 1.85 - 130 * 1.58
    assert approx(day["planned_total"]["energy_kcal"] - before_total, diff)
    change = day["plan"]["changes"][-1]
    assert approx(float(change["nutrition_after"]["energy_kcal"]) - float(change["nutrition_before"]["energy_kcal"]), diff)
    day = c.post(f"/api/day/{TODAY}/items/{item['ref']}/restore").json()
    assert approx(day["planned_total"]["energy_kcal"], before_total)


def test_cannot_modify_logged_meal_and_reset_rules(user_client, planned):
    c = user_client
    day = c.get(f"/api/day/{TODAY}").json()
    b = _meal(day, "Breakfast")
    day = c.post(f"/api/day/{TODAY}/meals/{b['ref']}/log", json={}).json()
    b = _meal(day, "Breakfast")
    assert c.delete(f"/api/day/{TODAY}/items/{b['items'][0]['ref']}").status_code == 409
    assert c.post(f"/api/day/{TODAY}/reset").status_code == 409
    c.delete(f"/api/logs/{b['log_id']}")
    assert c.post(f"/api/day/{TODAY}/reset").status_code == 200


def test_skip_meal_excluded_from_planned_totals(user_client, planned):
    c = user_client
    day = c.get(f"/api/day/{TODAY}").json()
    dinner = _meal(day, "Dinner")
    day2 = c.post(f"/api/day/{TODAY}/meals/{dinner['ref']}/status", json={"status": "skipped"}).json()
    assert approx(day2["planned_total"]["energy_kcal"], day["planned_total"]["energy_kcal"] - dinner["totals"]["energy_kcal"])


# ---------------------------------------------------------------- adaptive engine


def test_adaptive_suggests_moderate_cuts_after_unplanned_snack(user_client, planned, db):
    c = user_client
    c.put("/api/targets", json={"default": {**TARGETS, "energy_kcal": 1700, "carbs_g": 150}})
    c.post("/api/logs", json={"log_date": str(TODAY), "items": [{"food_id": food_id(db, "biryani_chicken"), "quantity": 1, "unit": "plate"}]})
    s = c.get(f"/api/day/{TODAY}/suggestions").json()
    assert s["status"] == "over", s
    assert s["adjustments"]
    for a in s["adjustments"]:
        assert a["to_quantity"] < a["from_quantity"]
        assert a["to_quantity"] >= a["from_quantity"] * 0.6  # never extreme cuts
        assert "Chicken" not in a["name"]  # protein-dominant items are protected
    assert s["after"]["energy_kcal"] < s["before"]["energy_kcal"]
    assert s["after"]["protein_g"] == pytest.approx(s["before"]["protein_g"], abs=8)
    # Accept only the first adjustment
    first = s["adjustments"][0]
    day = c.post(f"/api/day/{TODAY}/suggestions/apply", json={"adjustments": [{"item_ref": first["item_ref"], "quantity": first["to_quantity"]}]}).json()
    assert day["plan"]["changes"][-1]["action"] == "adaptive_adjust"
    plan = c.get(f"/api/plans/{planned['plan']['id']}").json()
    assert plan["days"][0]["totals"]["energy_kcal"] > day["planned_total"]["energy_kcal"]  # template untouched


def test_adaptive_never_compensates_when_target_already_exceeded(user_client, planned, db):
    c = user_client
    c.post("/api/logs", json={"log_date": str(TODAY), "items": [{"food_id": food_id(db, "biryani_chicken"), "quantity": 4, "unit": "plate"}]})
    s = c.get(f"/api/day/{TODAY}/suggestions").json()
    assert s["status"] == "exceeded" and s["adjustments"] == []


def test_adaptive_raises_protein_when_under(user_client, planned):
    c = user_client
    c.put("/api/targets", json={"default": {**TARGETS, "energy_kcal": 2800, "protein_g": 200, "carbs_g": 300, "fat_g": 90}})
    s = c.get(f"/api/day/{TODAY}/suggestions").json()
    assert s["status"] == "under"
    assert any("Chicken" in a["name"] and a["to_quantity"] > a["from_quantity"] for a in s["adjustments"])
    assert all(a["to_quantity"] <= a["from_quantity"] * 1.5 for a in s["adjustments"])


def test_adaptive_without_targets(user_client):
    assert user_client.get(f"/api/day/{TODAY}/suggestions").json()["status"] == "no_target"


# ---------------------------------------------------------------- history & snapshots


def test_past_day_targets_are_frozen(user_client, db):
    c = user_client
    yesterday = TODAY - dt.timedelta(days=1)
    from sqlalchemy import text

    uid = db.execute(text("select id from app_user")).scalar_one()
    db.execute(text("insert into nutrition_target (owner_id, day_type, effective_from, energy_kcal, protein_g, carbs_g, fat_g, fiber_g) values (:u,'default',:d,2000,140,200,60,30)"), {"u": uid, "d": yesterday - dt.timedelta(days=5)})
    c.post("/api/logs", json={"log_date": str(yesterday), "items": [{"food_id": food_id(db, "banana_raw"), "quantity": 1, "unit": "medium banana"}]})
    assert c.get(f"/api/day/{yesterday}").json()["target"]["energy_kcal"] == 2000
    set_targets(c, energy_kcal=2500, carbs_g=310)
    assert c.get(f"/api/day/{yesterday}").json()["target"]["energy_kcal"] == 2000  # history unchanged
    assert c.get(f"/api/day/{TODAY}").json()["target"]["energy_kcal"] == 2500
    hist = c.get("/api/progress?days=7").json()
    assert hist["days_tracked"] == 1 and hist["days"][0]["target"]["energy_kcal"] == 2000


def test_targets_cannot_start_in_past(user_client):
    r = user_client.put("/api/targets", json={"default": TARGETS, "effective_from": str(TODAY - dt.timedelta(days=3))})
    assert r.status_code == 400


# ---------------------------------------------------------------- estimates & natural language


def test_estimated_entry_and_save_to_library(user_client):
    c = user_client
    set_targets(c)
    log = c.post("/api/logs", json={"log_date": str(TODAY), "meal_label": "Restaurant", "items": [{"quantity": 1, "unit": "plate", "estimate": {"name": "Restaurant mutton karahi", "energy_kcal": 650, "protein_g": 40, "carbs_g": 12, "fat_g": 48, "grams": 300}}]}).json()
    assert log["source"] == "estimate" and log["has_estimates"] and log["items"][0]["is_estimate"]
    assert approx(c.get(f"/api/day/{TODAY}").json()["consumed"]["energy_kcal"], 650)
    food = c.post(f"/api/logs/{log['id']}/items/{log['items'][0]['id']}/save-as-food", json={}).json()
    assert food["confidence"] == "estimate" and approx(food["per_100g"]["energy_kcal"], 650 / 3)
    assert food["servings"][0]["name"] == "plate" and food["servings"][0]["grams"] == 300


def test_estimate_validation(user_client):
    r = user_client.post("/api/logs", json={"log_date": str(TODAY), "items": [{"quantity": 1, "unit": "plate", "estimate": {"name": "x", "energy_kcal": 100, "carbs_g": 5, "fiber_g": 9}}]})
    assert r.status_code == 400
    r = user_client.post("/api/logs", json={"log_date": str(TODAY), "items": [{"quantity": 1, "unit": "g"}]})
    assert r.status_code == 422


def test_natural_language_parsing(user_client):
    r = user_client.post("/api/parse", json={"text": "For lunch I ate two chapatis, one bowl of daal and 150g beef"}).json()
    assert r["meal_hint"] == "Lunch"
    items = r["items"]
    assert len(items) == 3
    roti, daal, beef = items
    assert roti["food"]["name"].startswith("Roti") and roti["quantity"] == 2 and roti["unit"] == "piece" and roti["status"] == "matched"
    assert approx(roti["grams"], 80)
    assert daal["food"]["name"].startswith("Daal") and daal["unit"] == "bowl" and approx(daal["grams"], 250)
    assert "beef" in beef["food"]["name"].lower() and approx(beef["grams"], 150)


def test_natural_language_bare_word_prefers_plain_food(user_client):
    r = user_client.post("/api/parse", json={"text": "150g chicken"}).json()
    item = r["items"][0]
    assert item["food"]["name"].startswith("Chicken breast") and item["confidence"] == "high" and approx(item["grams"], 150)


def test_natural_language_missing_quantity_and_unknown(user_client):
    r = user_client.post("/api/parse", json={"text": "biryani, a glass of milk, half a cup of rice, xylophone stew"}).json()
    biryani, milk, rice, unknown = r["items"]
    assert biryani["status"] == "needs_quantity"
    assert milk["status"] == "matched" and milk["unit"] == "glass"
    assert rice["status"] == "matched" and approx(rice["grams"], 79)
    assert unknown["status"] == "unknown" and unknown["food"] is None


def test_natural_language_unit_not_configured(user_client):
    r = user_client.post("/api/parse", json={"text": "1 bowl chicken breast grilled"}).json()
    assert r["items"][0]["status"] == "needs_unit"


# ---------------------------------------------------------------- progress & data


def test_weights_and_analytics(user_client):
    c = user_client
    for i, w in enumerate([82.0, 81.6, 81.9, 81.2, 81.0, 80.8, 80.5, 80.4]):
        c.post("/api/weights", json={"entry_date": str(TODAY - dt.timedelta(days=14 - 2 * i)), "weight_kg": w})
    assert c.post("/api/weights", json={"entry_date": str(TODAY + dt.timedelta(days=1)), "weight_kg": 80}).status_code == 400
    a = c.get("/api/progress?days=30").json()
    assert approx(a["weight"]["change_kg"], -1.6)
    assert a["weight"]["weekly_rate_kg"] < 0
    assert c.get("/api/profile").json()["current_weight_kg"] == 80.4


def test_export_import_roundtrip_and_reset(user_client, db, client):
    c = user_client
    set_targets(c)
    food = c.post("/api/foods", json={"name": "Export test food", "energy_kcal": 100, "protein_g": 10, "carbs_g": 10, "fat_g": 2}).json()
    c.post("/api/logs", json={"log_date": str(TODAY), "items": [{"food_id": food["id"], "quantity": 200, "unit": "g"}, {"food_id": food_id(db, "banana_raw"), "quantity": 1, "unit": "medium banana"}]})
    c.post("/api/weights", json={"entry_date": str(TODAY), "weight_kg": 80})
    export = c.get("/api/data/export.json").json()
    assert export["app"] == "NutriLoop" and len(export["food_logs"]) == 1
    assert {"seed_key": "banana_raw"} in [i["food"] for i in export["food_logs"][0]["items"]]
    assert c.get("/api/data/export.zip").headers["content-type"] == "application/zip"
    assert c.post("/api/data/reset", json={"scope": "all", "confirm": "nope"}).status_code == 400
    c.post("/api/data/reset", json={"scope": "all", "confirm": "RESET"})
    assert c.get(f"/api/day/{TODAY}").json()["consumed"]["energy_kcal"] == 0
    stats = c.post("/api/data/import", json=export).json()["imported"]
    assert stats["foods"] == 1 and stats["food_logs"] == 1 and stats["weights"] == 1
    day = c.get(f"/api/day/{TODAY}").json()
    assert approx(day["consumed"]["energy_kcal"], 200 + 89 * 1.18)


def test_data_is_owner_scoped(client, db):
    client.post("/api/auth/register", json={"email": "one@example.com", "password": "Str0ngPassw0rd"})
    food = client.post("/api/foods", json={"name": "Secret food", "energy_kcal": 100, "protein_g": 10, "carbs_g": 10, "fat_g": 2}).json()
    log = client.post("/api/logs", json={"log_date": str(TODAY), "items": [{"food_id": food["id"], "quantity": 100, "unit": "g"}]}).json()
    client.post("/api/auth/logout")
    client.post("/api/auth/register", json={"email": "two@example.com", "password": "Str0ngPassw0rd"})
    assert client.get(f"/api/foods/{food['id']}").status_code == 404
    assert client.get(f"/api/logs/{log['id']}").status_code == 404
    assert client.get("/api/foods?q=secret").json()["total"] == 0
    assert client.post("/api/logs", json={"log_date": str(TODAY), "items": [{"food_id": food["id"], "quantity": 1, "unit": "g"}]}).status_code == 404

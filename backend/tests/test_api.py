from datetime import date, timedelta

import pytest

from tests.conftest import food_id

API = "/api/v1"


def setup_targets(client, kcal=2200, protein=160):
    r = client.post(f"{API}/targets", json=[{"day_type": "default", "kcal": kcal, "protein_g": protein, "carbs_g": 230, "fat_g": 70, "fiber_g": 30}])
    assert r.status_code == 201, r.text


def today(client) -> str:
    return client.get(f"{API}/profile").json()["today"]


def test_auth_required(app):
    from fastapi.testclient import TestClient
    assert TestClient(app).get(f"{API}/profile").status_code == 401


def test_register_duplicate_and_login(client, app):
    from fastapi.testclient import TestClient
    c = TestClient(app)
    assert c.post(f"{API}/auth/register", json={"email": client.email.upper(), "password": "password123"}).status_code == 409
    assert c.post(f"{API}/auth/login", json={"email": client.email, "password": "nope-nope"}).status_code == 401
    r = c.post(f"{API}/auth/login", json={"email": client.email, "password": "password123"})
    assert r.status_code == 200
    assert c.post(f"{API}/auth/refresh", json={"refresh_token": r.json()["refresh_token"]}).status_code == 200


def test_profile_estimates_and_suggested_targets(client):
    r = client.put(f"{API}/profile", json={"sex": "male", "birth_date": "1995-01-01", "height_cm": 178, "current_weight_kg": 80,
                                           "goal": "muscle_gain", "activity_level": "moderate"})
    assert r.status_code == 200
    assert r.json()["estimates"]["bmr"] > 1500
    s = client.get(f"{API}/targets/suggest").json()
    assert s["gym"]["kcal"] > s["rest"]["kcal"]


def test_search_finds_aliases(client):
    names = [f["name"] for f in client.get(f"{API}/foods", params={"q": "chawal"}).json()["items"]]
    assert any("Rice" in n for n in names)
    names = [f["name"] for f in client.get(f"{API}/foods", params={"q": "roti"}).json()["items"]]
    assert any("Chapati" in n for n in names)


def test_log_unplanned_food_updates_budget(client):
    setup_targets(client)
    d = today(client)
    egg = food_id(client, "boiled egg")
    r = client.post(f"{API}/logs", json={"date": d, "entry_type": "food", "items": [{"food_id": egg, "quantity": 2, "unit": "piece"}]})
    assert r.status_code == 201, r.text
    day = client.get(f"{API}/days/{d}").json()
    assert day["consumed"]["kcal"] == pytest.approx(155)
    assert day["remaining"]["kcal"] == pytest.approx(2200 - 155)
    assert day["counts"]["unplanned_logs"] == 1


def test_volume_without_density_is_rejected(client):
    chicken = food_id(client, "Chicken breast, skinless, raw")
    r = client.post(f"{API}/logs", json={"date": today(client), "items": [{"food_id": chicken, "quantity": 200, "unit": "ml"}]})
    assert r.status_code == 422
    assert "volume" in r.json()["detail"].lower()


def test_milk_by_ml_uses_density(client):
    milk = food_id(client, "Milk, whole")
    r = client.get(f"{API}/foods/{milk}/portion", params={"quantity": 250, "unit": "ml"}).json()
    assert r["grams"] == pytest.approx(257.5)


def test_history_survives_food_edits_and_deletes(client):
    d = today(client)
    f = client.post(f"{API}/foods", json={"name": "Mum's kheer", "kcal": 150, "protein_g": 4, "carbs_g": 22, "fat_g": 5}).json()
    log = client.post(f"{API}/logs", json={"date": d, "items": [{"food_id": f["id"], "quantity": 200, "unit": "g"}]}).json()
    assert log["totals"]["kcal"] == pytest.approx(300)
    client.patch(f"{API}/foods/{f['id']}", json={"kcal": 999, "name": "Renamed"})
    res = client.delete(f"{API}/foods/{f['id']}").json()
    assert res["result"] == "archived"  # referenced by a log -> archived, not deleted
    entry = [l for l in client.get(f"{API}/logs", params={"d": d}).json() if l["id"] == log["id"]][0]
    assert entry["totals"]["kcal"] == pytest.approx(300)
    assert entry["items"][0]["name"] == "Mum's kheer"


def test_unreferenced_custom_food_is_deleted_and_duplicates_allowed(client):
    a = client.post(f"{API}/foods", json={"name": "Protein pancake", "kcal": 200, "protein_g": 20, "carbs_g": 20, "fat_g": 5}).json()
    b = client.post(f"{API}/foods", json={"name": "Protein pancake", "kcal": 210, "protein_g": 21, "carbs_g": 20, "fat_g": 5}).json()
    assert a["id"] != b["id"]
    assert client.delete(f"{API}/foods/{a['id']}").json()["result"] == "deleted"


def test_invalid_food_rejected(client):
    r = client.post(f"{API}/foods", json={"name": "Impossible", "kcal": 100, "protein_g": 60, "carbs_g": 50, "fat_g": 10})
    assert r.status_code == 422


def test_system_food_edit_creates_override(client):
    apple = food_id(client, "apple")
    copy = client.patch(f"{API}/foods/{apple}", json={"kcal": 60}).json()
    ids = [f["id"] for f in client.get(f"{API}/foods", params={"q": "apple"}).json()["items"]]
    assert copy["id"] in ids and apple not in ids


def test_recipe_calculation(client):
    rice = food_id(client, "Rice, white basmati, dry")
    oil = food_id(client, "Vegetable / canola oil")
    r = client.post(f"{API}/recipes", json={"name": "Plain pulao", "servings": 4, "cooked_weight_g": 600, "ingredients": [
        {"food_id": rice, "quantity": 200, "unit": "g"}, {"food_id": oil, "quantity": 1, "unit": "tbsp"}]})
    assert r.status_code == 201, r.text
    rec = r.json()
    assert rec["totals"]["kcal"] == pytest.approx(720 + 13.6 * 8.84)
    assert rec["per_serving"]["kcal"] == pytest.approx(rec["totals"]["kcal"] / 4)
    log = client.post(f"{API}/logs", json={"date": today(client), "entry_type": "recipe", "items": [{"recipe_id": rec["id"], "quantity": 300, "unit": "g"}]}).json()
    assert log["totals"]["kcal"] == pytest.approx(rec["totals"]["kcal"] / 2)


def _make_plan(client):
    chicken = food_id(client, "Chicken breast, skinless, grilled")
    rice = food_id(client, "Rice, white, boiled")
    roti = food_id(client, "Chapati / roti")
    daal = food_id(client, "Daal masoor, home-cooked")
    cats = {c["slug"]: c["id"] for c in client.get(f"{API}/meal-categories").json()}
    plan = client.post(f"{API}/plans", json={"name": "Cut", "kind": "daily", "days": [{"weekday": None, "meals": [
        {"name": "Lunch", "meal_category_id": cats["lunch"], "scheduled_time": "13:00",
         "items": [{"food_id": chicken, "quantity": 150, "unit": "g"}, {"food_id": rice, "quantity": 200, "unit": "g"}]},
        {"name": "Dinner", "meal_category_id": cats["dinner"], "scheduled_time": "20:00",
         "items": [{"food_id": roti, "quantity": 2, "unit": "piece"}, {"food_id": daal, "quantity": 1, "unit": "bowl"}]},
    ]}]})
    assert plan.status_code == 201, plan.text
    assert client.post(f"{API}/plans/{plan.json()['id']}/activate").status_code == 200
    return plan.json(), chicken, rice


def test_planned_meals_are_not_consumed_and_modifications_dont_touch_plan(client):
    setup_targets(client)
    plan, chicken, rice = _make_plan(client)
    d = today(client)
    day = client.get(f"{API}/days/{d}").json()
    assert len(day["meals"]) == 2
    assert day["consumed"]["kcal"] == 0  # planned != consumed
    assert day["upcoming"]["kcal"] > 0
    lunch = day["meals"][0]
    rice_item = [i for i in lunch["items"] if i["food_id"] == rice][0]
    # alternatives ranked by similarity
    alts = client.get(f"{API}/days/{d}/items/{rice_item['id']}/alternatives").json()["items"]
    assert alts and alts[0]["score"] >= alts[-1]["score"]
    alt = alts[0]
    day = client.put(f"{API}/days/{d}/items/{rice_item['id']}/replace",
                     json={"food_id": alt["food"]["id"], "quantity": alt["suggested_quantity"], "unit": "g"}).json()
    item = [i for i in day["meals"][0]["items"] if i["id"] == rice_item["id"]][0]
    assert item["change_type"] == "replaced" and item["original"]["food_id"] == rice
    # original plan untouched
    p = client.get(f"{API}/plans/{plan['id']}").json()
    assert rice in [i["food_id"] for i in p["days"][0]["meals"][0]["items"]]
    # revert
    day = client.post(f"{API}/days/{d}/items/{rice_item['id']}/revert").json()
    assert [i for i in day["meals"][0]["items"] if i["id"] == rice_item["id"]][0]["food_id"] == rice


def test_swap_meals_and_mark_eaten_no_double_count(client):
    setup_targets(client)
    _make_plan(client)
    d = today(client)
    day = client.get(f"{API}/days/{d}").json()
    lunch, dinner = day["meals"]
    lunch_kcal = lunch["planned_totals"]["kcal"]
    day = client.post(f"{API}/days/{d}/swap", json={"meal_a": lunch["id"], "meal_b": dinner["id"]}).json()
    assert day["meals"][1]["planned_totals"]["kcal"] == pytest.approx(lunch_kcal)  # dinner slot now holds lunch foods
    assert day["meals"][0]["name"] == "Lunch"
    upcoming_before = day["upcoming"]["kcal"]
    day = client.post(f"{API}/days/{d}/meals/{day['meals'][0]['id']}/eat", json={}).json()
    eaten = day["meals"][0]
    assert eaten["status"] == "eaten"
    assert day["consumed"]["kcal"] == pytest.approx(eaten["planned_totals"]["kcal"])
    assert day["upcoming"]["kcal"] == pytest.approx(upcoming_before - eaten["planned_totals"]["kcal"])
    assert day["projected"]["kcal"] == pytest.approx(upcoming_before)
    # eating again is refused; editing an eaten meal is refused
    assert client.post(f"{API}/days/{d}/meals/{eaten['id']}/eat", json={}).status_code == 422
    # deleting the journal entry reverts the meal to planned
    client.delete(f"{API}/logs/{eaten['log_id']}")
    day = client.get(f"{API}/days/{d}").json()
    assert day["meals"][0]["status"] == "planned" and day["consumed"]["kcal"] == 0


def test_suggestions_after_unplanned_food(client):
    setup_targets(client, kcal=1300, protein=150)
    _make_plan(client)
    d = today(client)
    biryani = food_id(client, "Chicken biryani")
    client.post(f"{API}/logs", json={"date": d, "items": [{"food_id": biryani, "quantity": 1, "unit": "plate"}]})
    s = client.get(f"{API}/days/{d}/suggestions").json()
    assert s["status"] in ("over_projected", "over_already")
    assert s["adjustments"]
    for a in s["adjustments"]:
        assert a["to_quantity"] < a["from_quantity"]
    day = client.post(f"{API}/days/{d}/suggestions/accept", json={"adjustments": s["adjustments"][:1]}).json()
    changed = [i for m in day["meals"] for i in m["items"] if i["id"] == s["adjustments"][0]["item_id"]][0]
    assert changed["change_type"] == "portion_adjusted"
    assert changed["quantity"] == pytest.approx(s["adjustments"][0]["to_quantity"])


def test_past_days_are_not_fabricated(client):
    _make_plan(client)
    past = (date.fromisoformat(today(client)) - timedelta(days=3)).isoformat()
    assert client.get(f"{API}/days/{past}").json()["meals"] == []


def test_target_versions_do_not_rewrite_history(client, db):
    from app.models import DailyNutritionSnapshot, NutritionTargetSet, User
    from sqlalchemy import select
    setup_targets(client, kcal=2000)
    d = date.fromisoformat(today(client))
    uid = db.scalar(select(User.id).where(User.email == client.email))
    # pretend the 2000 kcal version started last week and yesterday was logged under it
    t = db.scalar(select(NutritionTargetSet).where(NutritionTargetSet.user_id == uid))
    t.effective_from = d - timedelta(days=7)
    db.commit()
    y = (d - timedelta(days=1)).isoformat()
    egg = food_id(client, "boiled egg")
    client.post(f"{API}/logs", json={"date": y, "items": [{"food_id": egg, "quantity": 1, "unit": "piece"}]})
    setup_targets(client, kcal=2600)
    assert client.get(f"{API}/days/{y}").json()["targets"]["kcal"] == 2000
    assert client.get(f"{API}/days/{d.isoformat()}").json()["targets"]["kcal"] == 2600
    assert client.post(f"{API}/targets", json=[{"day_type": "default", "kcal": 1800, "protein_g": 100, "carbs_g": 200, "fat_g": 60, "fiber_g": 25,
                                                "effective_from": y}]).status_code == 422


def test_gym_and_rest_targets(client):
    d = today(client)
    client.post(f"{API}/targets", json=[
        {"day_type": "default", "kcal": 2200, "protein_g": 150, "carbs_g": 230, "fat_g": 70, "fiber_g": 30},
        {"day_type": "gym", "kcal": 2500, "protein_g": 170, "carbs_g": 280, "fat_g": 70, "fiber_g": 30},
    ])
    client.put(f"{API}/schedule/override/{d}", json={"day_type": "gym"})
    assert client.get(f"{API}/days/{d}").json()["targets"]["kcal"] == 2500
    client.put(f"{API}/schedule/override/{d}", json={"day_type": "rest"})
    assert client.get(f"{API}/days/{d}").json()["targets"]["kcal"] == 2200  # falls back to default
    client.put(f"{API}/schedule/override/{d}", json={"day_type": "gym"})
    client.delete(f"{API}/targets/day-type/gym")
    assert client.get(f"{API}/days/{d}").json()["targets"]["kcal"] == 2200


def test_edit_and_delete_log_updates_totals(client):
    d = today(client)
    banana = food_id(client, "banana")
    log = client.post(f"{API}/logs", json={"date": d, "items": [{"food_id": banana, "quantity": 1, "unit": "piece"}]}).json()
    client.patch(f"{API}/logs/{log['id']}", json={"items": [{"food_id": banana, "quantity": 2, "unit": "piece"}]})
    assert client.get(f"{API}/days/{d}").json()["consumed"]["kcal"] == pytest.approx(2 * 1.18 * 89)
    # move it to yesterday: both days recalculated
    y = (date.fromisoformat(d) - timedelta(days=1)).isoformat()
    client.patch(f"{API}/logs/{log['id']}", json={"date": y})
    assert client.get(f"{API}/days/{d}").json()["consumed"]["kcal"] == 0
    client.delete(f"{API}/logs/{log['id']}")
    assert client.get(f"{API}/days/{y}").json()["consumed"]["kcal"] == 0


def test_estimate_entry_is_flagged(client):
    d = today(client)
    log = client.post(f"{API}/logs", json={"date": d, "entry_type": "restaurant", "title": "Dinner out",
                                           "items": [{"estimate": {"name": "Restaurant karahi", "kcal": 800, "protein_g": 45}}]}).json()
    assert log["has_estimates"] and log["items"][0]["is_estimate"]
    assert client.get(f"{API}/days/{d}").json()["has_estimates"]


def test_natural_language_parse(client):
    r = client.post(f"{API}/parse", json={"text": "I ate two chapatis, one bowl of daal and 150g beef, some gloopfruit"}).json()
    items = r["items"]
    assert len(items) == 4
    chap = items[0]
    assert chap["status"] == "matched" and "Chapati" in chap["candidates"][0]["name"]
    assert chap["resolved"]["grams"] == pytest.approx(80)
    assert items[1]["unit"] == "bowl"
    assert items[2]["quantity"] == 150
    assert items[3]["status"] == "unknown"


def test_saved_meal_logging(client):
    oats = food_id(client, "Oats, rolled")
    milk = food_id(client, "Milk, whole")
    t = client.post(f"{API}/meal-templates", json={"name": "Oats bowl", "items": [
        {"food_id": oats, "quantity": 60, "unit": "g"}, {"food_id": milk, "quantity": 250, "unit": "ml"}]}).json()
    log = client.post(f"{API}/logs", json={"date": today(client), "entry_type": "meal", "template_id": t["id"], "items": []}).json()
    assert log["totals"]["kcal"] == pytest.approx(t["totals"]["kcal"])


def test_weights_and_analytics(client):
    d = date.fromisoformat(today(client))
    for i, w in enumerate([82.0, 81.6, 81.4]):
        assert client.put(f"{API}/weights", json={"date": (d - timedelta(days=2 - i)).isoformat(), "weight_kg": w}).status_code == 200
    ws = client.get(f"{API}/weights").json()
    assert len(ws["entries"]) == 3 and ws["entries"][-1]["trend_kg"] == pytest.approx(81.6667, rel=1e-3)
    assert client.get(f"{API}/profile").json()["current_weight_kg"] == 81.4
    setup_targets(client)
    egg = food_id(client, "boiled egg")
    client.post(f"{API}/logs", json={"date": d.isoformat(), "items": [{"food_id": egg, "quantity": 3, "unit": "piece"}]})
    s = client.get(f"{API}/analytics/summary").json()
    assert s["logged_days"] == 1 and s["streak"] == 1
    assert s["average"]["kcal"] == pytest.approx(232.5)


def test_export_import_reset(client):
    d = today(client)
    client.post(f"{API}/foods", json={"name": "Export me", "kcal": 100, "protein_g": 5, "carbs_g": 10, "fat_g": 2})
    client.put(f"{API}/weights", json={"date": d, "weight_kg": 80})
    exp = client.get(f"{API}/data/export.json")
    assert exp.status_code == 200
    assert client.get(f"{API}/data/export.zip").status_code == 200
    assert client.post(f"{API}/data/reset", json={"confirm": "nope"}).status_code == 422
    assert client.post(f"{API}/data/reset", json={"confirm": "RESET"}).status_code == 200
    assert client.get(f"{API}/foods", params={"scope": "mine"}).json()["total"] == 0
    r = client.post(f"{API}/data/import", files={"file": ("e.json", exp.content, "application/json")})
    assert r.status_code == 200, r.text
    assert r.json()["foods"] == 1 and r.json()["weights"] == 1
    assert len(client.get(f"{API}/meal-categories").json()) == 4

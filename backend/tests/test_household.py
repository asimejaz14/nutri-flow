import pytest

from app.services.household import Eater, eaters_for, estimate_member_kcal, round_portion, scale_item, suggest_factor
from tests.conftest import food_id
from tests.test_api import API, _make_plan, setup_targets, today


class M:
    def __init__(self, id, cats=(), active=True):
        self.id, self.meal_category_ids, self.is_active = id, list(cats), active


def test_scaling_keeps_your_portion_exact_and_rounds_others():
    sc = scale_item(2, "piece", [Eater(None, "You", 1), Eater(1, "Ammi", 0.8)])
    assert sc.you == 2 and sc.members == [(1, 1.5)] and sc.total == 3.5
    sc = scale_item(150, "g", [Eater(None, "You", 1), Eater(1, "Ammi", 0.8), Eater(2, "Abbu", 1.1)])
    assert sc.members == [(1, 120), (2, 165)] and sc.total == 435
    assert round_portion(0.6, "bowl") == 0.5 and round_portion(0.9, "cup") == 1.0


def test_who_eats_a_meal():
    members = [M(1, cats=[]), M(2, cats=[10]), M(3, cats=[11]), M(4, active=False)]
    assert [m.id for m in eaters_for(10, None, members)] == [1, 2]          # defaults by meal category; empty = every meal
    assert [m.id for m in eaters_for(10, [3], members)] == [3]              # explicit override
    assert eaters_for(10, [], members) == []                               # explicitly just you
    assert [m.id for m in eaters_for(None, None, members)] == [1]


def test_portion_estimate_is_relative_to_your_target():
    older = estimate_member_kcal("female", 62, "sedentary")
    assert older < estimate_member_kcal("female", 35, "sedentary")
    assert suggest_factor(older, 2150) == pytest.approx(0.75, abs=0.06)
    assert suggest_factor(2000, None) == 1.0


def test_household_cooking_never_touches_your_numbers(client):
    setup_targets(client)
    _make_plan(client)
    d = today(client)
    cats = {c["slug"]: c["id"] for c in client.get(f"{API}/meal-categories").json()}
    r = client.post(f"{API}/household", json={"name": "Ammi", "relation": "Mother", "portion_factor": 0.8, "meal_category_ids": [cats["lunch"], cats["dinner"]]})
    assert r.status_code == 201, r.text
    ammi = r.json()

    day = client.get(f"{API}/days/{d}").json()
    lunch, dinner = day["meals"]
    assert [e["name"] for e in lunch["eaters"]] == ["Ammi"]
    planned_before = day["upcoming"]["kcal"]

    cook = client.get(f"{API}/days/{d}/cooking").json()
    lunch_cook = cook["meals"][0]
    assert lunch_cook["people_factor"] == pytest.approx(1.8)
    chicken = next(i for i in lunch_cook["items"] if i["unit"] == "g" and i["you"] == 150)
    assert chicken["members"] == [{"id": ammi["id"], "quantity": 120}] and chicken["total"] == 270
    assert cook["shopping"]

    # eating logs only YOUR portion; budget is unaffected by the household
    day = client.post(f"{API}/days/{d}/meals/{lunch['id']}/eat", json={}).json()
    assert day["consumed"]["kcal"] == pytest.approx(lunch["planned_totals"]["kcal"])
    assert day["upcoming"]["kcal"] == pytest.approx(planned_before - lunch["planned_totals"]["kcal"])

    # per-meal override: dinner just for me
    day = client.put(f"{API}/days/{d}/meals/{dinner['id']}/sharing", json={"shared_with": []}).json()
    assert day["meals"][1]["eaters"] == []
    cook = client.get(f"{API}/days/{d}/cooking").json()
    assert cook["meals"][1]["people_factor"] == pytest.approx(1.0)


def test_plan_meal_sharing_carries_into_days(client):
    m = client.post(f"{API}/household", json={"name": "Ammi", "portion_factor": 0.8}).json()
    rice = food_id(client, "Rice, white, boiled")
    plan = client.post(f"{API}/plans", json={"name": "Solo breakfast", "kind": "daily", "days": [{"weekday": None, "meals": [
        {"name": "Breakfast", "scheduled_time": "08:00", "shared_with": [], "items": [{"food_id": rice, "quantity": 100, "unit": "g"}]},
        {"name": "Dinner", "scheduled_time": "20:00", "shared_with": [m["id"]], "items": [{"food_id": rice, "quantity": 200, "unit": "g"}]},
    ]}]}).json()
    assert plan["days"][0]["meals"][1]["shared_with"] == [m["id"]]
    client.post(f"{API}/plans/{plan['id']}/activate?reset_today=true")
    day = client.get(f"{API}/days/{today(client)}").json()
    assert day["meals"][0]["eaters"] == [] and [e["id"] for e in day["meals"][1]["eaters"]] == [m["id"]]


def test_household_crud_and_estimate(client):
    setup_targets(client, kcal=2200)
    est = client.post(f"{API}/household/estimate", json={"sex": "female", "age": 60, "activity_level": "sedentary"}).json()
    assert 0.5 < est["portion_factor"] < 1.0
    m = client.post(f"{API}/household", json={"name": "Ammi", "portion_factor": est["portion_factor"]}).json()
    m2 = client.put(f"{API}/household/{m['id']}", json={"name": "Ammi", "portion_factor": 0.9, "is_active": False}).json()
    assert m2["portion_factor"] == 0.9 and not m2["is_active"]
    assert client.post(f"{API}/household", json={"name": "X", "portion_factor": 9}).status_code == 422
    assert client.delete(f"{API}/household/{m['id']}").status_code == 200
    assert client.get(f"{API}/household").json() == []


def test_late_night_meal_sorts_at_end_of_day(client):
    rice = food_id(client, "Rice, white, boiled")
    plan = client.post(f"{API}/plans", json={"name": "Night owl", "kind": "daily", "days": [{"weekday": None, "meals": [
        {"name": "Before bed", "scheduled_time": "00:30", "items": [{"food_id": rice, "quantity": 50, "unit": "g"}]},
        {"name": "Breakfast", "scheduled_time": "10:45", "items": [{"food_id": rice, "quantity": 50, "unit": "g"}]},
        {"name": "Dinner", "scheduled_time": "21:30", "items": [{"food_id": rice, "quantity": 50, "unit": "g"}]},
    ]}]}).json()
    client.post(f"{API}/plans/{plan['id']}/activate?reset_today=true")
    day = client.get(f"{API}/days/{today(client)}").json()
    assert [m["name"] for m in day["meals"]] == ["Breakfast", "Dinner", "Before bed"]

import json

from sqlalchemy import func, select

from app.models import Food, FoodAlias
from app.seed.loader import DATA, read_food_rows, seed, validate_rows


def _meta():
    cats = {c[0] for c in json.loads((DATA / "categories.json").read_text(encoding="utf-8"))}
    srcs = {s["code"] for s in json.loads((DATA / "sources.json").read_text(encoding="utf-8"))}
    return cats, srcs


def test_seed_file_is_valid_and_meaningful():
    rows = read_food_rows()
    cats, srcs = _meta()
    assert validate_rows(rows, cats, srcs) == []
    assert len(rows) >= 250
    names = " ".join(r["name"].lower() + " " + r["aliases"].lower() for r in rows)
    for must in ("chapati", "paratha", "daal", "lobia", "chana", "biryani", "mutton", "yogurt", "rice", "almond"):
        assert must in names, must
    # every composite/recipe-based value is flagged as an estimate
    assert all(r["quality"] == "estimate" for r in rows if r["source"] in ("NL_RECIPE", "LABEL_TYPICAL"))


def test_validator_catches_bad_rows():
    cats, srcs = _meta()
    bad = dict(read_food_rows()[0])
    bad.update(key="bad", protein="80", carbs="30", fat="10")
    errs = validate_rows([bad, dict(bad)], cats, srcs)
    assert any("exceed" in e for e in errs)
    assert any("duplicate key" in e for e in errs)


def test_seed_is_idempotent(db):
    before = db.scalar(select(func.count()).select_from(Food).where(Food.seed_key.is_not(None)))
    aliases_before = db.scalar(select(func.count()).select_from(FoodAlias))
    rep = seed(db)
    db.commit()
    assert rep.foods_inserted == 0 and rep.foods_updated == 0
    assert db.scalar(select(func.count()).select_from(Food).where(Food.seed_key.is_not(None))) == before
    assert db.scalar(select(func.count()).select_from(FoodAlias)) == aliases_before


def test_reseed_updates_changed_system_rows_without_touching_user_copies(db, client):
    banana = client.get("/api/v1/foods", params={"q": "banana"}).json()["items"][0]
    # user edits the system food -> personal copy
    copy = client.patch(f"/api/v1/foods/{banana['id']}", json={"kcal": 95}).json()
    assert copy["is_override"] and copy["id"] != banana["id"]
    sys_food = db.get(Food, banana["id"])
    sys_food.seed_hash = "stale"
    sys_food.kcal = 1
    db.commit()
    rep = seed(db)
    db.commit()
    assert rep.foods_updated == 1
    db.refresh(sys_food)
    assert sys_food.kcal == 89
    assert db.get(Food, copy["id"]).kcal == 95

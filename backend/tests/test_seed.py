from decimal import Decimal

from sqlalchemy import func, select

from app.models import Food, FoodAlias, FoodServingUnit
from app.seed.loader import SeedFood, energy_tolerance, load_seed_data, validate_foods
from app.seed.seeder import seed_database
from tests.conftest import food_id


def test_seed_files_validate():
    data = load_seed_data()
    assert data.errors == []
    assert len(data.foods) >= 300


def test_seed_covers_required_south_asian_foods():
    data = load_seed_data()
    keys = {f.key for f in data.foods}
    aliases = {a.lower() for f in data.foods for a in f.aliases}
    for required in ("chapati", "roti", "paratha", "daal", "lobia", "chana", "chawal", "mutton", "dahi", "biryani", "ghee"):
        assert required in aliases or any(required in k for k in keys), required


def test_seed_distinguishes_estimates_and_never_claims_verified():
    data = load_seed_data()
    assert all(f.confidence in ("reference", "estimate") for f in data.foods)
    assert all(f.confidence == "estimate" for f in data.foods if f.source == "nutriloop_recipe_calc")


def test_validator_catches_bad_rows():
    bad = SeedFood(
        key="x", name="X", aliases=["dup"], category="nope", preparation="raw", basis="raw_weight",
        energy_kcal=Decimal(500), protein_g=Decimal(10), carbs_g=Decimal(10), fat_g=Decimal(1), fiber_g=Decimal(20), sugar_g=Decimal(1),
        extras={}, density=None, servings=[], source="unknown", confidence="verified", line=1,
    )
    errors = validate_foods([bad], {"usda_sr_legacy"}, {"dairy"})
    text = "\n".join(errors)
    assert "unknown category" in text
    assert "unknown source" in text
    assert "must not claim 'verified'" in text
    assert "fiber exceeds" in text
    assert "inconsistent with macros" in text


def test_energy_tolerance():
    assert energy_tolerance(Decimal(50)) == Decimal(15)
    assert energy_tolerance(Decimal(400)) == Decimal(60)


def test_seeding_is_idempotent(db):
    before = db.scalar(select(func.count()).select_from(Food))
    aliases = db.scalar(select(func.count()).select_from(FoodAlias))
    stats = seed_database(db)
    assert stats.foods_created == 0 and stats.foods_updated == 0
    assert db.scalar(select(func.count()).select_from(Food)) == before
    assert db.scalar(select(func.count()).select_from(FoodAlias)) == aliases


def test_reseed_never_touches_user_copies(db, user_client):
    rice = food_id(db, "rice_white_cooked")
    r = user_client.post(f"/api/foods/{rice}/duplicate?customise=true")
    custom_id = r.json()["id"]
    user_client.put(f"/api/foods/{custom_id}", json={**_food_payload(r.json()), "energy_kcal": 140})
    seed_database(db)
    assert db.get(Food, custom_id).energy_kcal == Decimal(140)


def test_changed_seed_row_updates_in_place_and_keeps_serving_ids(db):
    data = load_seed_data()
    target = next(f for f in data.foods if f.key == "rice_white_cooked")
    fid = food_id(db, "rice_white_cooked")
    serving_ids = set(db.scalars(select(FoodServingUnit.id).where(FoodServingUnit.food_id == fid)))
    version = db.get(Food, fid).version
    target.energy_kcal = Decimal(131)
    stats = seed_database(db, data)
    assert stats.foods_updated == 1
    food = db.get(Food, fid)
    db.refresh(food)
    assert food.energy_kcal == Decimal(131)
    assert food.version == version + 1
    assert set(db.scalars(select(FoodServingUnit.id).where(FoodServingUnit.food_id == fid))) == serving_ids


def _food_payload(food: dict) -> dict:
    return {
        "name": food["name"],
        "category_id": food["category_id"],
        "preparation": food["preparation"],
        "nutrition_basis": food["nutrition_basis"],
        **food["per_100g"],
        "density_g_per_ml": food["density_g_per_ml"],
        "confidence": food["confidence"],
        "aliases": food["aliases"],
        "servings": food["servings"],
        "extras": food.get("extras", {}),
    }

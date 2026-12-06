import pytest

from app.core.errors import DomainError
from app.services import adaptive
from app.services.nlparse import extract_quantity, match_food, parse_entry, split_entry
from app.services.nutrition import (
    FoodProfile, Nutrients, food_portion, nutrients_for_grams, recipe_portion, recipe_profile, suggested_targets,
)
from app.services.similarity import Candidate, rank_alternatives
from app.services.units import ServingDef, to_grams

CHICKEN = Nutrients(kcal=165, protein_g=31, carbs_g=0, fat_g=3.6)
RICE = Nutrients(kcal=130, protein_g=2.7, carbs_g=28.2, fat_g=0.3, fiber_g=0.4)


def test_nutrients_formula_is_grams_times_per100():
    n = nutrients_for_grams(CHICKEN, 150)
    assert n.kcal == pytest.approx(247.5)
    assert n.protein_g == pytest.approx(46.5)
    assert n.fat_g == pytest.approx(5.4)


def test_mass_units():
    assert to_grams(1, "kg") == 1000
    assert to_grams(2, "oz") == pytest.approx(56.699, rel=1e-4)
    assert to_grams(150, "grams") == 150


def test_food_specific_serving_beats_generic_volume():
    servings = (ServingDef("cup", 158),)
    assert to_grams(1, "cup", servings=servings, density_g_per_ml=1.0) == 158


def test_volume_requires_configured_density():
    with pytest.raises(DomainError) as e:
        to_grams(250, "ml")
    assert e.value.code == "no_volume_conversion"
    assert to_grams(250, "ml", density_g_per_ml=1.03) == pytest.approx(257.5)


def test_unknown_unit_and_bad_quantity():
    with pytest.raises(DomainError):
        to_grams(1, "bowl")
    with pytest.raises(DomainError):
        to_grams(0, "g")
    with pytest.raises(DomainError):
        to_grams(-5, "g")


def test_food_portion_with_piece():
    egg = FoodProfile(per100=Nutrients(kcal=155, protein_g=12.6, carbs_g=1.1, fat_g=10.6), servings=(ServingDef("piece", 50),))
    grams, n = food_portion(egg, 2, "pieces")
    assert grams == 100
    assert n.kcal == pytest.approx(155)


def test_recipe_per_serving_and_per100_use_cooked_weight():
    # 200 g dry rice (720 kcal) + 10 g oil (88.4 kcal), cooked to 600 g, 4 servings
    ing = [nutrients_for_grams(Nutrients(kcal=360, carbs_g=79, protein_g=7.5, fat_g=0.6), 200),
           nutrients_for_grams(Nutrients(kcal=884, fat_g=100), 10)]
    r = recipe_profile(ing, [200, 10], servings=4, cooked_weight_g=600)
    assert r.totals.kcal == pytest.approx(808.4)
    assert r.per_serving.kcal == pytest.approx(202.1)
    assert r.per100.kcal == pytest.approx(808.4 / 6)
    grams, n = recipe_portion(r, 300, "g")
    assert n.kcal == pytest.approx(404.2)
    grams, n = recipe_portion(r, 1.5, "serving")
    assert grams == pytest.approx(225)
    assert n.kcal == pytest.approx(303.15)


def test_recipe_without_yield_weight_cannot_be_logged_by_grams():
    r = recipe_profile([Nutrients(kcal=500)], [0], servings=2, cooked_weight_g=None)
    with pytest.raises(DomainError):
        recipe_portion(r, 100, "g")
    assert recipe_portion(r, 1, "serving")[1].kcal == 250


def test_raw_vs_cooked_are_different_densities_of_energy():
    raw = Nutrients(kcal=360)
    cooked = Nutrients(kcal=130)
    assert nutrients_for_grams(raw, 100).kcal > 2.5 * nutrients_for_grams(cooked, 100).kcal


def test_bmr_and_targets():
    s = suggested_targets(weight_kg=80, height_cm=180, age=30, sex="male", activity="moderate", goal="maintenance")
    assert s["bmr"] == pytest.approx(1780)
    assert s["tdee"] == pytest.approx(1780 * 1.55)
    assert s["protein_g"] == pytest.approx(128)
    gym = suggested_targets(weight_kg=80, height_cm=180, age=30, sex="male", activity="moderate", goal="maintenance", gym_day=True)
    assert gym["kcal"] > s["kcal"]


def test_similarity_prefers_protein_matched_foods():
    original = nutrients_for_grams(CHICKEN, 150)
    cands = [
        Candidate(1, "Turkey breast", 1, Nutrients(kcal=114, protein_g=23.7, fat_g=1.5)),
        Candidate(2, "White rice", 2, RICE),
        Candidate(3, "Butter", 3, Nutrients(kcal=717, protein_g=0.9, fat_g=81)),
    ]
    ranked = rank_alternatives(original, 1, cands)
    assert ranked[0].name == "Turkey breast"
    assert ranked[-1].name in ("Butter", "White rice")
    # portion is solved so energy roughly matches
    assert ranked[0].nutrients.kcal == pytest.approx(original.kcal, rel=0.05)


def _item(i, name, n, qty=100, unit="g", meal=1):
    return adaptive.UpcomingItem(i, meal, "Dinner", name, qty, unit, n)


def test_adaptive_trims_carbs_and_protects_protein():
    target = Nutrients(kcal=2000, protein_g=150, carbs_g=200, fat_g=60)
    consumed = Nutrients(kcal=1500, protein_g=90)
    upcoming = [_item(1, "Chicken", nutrients_for_grams(CHICKEN, 200), 200), _item(2, "Rice", nutrients_for_grams(RICE, 400), 400)]
    res = adaptive.analyse(consumed, target, upcoming)
    assert res.status == "over_projected"
    ids = {a.item_id for a in res.adjustments}
    assert ids == {2}  # rice trimmed, chicken untouched
    a = res.adjustments[0]
    assert a.to_quantity >= 0.5 * a.from_quantity  # never more than half
    assert res.projected_after.kcal < res.projected_before.kcal


def test_adaptive_no_unhealthy_compensation_when_already_over():
    target = Nutrients(kcal=2000, protein_g=150)
    consumed = Nutrients(kcal=2600, protein_g=100)
    upcoming = [_item(2, "Rice", nutrients_for_grams(RICE, 300), 300)]
    res = adaptive.analyse(consumed, target, upcoming)
    assert res.status == "over_already"
    for a in res.adjustments:
        assert a.to_quantity >= 0.75 * a.from_quantity  # capped, meal never removed
    assert res.projected_after.kcal > target.kcal  # we accept being over rather than starving


def test_adaptive_protein_short_increases_protein_item():
    target = Nutrients(kcal=2500, protein_g=180)
    consumed = Nutrients(kcal=1200, protein_g=50)
    upcoming = [_item(1, "Chicken", nutrients_for_grams(CHICKEN, 150), 150), _item(2, "Rice", nutrients_for_grams(RICE, 200), 200)]
    res = adaptive.analyse(consumed, target, upcoming)
    assert res.status == "protein_short"
    assert res.adjustments and res.adjustments[0].item_id == 1
    assert res.adjustments[0].to_quantity > 150


def test_adaptive_without_targets():
    assert adaptive.analyse(Nutrients(), None, []).status == "no_plan"


def test_nl_split_and_quantities():
    parts = split_entry("I ate two chapatis, one bowl of daal and 150g beef")
    assert parts == ["two chapatis", "one bowl of daal", "150g beef"]
    assert extract_quantity("two chapatis") == (2.0, None, "chapatis")
    assert extract_quantity("one bowl of daal") == (1.0, "bowl", "daal")
    assert extract_quantity("150g beef") == (150.0, "g", "beef")
    assert extract_quantity("1 1/2 cup rice")[:2] == (1.5, "cup")
    assert extract_quantity("half cup yogurt")[:2] == (0.5, "cup")
    assert extract_quantity("chicken karahi 200 g") == (200.0, "g", "chicken karahi")


def test_nl_matching_and_statuses():
    choices = {"chapati": (1, "Chapati", "food"), "roti": (1, "Chapati", "food"), "daal": (2, "Daal masoor", "food"),
               "beef": (3, "Beef", "food"), "banana": (4, "Banana", "food")}
    assert match_food("chapatis", choices)[0].food_id == 1
    items = parse_entry("2 chapatis, banana, some zorblax", choices)
    assert [i.status for i in items] == ["matched", "needs_quantity", "unknown"]

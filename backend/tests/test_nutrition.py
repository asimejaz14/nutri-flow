"""Pure unit tests of the nutrition engine (no database)."""

from decimal import Decimal

import pytest

from app.models import Food, FoodNutrient, FoodServingUnit, Recipe, RecipeIngredient
from app.services.nutrition import (
    UnitConversionError,
    atwater_energy,
    available_units,
    food_grams,
    food_nutrients,
    recipe_grams,
    recipe_nutrition,
    recipe_portion_nutrients,
)


def make_food(name="Test", kcal="100", p="10", c="10", f="2", fiber="1", sugar="1", density=None, servings=(), extras=None) -> Food:
    food = Food(
        name=name,
        energy_kcal=Decimal(kcal),
        protein_g=Decimal(p),
        carbs_g=Decimal(c),
        fat_g=Decimal(f),
        fiber_g=Decimal(fiber),
        sugar_g=Decimal(sugar),
        density_g_per_ml=Decimal(density) if density else None,
        confidence="reference",
    )
    food.servings = [FoodServingUnit(id=i + 1, name=n, grams=Decimal(g), is_default=d) for i, (n, g, d) in enumerate(servings)]
    food.nutrients = [FoodNutrient(nutrient_code=k, amount_per_100g=Decimal(v)) for k, v in (extras or {}).items()]
    return food


def test_grams_times_per_100g():
    beef = make_food(kcal="250", p="26", c="0", f="15.4")
    n = food_nutrients(beef, Decimal(150))
    assert n["energy_kcal"] == Decimal("375")
    assert n["protein_g"] == Decimal("39")
    assert n["fat_g"] == Decimal("23.1")


def test_precision_is_not_rounded():
    food = make_food(kcal="333.3333", p="1.1111")
    n = food_nutrients(food, Decimal("33.3"))
    assert n["energy_kcal"] == Decimal("110.9999889")  # 33.3 × 333.3333 / 100, kept exact (no rounding)
    assert str(n["protein_g"]) == str(Decimal("33.3") * Decimal("1.1111") / 100)


def test_mass_units_convert_universally():
    food = make_food()
    assert food_grams(food, Decimal(1), "kg") == Decimal(1000)
    assert food_grams(food, Decimal(2), "oz") == Decimal("56.69904625")
    assert food_grams(food, Decimal(1), "grams") == Decimal(1)


def test_volume_requires_food_specific_conversion():
    flour = make_food(name="Flour")
    with pytest.raises(UnitConversionError):
        food_grams(flour, Decimal(100), "ml")
    with pytest.raises(UnitConversionError):
        food_grams(flour, Decimal(1), "cup")


def test_volume_with_density_never_assumes_1g_per_ml():
    oil = make_food(name="Oil", kcal="884", p="0", c="0", f="100", fiber="0", sugar="0", density="0.92")
    assert food_grams(oil, Decimal(100), "ml") == Decimal("92.00")
    assert food_grams(oil, Decimal(1), "tbsp") == Decimal("14.78676478125") * Decimal("0.92")


def test_food_specific_serving_overrides_generic_unit():
    rice = make_food(name="Rice", density="0.8", servings=[("cup", "158", True), ("plate", "300", False)])
    assert food_grams(rice, Decimal(1), "cup") == Decimal(158)  # serving beats density conversion
    assert food_grams(rice, Decimal(2), "plates") == Decimal(600)  # plural handled
    assert food_grams(rice, Decimal("1.5"), "serving") == Decimal(237)  # generic "serving" → default


def test_serving_by_id_and_unknown_unit():
    roti = make_food(name="Roti", servings=[("piece", "40", True)])
    assert food_grams(roti, Decimal(2), "anything", serving_unit_id=1) == Decimal(80)
    with pytest.raises(UnitConversionError):
        food_grams(roti, Decimal(1), "bowl")
    with pytest.raises(UnitConversionError):
        food_grams(roti, Decimal(0), "piece")


def test_available_units_lists_servings_mass_and_volume_only_with_density():
    milk = make_food(density="1.03", servings=[("glass", "258", True)])
    units = {u["unit"] for u in available_units(milk)}
    assert {"glass", "g", "ml", "cup"} <= units
    plain = make_food()
    assert "ml" not in {u["unit"] for u in available_units(plain)}


def test_extra_nutrients_scale_too():
    food = make_food(extras={"sodium_mg": "500"})
    assert food_nutrients(food, Decimal(50)).extras["sodium_mg"] == Decimal(250)


def _recipe(cooked=None, servings="4") -> Recipe:
    lentils = make_food(name="Lentils dry", kcal="358", p="24.6", c="63.1", f="2.2", fiber="10.8")
    oil = make_food(name="Oil", kcal="884", p="0", c="0", f="100", fiber="0", sugar="0")
    r = Recipe(name="Daal", servings=Decimal(servings), cooked_weight_g=Decimal(cooked) if cooked else None)
    r.ingredients = [
        RecipeIngredient(food=lentils, quantity=Decimal(200), unit="g", grams=Decimal(200)),
        RecipeIngredient(food=oil, quantity=Decimal(20), unit="g", grams=Decimal(20)),
    ]
    return r


def test_recipe_totals_and_per_serving():
    rn = recipe_nutrition(_recipe())
    assert rn.total["energy_kcal"] == Decimal("716") + Decimal("176.8")
    assert rn.per_serving["energy_kcal"] == (Decimal("892.8") / 4)
    assert rn.ingredient_weight_g == Decimal(220)


def test_recipe_per_100g_uses_cooked_weight_when_known():
    raw = recipe_nutrition(_recipe())
    cooked = recipe_nutrition(_recipe(cooked="800"))
    assert raw.per_100g["energy_kcal"] == Decimal("892.8") * 100 / 220
    assert cooked.per_100g["energy_kcal"] == Decimal("892.8") * 100 / 800
    assert cooked.serving_weight_g == Decimal(200)


def test_recipe_portions_by_serving_and_weight_agree():
    r = _recipe(cooked="800")
    by_serving = recipe_portion_nutrients(r, Decimal(1), "serving")
    by_weight = recipe_portion_nutrients(r, Decimal(200), "g")
    assert by_serving["energy_kcal"] == by_weight["energy_kcal"]
    assert recipe_grams(r, Decimal("1.5"), "servings") == Decimal(300)
    with pytest.raises(UnitConversionError):
        recipe_grams(r, Decimal(1), "cup")


def test_atwater_energy():
    assert atwater_energy(Decimal(10), Decimal(20), Decimal(5), Decimal(4)) == Decimal(40 + 64 + 8 + 45)

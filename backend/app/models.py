"""SQLAlchemy models for NutriLoop.

Conventions
-----------
* Nutrient amounts are NUMERIC(12, 4). Never round in the database or services.
* `owner_id IS NULL` means a system (seeded) row; such rows are read-only for users.
* Food/recipe deletions are soft (`deleted_at`) so plans and recipes stay resolvable;
  journal entries carry their own immutable snapshots regardless.
"""

from __future__ import annotations

import datetime as dt
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Text,
    Time,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

NUTRIENT_FIELDS: tuple[str, ...] = ("energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g")
TARGET_FIELDS: tuple[str, ...] = ("energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g")

Num = Numeric(12, 4)


class Base(DeclarativeBase):
    pass


class TimestampMixin:
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


def owner_fk(nullable: bool = False) -> Mapped[int | None]:
    return mapped_column(BigInteger, ForeignKey("app_user.id", ondelete="CASCADE"), nullable=nullable, index=True)


# --------------------------------------------------------------------------------------
# Identity & profile
# --------------------------------------------------------------------------------------


class AppUser(TimestampMixin, Base):
    __tablename__ = "app_user"
    # Functional unique index on lower(email) is created in the migration (uq_app_user_email_lower).

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    email: Mapped[str] = mapped_column(String(320), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    preferences: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))

    profile: Mapped[UserProfile | None] = relationship(back_populates="user", uselist=False, cascade="all, delete-orphan")


class UserProfile(TimestampMixin, Base):
    __tablename__ = "user_profile"
    __table_args__ = (
        CheckConstraint("height_cm IS NULL OR (height_cm > 50 AND height_cm < 280)", name="ck_profile_height"),
        CheckConstraint("current_weight_kg IS NULL OR (current_weight_kg > 20 AND current_weight_kg < 400)", name="ck_profile_weight"),
        CheckConstraint("target_weight_kg IS NULL OR (target_weight_kg > 20 AND target_weight_kg < 400)", name="ck_profile_target_weight"),
        CheckConstraint("goal IN ('fat_loss','maintenance','muscle_gain')", name="ck_profile_goal"),
        CheckConstraint(
            "activity_level IN ('sedentary','light','moderate','active','very_active')", name="ck_profile_activity"
        ),
        CheckConstraint("sex IS NULL OR sex IN ('male','female','other')", name="ck_profile_sex"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    owner_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("app_user.id", ondelete="CASCADE"), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False, server_default="")
    birth_date: Mapped[dt.date | None] = mapped_column(Date)
    sex: Mapped[str | None] = mapped_column(String(10))
    height_cm: Mapped[Decimal | None] = mapped_column(Numeric(6, 2))
    current_weight_kg: Mapped[Decimal | None] = mapped_column(Numeric(6, 2))
    target_weight_kg: Mapped[Decimal | None] = mapped_column(Numeric(6, 2))
    goal: Mapped[str] = mapped_column(String(20), nullable=False, server_default="maintenance")
    activity_level: Mapped[str] = mapped_column(String(20), nullable=False, server_default="moderate")
    unit_system: Mapped[str] = mapped_column(String(10), nullable=False, server_default="metric")
    onboarded: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))

    user: Mapped[AppUser] = relationship(back_populates="profile")


class ProfileHistory(Base):
    __tablename__ = "profile_history"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    owner_id: Mapped[int] = owner_fk()
    snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False)
    recorded_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class ActivitySchedule(TimestampMixin, Base):
    __tablename__ = "activity_schedule"
    __table_args__ = (
        UniqueConstraint("owner_id", "weekday", name="uq_activity_schedule_weekday"),
        CheckConstraint("weekday BETWEEN 0 AND 6", name="ck_activity_weekday"),
        CheckConstraint("day_type IN ('gym','rest')", name="ck_activity_day_type"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    owner_id: Mapped[int] = owner_fk()
    weekday: Mapped[int] = mapped_column(SmallInteger, nullable=False)  # 0 = Monday
    day_type: Mapped[str] = mapped_column(String(10), nullable=False, server_default="rest")
    workout_label: Mapped[str | None] = mapped_column(String(80))
    workout_time: Mapped[dt.time | None] = mapped_column(Time)


class NutritionTarget(TimestampMixin, Base):
    __tablename__ = "nutrition_target"
    __table_args__ = (
        UniqueConstraint("owner_id", "day_type", "effective_from", name="uq_target_version"),
        CheckConstraint("day_type IN ('default','gym','rest')", name="ck_target_day_type"),
        CheckConstraint("energy_kcal > 0 AND protein_g >= 0 AND carbs_g >= 0 AND fat_g >= 0 AND fiber_g >= 0", name="ck_target_positive"),
        Index("ix_target_lookup", "owner_id", "day_type", "effective_from"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    owner_id: Mapped[int] = owner_fk()
    day_type: Mapped[str] = mapped_column(String(10), nullable=False, server_default="default")
    effective_from: Mapped[dt.date] = mapped_column(Date, nullable=False)
    energy_kcal: Mapped[Decimal] = mapped_column(Num, nullable=False)
    protein_g: Mapped[Decimal] = mapped_column(Num, nullable=False)
    carbs_g: Mapped[Decimal] = mapped_column(Num, nullable=False)
    fat_g: Mapped[Decimal] = mapped_column(Num, nullable=False)
    fiber_g: Mapped[Decimal] = mapped_column(Num, nullable=False)
    # A disabled gym/rest version means "use the default target from this date on".
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))


# --------------------------------------------------------------------------------------
# Food database
# --------------------------------------------------------------------------------------


class FoodSource(TimestampMixin, Base):
    __tablename__ = "food_source"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    key: Mapped[str] = mapped_column(String(60), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    citation: Mapped[str | None] = mapped_column(Text)
    url: Mapped[str | None] = mapped_column(String(500))
    notes: Mapped[str | None] = mapped_column(Text)


class FoodCategory(TimestampMixin, Base):
    __tablename__ = "food_category"
    __table_args__ = (
        Index("uq_food_category_system_slug", "slug", unique=True, postgresql_where=text("owner_id IS NULL")),
        Index("uq_food_category_owner_slug", "owner_id", "slug", unique=True, postgresql_where=text("owner_id IS NOT NULL")),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    owner_id: Mapped[int | None] = owner_fk(nullable=True)
    slug: Mapped[str] = mapped_column(String(80), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")


class Food(TimestampMixin, Base):
    __tablename__ = "food"
    __table_args__ = (
        CheckConstraint(
            "energy_kcal >= 0 AND protein_g >= 0 AND carbs_g >= 0 AND fat_g >= 0 AND fiber_g >= 0 AND sugar_g >= 0",
            name="ck_food_nonnegative",
        ),
        CheckConstraint("protein_g + carbs_g + fat_g <= 100.5", name="ck_food_macro_sum"),
        CheckConstraint("energy_kcal <= 950", name="ck_food_energy_max"),
        CheckConstraint("density_g_per_ml IS NULL OR (density_g_per_ml > 0 AND density_g_per_ml < 5)", name="ck_food_density"),
        CheckConstraint("confidence IN ('verified','reference','estimate')", name="ck_food_confidence"),
        CheckConstraint(
            "nutrition_basis IN ('raw_weight','cooked_weight','as_sold','prepared')", name="ck_food_basis"
        ),
        CheckConstraint("(owner_id IS NULL) = (seed_key IS NOT NULL)", name="ck_food_seed_key_system_only"),
        Index("uq_food_seed_key", "seed_key", unique=True, postgresql_where=text("seed_key IS NOT NULL")),
        Index("ix_food_category", "category_id"),
        Index("ix_food_derived_from", "derived_from_id", postgresql_where=text("derived_from_id IS NOT NULL")),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    owner_id: Mapped[int | None] = owner_fk(nullable=True)
    seed_key: Mapped[str | None] = mapped_column(String(80))
    seed_hash: Mapped[str | None] = mapped_column(String(64))
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    brand: Mapped[str | None] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(Text)
    category_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("food_category.id", ondelete="SET NULL"))
    preparation: Mapped[str] = mapped_column(String(20), nullable=False, server_default="raw")
    nutrition_basis: Mapped[str] = mapped_column(String(20), nullable=False, server_default="raw_weight")

    energy_kcal: Mapped[Decimal] = mapped_column(Num, nullable=False)
    protein_g: Mapped[Decimal] = mapped_column(Num, nullable=False)
    carbs_g: Mapped[Decimal] = mapped_column(Num, nullable=False)
    fat_g: Mapped[Decimal] = mapped_column(Num, nullable=False)
    fiber_g: Mapped[Decimal] = mapped_column(Num, nullable=False, server_default="0")
    sugar_g: Mapped[Decimal] = mapped_column(Num, nullable=False, server_default="0")

    density_g_per_ml: Mapped[Decimal | None] = mapped_column(Numeric(8, 4))
    source_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("food_source.id", ondelete="SET NULL"))
    source_note: Mapped[str | None] = mapped_column(Text)
    confidence: Mapped[str] = mapped_column(String(12), nullable=False, server_default="estimate")
    derived_from_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("food.id", ondelete="SET NULL"))
    is_archived: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    deleted_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = mapped_column(Integer, nullable=False, server_default="1")

    category: Mapped[FoodCategory | None] = relationship()
    source: Mapped[FoodSource | None] = relationship()
    aliases: Mapped[list[FoodAlias]] = relationship(back_populates="food", cascade="all, delete-orphan", order_by="FoodAlias.id")
    servings: Mapped[list[FoodServingUnit]] = relationship(
        back_populates="food", cascade="all, delete-orphan", order_by="FoodServingUnit.position"
    )
    nutrients: Mapped[list[FoodNutrient]] = relationship(back_populates="food", cascade="all, delete-orphan")


class FoodAlias(Base):
    __tablename__ = "food_alias"
    # Trigram index ix_food_alias_trgm on lower(alias) is created in the migration.
    __table_args__ = (UniqueConstraint("food_id", "alias", name="uq_food_alias"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    food_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("food.id", ondelete="CASCADE"), nullable=False, index=True)
    alias: Mapped[str] = mapped_column(String(200), nullable=False)

    food: Mapped[Food] = relationship(back_populates="aliases")


class NutrientDef(Base):
    __tablename__ = "nutrient_def"

    code: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    unit: Mapped[str] = mapped_column(String(10), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")


class FoodNutrient(Base):
    __tablename__ = "food_nutrient"
    __table_args__ = (CheckConstraint("amount_per_100g >= 0", name="ck_food_nutrient_nonneg"),)

    food_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("food.id", ondelete="CASCADE"), primary_key=True)
    nutrient_code: Mapped[str] = mapped_column(String(40), ForeignKey("nutrient_def.code", ondelete="CASCADE"), primary_key=True)
    amount_per_100g: Mapped[Decimal] = mapped_column(Num, nullable=False)

    food: Mapped[Food] = relationship(back_populates="nutrients")


class FoodServingUnit(Base):
    __tablename__ = "food_serving_unit"
    __table_args__ = (
        CheckConstraint("grams > 0", name="ck_serving_grams_positive"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    food_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("food.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    grams: Mapped[Decimal] = mapped_column(Num, nullable=False)
    is_default: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")

    food: Mapped[Food] = relationship(back_populates="servings")


class UserFoodFavorite(Base):
    __tablename__ = "user_food_favorite"

    owner_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("app_user.id", ondelete="CASCADE"), primary_key=True)
    food_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("food.id", ondelete="CASCADE"), primary_key=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


# --------------------------------------------------------------------------------------
# Recipes & saved meals
# --------------------------------------------------------------------------------------


class Recipe(TimestampMixin, Base):
    __tablename__ = "recipe"
    __table_args__ = (
        CheckConstraint("servings > 0", name="ck_recipe_servings"),
        CheckConstraint("cooked_weight_g IS NULL OR cooked_weight_g > 0", name="ck_recipe_cooked_weight"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    owner_id: Mapped[int] = owner_fk()
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    instructions: Mapped[str | None] = mapped_column(Text)
    servings: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False, server_default="1")
    cooked_weight_g: Mapped[Decimal | None] = mapped_column(Num)
    is_archived: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    deleted_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = mapped_column(Integer, nullable=False, server_default="1")

    ingredients: Mapped[list[RecipeIngredient]] = relationship(
        back_populates="recipe", cascade="all, delete-orphan", order_by="RecipeIngredient.position"
    )


class _QuantityMixin:
    quantity: Mapped[Decimal] = mapped_column(Num, nullable=False)
    unit: Mapped[str] = mapped_column(String(60), nullable=False)  # "g", "ml", "cup", ... or serving name
    serving_unit_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("food_serving_unit.id", ondelete="SET NULL"))
    grams: Mapped[Decimal] = mapped_column(Num, nullable=False)


class RecipeIngredient(_QuantityMixin, Base):
    __tablename__ = "recipe_ingredient"
    __table_args__ = (CheckConstraint("quantity > 0 AND grams > 0", name="ck_recipe_ingredient_qty"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    recipe_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("recipe.id", ondelete="CASCADE"), nullable=False, index=True)
    food_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("food.id", ondelete="RESTRICT"), nullable=False, index=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    note: Mapped[str | None] = mapped_column(String(200))

    recipe: Mapped[Recipe] = relationship(back_populates="ingredients")
    food: Mapped[Food] = relationship()


class _ItemRefMixin(_QuantityMixin):
    """An item that references either a food or a recipe."""

    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")


def _item_checks(prefix: str) -> tuple:
    return (
        CheckConstraint("(food_id IS NULL) <> (recipe_id IS NULL)", name=f"ck_{prefix}_food_xor_recipe"),
        CheckConstraint("quantity > 0 AND grams > 0", name=f"ck_{prefix}_qty"),
    )


class MealCategory(TimestampMixin, Base):
    __tablename__ = "meal_category"
    __table_args__ = (UniqueConstraint("owner_id", "name", name="uq_meal_category_name"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    owner_id: Mapped[int] = owner_fk()
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    default_time: Mapped[dt.time | None] = mapped_column(Time)


class MealTemplate(TimestampMixin, Base):
    __tablename__ = "meal_template"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    owner_id: Mapped[int] = owner_fk()
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    meal_category_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("meal_category.id", ondelete="SET NULL"))
    is_archived: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))

    items: Mapped[list[MealTemplateItem]] = relationship(
        back_populates="template", cascade="all, delete-orphan", order_by="MealTemplateItem.position"
    )


class MealTemplateItem(_ItemRefMixin, Base):
    __tablename__ = "meal_template_item"
    __table_args__ = _item_checks("meal_template_item")

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    template_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("meal_template.id", ondelete="CASCADE"), nullable=False, index=True)
    food_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("food.id", ondelete="RESTRICT"), index=True)
    recipe_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("recipe.id", ondelete="RESTRICT"), index=True)

    template: Mapped[MealTemplate] = relationship(back_populates="items")
    food: Mapped[Food | None] = relationship()
    recipe: Mapped[Recipe | None] = relationship()


# --------------------------------------------------------------------------------------
# Diet planning (templates)
# --------------------------------------------------------------------------------------


class DietPlan(TimestampMixin, Base):
    __tablename__ = "diet_plan"
    __table_args__ = (
        Index("uq_diet_plan_active", "owner_id", unique=True, postgresql_where=text("is_active")),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    owner_id: Mapped[int] = owner_fk()
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    is_archived: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))

    days: Mapped[list[PlanDay]] = relationship(back_populates="plan", cascade="all, delete-orphan", order_by="PlanDay.position")


class PlanDay(TimestampMixin, Base):
    __tablename__ = "plan_day"
    __table_args__ = (CheckConstraint("day_type IN ('any','gym','rest')", name="ck_plan_day_type"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    plan_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("diet_plan.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    weekdays: Mapped[list[int]] = mapped_column(ARRAY(SmallInteger), nullable=False, server_default=text("'{}'::smallint[]"))
    day_type: Mapped[str] = mapped_column(String(10), nullable=False, server_default="any")

    plan: Mapped[DietPlan] = relationship(back_populates="days")
    meals: Mapped[list[PlannedMeal]] = relationship(
        back_populates="plan_day", cascade="all, delete-orphan", order_by="PlannedMeal.position"
    )


class PlannedMeal(TimestampMixin, Base):
    __tablename__ = "planned_meal"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    plan_day_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("plan_day.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    meal_category_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("meal_category.id", ondelete="SET NULL"))
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    time_of_day: Mapped[dt.time | None] = mapped_column(Time)

    plan_day: Mapped[PlanDay] = relationship(back_populates="meals")
    items: Mapped[list[PlannedMealItem]] = relationship(
        back_populates="planned_meal", cascade="all, delete-orphan", order_by="PlannedMealItem.position"
    )


class PlannedMealItem(_ItemRefMixin, Base):
    __tablename__ = "planned_meal_item"
    __table_args__ = _item_checks("planned_meal_item")

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    planned_meal_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("planned_meal.id", ondelete="CASCADE"), nullable=False, index=True)
    food_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("food.id", ondelete="RESTRICT"), index=True)
    recipe_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("recipe.id", ondelete="RESTRICT"), index=True)

    planned_meal: Mapped[PlannedMeal] = relationship(back_populates="items")
    food: Mapped[Food | None] = relationship()
    recipe: Mapped[Recipe | None] = relationship()


# --------------------------------------------------------------------------------------
# Day plan (per-date modifications of the template)
# --------------------------------------------------------------------------------------


class DayPlan(TimestampMixin, Base):
    __tablename__ = "day_plan"
    __table_args__ = (UniqueConstraint("owner_id", "plan_date", name="uq_day_plan_date"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    owner_id: Mapped[int] = owner_fk()
    plan_date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    source_plan_day_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("plan_day.id", ondelete="SET NULL"))
    source_plan_name: Mapped[str | None] = mapped_column(String(200))

    meals: Mapped[list[DayMeal]] = relationship(back_populates="day_plan", cascade="all, delete-orphan", order_by="DayMeal.position")
    changes: Mapped[list[DayPlanChange]] = relationship(
        back_populates="day_plan", cascade="all, delete-orphan", order_by="DayPlanChange.id"
    )


class DayMeal(TimestampMixin, Base):
    __tablename__ = "day_meal"
    __table_args__ = (CheckConstraint("status IN ('planned','skipped')", name="ck_day_meal_status"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    day_plan_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("day_plan.id", ondelete="CASCADE"), nullable=False, index=True)
    source_planned_meal_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("planned_meal.id", ondelete="SET NULL"))
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    meal_category_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("meal_category.id", ondelete="SET NULL"))
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    time_of_day: Mapped[dt.time | None] = mapped_column(Time)
    status: Mapped[str] = mapped_column(String(10), nullable=False, server_default="planned")
    is_modified: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))

    day_plan: Mapped[DayPlan] = relationship(back_populates="meals")
    items: Mapped[list[DayMealItem]] = relationship(
        back_populates="day_meal", cascade="all, delete-orphan", order_by="DayMealItem.position"
    )


class DayMealItem(_ItemRefMixin, Base):
    __tablename__ = "day_meal_item"
    __table_args__ = (
        *_item_checks("day_meal_item"),
        CheckConstraint(
            "change_type IN ('original','replaced','added','adjusted','swapped_in')", name="ck_day_meal_item_change"
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    day_meal_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("day_meal.id", ondelete="CASCADE"), nullable=False, index=True)
    source_item_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("planned_meal_item.id", ondelete="SET NULL"))
    food_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("food.id", ondelete="RESTRICT"), index=True)
    recipe_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("recipe.id", ondelete="RESTRICT"), index=True)
    change_type: Mapped[str] = mapped_column(String(12), nullable=False, server_default="original")
    original: Mapped[dict | None] = mapped_column(JSONB)

    day_meal: Mapped[DayMeal] = relationship(back_populates="items")
    food: Mapped[Food | None] = relationship()
    recipe: Mapped[Recipe | None] = relationship()


class DayPlanChange(Base):
    __tablename__ = "day_plan_change"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    day_plan_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("day_plan.id", ondelete="CASCADE"), nullable=False, index=True)
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    summary: Mapped[str] = mapped_column(String(300), nullable=False)
    payload: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    nutrition_before: Mapped[dict | None] = mapped_column(JSONB)
    nutrition_after: Mapped[dict | None] = mapped_column(JSONB)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    day_plan: Mapped[DayPlan] = relationship(back_populates="changes")


# --------------------------------------------------------------------------------------
# Food journal
# --------------------------------------------------------------------------------------


class FoodLog(TimestampMixin, Base):
    __tablename__ = "food_log"
    __table_args__ = (
        CheckConstraint(
            "source IN ('manual','plan','template','recipe','natural_language','estimate','import')", name="ck_food_log_source"
        ),
        Index("ix_food_log_owner_date", "owner_id", "log_date"),
        Index("uq_food_log_day_meal", "day_meal_id", unique=True, postgresql_where=text("day_meal_id IS NOT NULL")),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    owner_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("app_user.id", ondelete="CASCADE"), nullable=False)
    log_date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    logged_time: Mapped[dt.time | None] = mapped_column(Time)
    meal_category_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("meal_category.id", ondelete="SET NULL"))
    meal_label: Mapped[str | None] = mapped_column(String(120))
    day_meal_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("day_meal.id", ondelete="SET NULL"))
    source: Mapped[str] = mapped_column(String(20), nullable=False, server_default="manual")
    note: Mapped[str | None] = mapped_column(Text)

    items: Mapped[list[FoodLogItem]] = relationship(back_populates="log", cascade="all, delete-orphan", order_by="FoodLogItem.id")


class FoodLogItem(Base):
    __tablename__ = "food_log_item"
    __table_args__ = (
        CheckConstraint("quantity > 0 AND grams >= 0", name="ck_food_log_item_qty"),
        CheckConstraint(
            "energy_kcal >= 0 AND protein_g >= 0 AND carbs_g >= 0 AND fat_g >= 0 AND fiber_g >= 0 AND sugar_g >= 0",
            name="ck_food_log_item_nonneg",
        ),
        Index("ix_food_log_item_food", "food_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    log_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("food_log.id", ondelete="CASCADE"), nullable=False, index=True)
    food_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("food.id", ondelete="SET NULL"))
    recipe_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("recipe.id", ondelete="SET NULL"))
    name_snapshot: Mapped[str] = mapped_column(String(200), nullable=False)
    quantity: Mapped[Decimal] = mapped_column(Num, nullable=False)
    unit_label: Mapped[str] = mapped_column(String(60), nullable=False)
    grams: Mapped[Decimal] = mapped_column(Num, nullable=False)
    energy_kcal: Mapped[Decimal] = mapped_column(Num, nullable=False)
    protein_g: Mapped[Decimal] = mapped_column(Num, nullable=False)
    carbs_g: Mapped[Decimal] = mapped_column(Num, nullable=False)
    fat_g: Mapped[Decimal] = mapped_column(Num, nullable=False)
    fiber_g: Mapped[Decimal] = mapped_column(Num, nullable=False)
    sugar_g: Mapped[Decimal] = mapped_column(Num, nullable=False)
    extra_nutrients: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    basis_per_100g: Mapped[dict | None] = mapped_column(JSONB)
    food_version: Mapped[int | None] = mapped_column(Integer)
    is_estimate: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))

    log: Mapped[FoodLog] = relationship(back_populates="items")


class DailyNutritionSnapshot(TimestampMixin, Base):
    __tablename__ = "daily_nutrition_snapshot"
    __table_args__ = (
        UniqueConstraint("owner_id", "snapshot_date", name="uq_daily_snapshot"),
        CheckConstraint("day_type IN ('gym','rest')", name="ck_snapshot_day_type"),
        CheckConstraint("day_type_override IS NULL OR day_type_override IN ('gym','rest')", name="ck_snapshot_override"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    owner_id: Mapped[int] = owner_fk()
    snapshot_date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    day_type: Mapped[str] = mapped_column(String(10), nullable=False, server_default="rest")
    day_type_override: Mapped[str | None] = mapped_column(String(10))

    target_energy_kcal: Mapped[Decimal | None] = mapped_column(Num)
    target_protein_g: Mapped[Decimal | None] = mapped_column(Num)
    target_carbs_g: Mapped[Decimal | None] = mapped_column(Num)
    target_fat_g: Mapped[Decimal | None] = mapped_column(Num)
    target_fiber_g: Mapped[Decimal | None] = mapped_column(Num)

    energy_kcal: Mapped[Decimal] = mapped_column(Num, nullable=False, server_default="0")
    protein_g: Mapped[Decimal] = mapped_column(Num, nullable=False, server_default="0")
    carbs_g: Mapped[Decimal] = mapped_column(Num, nullable=False, server_default="0")
    fat_g: Mapped[Decimal] = mapped_column(Num, nullable=False, server_default="0")
    fiber_g: Mapped[Decimal] = mapped_column(Num, nullable=False, server_default="0")
    sugar_g: Mapped[Decimal] = mapped_column(Num, nullable=False, server_default="0")

    planned_energy_kcal: Mapped[Decimal] = mapped_column(Num, nullable=False, server_default="0")
    planned_protein_g: Mapped[Decimal] = mapped_column(Num, nullable=False, server_default="0")
    planned_carbs_g: Mapped[Decimal] = mapped_column(Num, nullable=False, server_default="0")
    planned_fat_g: Mapped[Decimal] = mapped_column(Num, nullable=False, server_default="0")
    planned_fiber_g: Mapped[Decimal] = mapped_column(Num, nullable=False, server_default="0")

    entry_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    unplanned_entry_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    planned_meal_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    completed_meal_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    note: Mapped[str | None] = mapped_column(Text)


class WeightEntry(TimestampMixin, Base):
    __tablename__ = "weight_entry"
    __table_args__ = (
        UniqueConstraint("owner_id", "entry_date", name="uq_weight_entry_date"),
        CheckConstraint("weight_kg > 20 AND weight_kg < 400", name="ck_weight_range"),
        CheckConstraint("body_fat_pct IS NULL OR (body_fat_pct > 1 AND body_fat_pct < 75)", name="ck_body_fat_range"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    owner_id: Mapped[int] = owner_fk()
    entry_date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    weight_kg: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    body_fat_pct: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))
    measurements: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    note: Mapped[str | None] = mapped_column(Text)


ALL_TABLES = [t.name for t in Base.metadata.sorted_tables]

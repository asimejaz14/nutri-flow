from datetime import date, datetime, time

from sqlalchemy import (
    BigInteger, Boolean, CheckConstraint, Date, DateTime, ForeignKey, Index, Integer, String, Text, Time, text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.base import IdMixin, Num, NutrientTotalsMixin, TimestampMixin

FOOD_XOR_RECIPE = "(food_id IS NOT NULL) <> (recipe_id IS NOT NULL)"


class MealCategory(IdMixin, TimestampMixin, Base):
    __tablename__ = "meal_categories"
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(60))
    slug: Mapped[str] = mapped_column(String(60))
    position: Mapped[int] = mapped_column(Integer, default=0)
    default_time: Mapped[time | None] = mapped_column(Time)
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    __table_args__ = (Index("uq_meal_cat_user_slug", "user_id", "slug", unique=True),)


# ---------------------------------------------------------------- recipes
class Recipe(IdMixin, TimestampMixin, NutrientTotalsMixin, Base):
    __tablename__ = "recipes"
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    instructions: Mapped[str | None] = mapped_column(Text)
    servings: Mapped[float] = mapped_column(Num, default=1)
    cooked_weight_g: Mapped[float | None] = mapped_column(Num)
    raw_weight_g: Mapped[float] = mapped_column(Num, default=0, server_default="0")
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    duplicated_from_id: Mapped[int | None] = mapped_column(ForeignKey("recipes.id", ondelete="SET NULL"))

    ingredients: Mapped[list["RecipeIngredient"]] = relationship(
        cascade="all, delete-orphan", order_by="RecipeIngredient.position", lazy="selectin"
    )
    __table_args__ = (
        CheckConstraint("servings > 0", name="ck_recipe_servings"),
        CheckConstraint("cooked_weight_g IS NULL OR cooked_weight_g > 0", name="ck_recipe_cooked"),
    )


class RecipeIngredient(IdMixin, Base):
    __tablename__ = "recipe_ingredients"
    recipe_id: Mapped[int] = mapped_column(ForeignKey("recipes.id", ondelete="CASCADE"), index=True)
    food_id: Mapped[int] = mapped_column(ForeignKey("foods.id", ondelete="RESTRICT"), index=True)
    quantity: Mapped[float] = mapped_column(Num)
    unit: Mapped[str] = mapped_column(String(40))
    grams: Mapped[float] = mapped_column(Num)
    position: Mapped[int] = mapped_column(Integer, default=0)
    note: Mapped[str | None] = mapped_column(String(200))
    food = relationship("Food", lazy="joined")
    __table_args__ = (CheckConstraint("quantity > 0 AND grams > 0", name="ck_recipe_ing_pos"),)


# ---------------------------------------------------------------- saved meals
class MealTemplate(IdMixin, TimestampMixin, NutrientTotalsMixin, Base):
    __tablename__ = "meal_templates"
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    meal_category_id: Mapped[int | None] = mapped_column(ForeignKey("meal_categories.id", ondelete="SET NULL"))
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    items: Mapped[list["MealTemplateItem"]] = relationship(
        cascade="all, delete-orphan", order_by="MealTemplateItem.position", lazy="selectin"
    )


class _ItemColumns:
    food_id: Mapped[int | None] = mapped_column(ForeignKey("foods.id", ondelete="RESTRICT"))
    recipe_id: Mapped[int | None] = mapped_column(ForeignKey("recipes.id", ondelete="RESTRICT"))
    quantity: Mapped[float] = mapped_column(Num)
    unit: Mapped[str] = mapped_column(String(40))
    grams: Mapped[float | None] = mapped_column(Num)  # resolved grams (None for recipe servings w/o yield weight)
    position: Mapped[int] = mapped_column(Integer, default=0)


class MealTemplateItem(IdMixin, _ItemColumns, Base):
    __tablename__ = "meal_template_items"
    template_id: Mapped[int] = mapped_column(ForeignKey("meal_templates.id", ondelete="CASCADE"), index=True)
    food = relationship("Food", lazy="joined")
    recipe = relationship("Recipe", lazy="joined")
    __table_args__ = (CheckConstraint(FOOD_XOR_RECIPE, name="ck_mti_xor"), CheckConstraint("quantity > 0", name="ck_mti_qty"))


# ---------------------------------------------------------------- diet plans (templates)
class DietPlan(IdMixin, TimestampMixin, Base):
    __tablename__ = "diet_plans"
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(String(8), default="daily")  # daily | weekly
    is_active: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    duplicated_from_id: Mapped[int | None] = mapped_column(ForeignKey("diet_plans.id", ondelete="SET NULL"))
    days: Mapped[list["PlanDay"]] = relationship(cascade="all, delete-orphan", order_by="PlanDay.weekday", lazy="selectin")
    __table_args__ = (Index("uq_one_active_plan", "user_id", unique=True, postgresql_where=text("is_active")),)


class PlanDay(IdMixin, Base):
    __tablename__ = "plan_days"
    plan_id: Mapped[int] = mapped_column(ForeignKey("diet_plans.id", ondelete="CASCADE"), index=True)
    weekday: Mapped[int | None] = mapped_column(Integer)  # None => every day (daily plan)
    meals: Mapped[list["PlannedMeal"]] = relationship(
        cascade="all, delete-orphan", order_by="PlannedMeal.position", lazy="selectin"
    )
    __table_args__ = (
        Index("uq_plan_day", "plan_id", text("coalesce(weekday, -1)"), unique=True),
        CheckConstraint("weekday IS NULL OR weekday BETWEEN 0 AND 6", name="ck_plan_day_weekday"),
    )


class PlannedMeal(IdMixin, Base):
    __tablename__ = "planned_meals"
    plan_day_id: Mapped[int] = mapped_column(ForeignKey("plan_days.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    meal_category_id: Mapped[int | None] = mapped_column(ForeignKey("meal_categories.id", ondelete="SET NULL"))
    scheduled_time: Mapped[time | None] = mapped_column(Time)
    position: Mapped[int] = mapped_column(Integer, default=0)
    shared_with: Mapped[list | None] = mapped_column(JSONB)  # member ids; NULL = members' default meal categories
    items: Mapped[list["PlannedMealItem"]] = relationship(
        cascade="all, delete-orphan", order_by="PlannedMealItem.position", lazy="selectin"
    )


class PlannedMealItem(IdMixin, _ItemColumns, Base):
    __tablename__ = "planned_meal_items"
    planned_meal_id: Mapped[int] = mapped_column(ForeignKey("planned_meals.id", ondelete="CASCADE"), index=True)
    food = relationship("Food", lazy="joined")
    recipe = relationship("Recipe", lazy="joined")
    __table_args__ = (CheckConstraint(FOOD_XOR_RECIPE, name="ck_pmi_xor"), CheckConstraint("quantity > 0", name="ck_pmi_qty"))


# ---------------------------------------------------------------- day working copy
class DayMeal(IdMixin, TimestampMixin, Base):
    __tablename__ = "day_meals"
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    date: Mapped[date] = mapped_column(Date)
    source_planned_meal_id: Mapped[int | None] = mapped_column(ForeignKey("planned_meals.id", ondelete="SET NULL"))
    name: Mapped[str] = mapped_column(String(120))
    meal_category_id: Mapped[int | None] = mapped_column(ForeignKey("meal_categories.id", ondelete="SET NULL"))
    scheduled_time: Mapped[time | None] = mapped_column(Time)
    position: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(8), default="planned")  # planned | eaten | skipped
    shared_with: Mapped[list | None] = mapped_column(JSONB)  # member ids; NULL = members' default meal categories
    is_modified: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    items: Mapped[list["DayMealItem"]] = relationship(
        cascade="all, delete-orphan", order_by="DayMealItem.position", lazy="selectin"
    )
    __table_args__ = (Index("ix_day_meals_user_date", "user_id", "date"),)


class DayMealItem(IdMixin, _ItemColumns, Base):
    __tablename__ = "day_meal_items"
    day_meal_id: Mapped[int] = mapped_column(ForeignKey("day_meals.id", ondelete="CASCADE"), index=True)
    change_type: Mapped[str] = mapped_column(String(18), default="original")  # original|replaced|portion_adjusted|added
    source_planned_item_id: Mapped[int | None] = mapped_column(ForeignKey("planned_meal_items.id", ondelete="SET NULL"))
    original_food_id: Mapped[int | None] = mapped_column(ForeignKey("foods.id", ondelete="SET NULL"))
    original_recipe_id: Mapped[int | None] = mapped_column(ForeignKey("recipes.id", ondelete="SET NULL"))
    original_quantity: Mapped[float | None] = mapped_column(Num)
    original_unit: Mapped[str | None] = mapped_column(String(40))
    original_name: Mapped[str | None] = mapped_column(String(200))
    food = relationship("Food", lazy="joined", foreign_keys="DayMealItem.food_id")
    recipe = relationship("Recipe", lazy="joined", foreign_keys="DayMealItem.recipe_id")
    __table_args__ = (CheckConstraint(FOOD_XOR_RECIPE, name="ck_dmi_xor"), CheckConstraint("quantity > 0", name="ck_dmi_qty"))


# ---------------------------------------------------------------- actual consumption
class FoodLog(IdMixin, TimestampMixin, Base):
    __tablename__ = "food_logs"
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    date: Mapped[date] = mapped_column(Date)
    logged_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    meal_category_id: Mapped[int | None] = mapped_column(ForeignKey("meal_categories.id", ondelete="SET NULL"))
    day_meal_id: Mapped[int | None] = mapped_column(ForeignKey("day_meals.id", ondelete="SET NULL"), unique=True)
    title: Mapped[str | None] = mapped_column(String(200))
    entry_type: Mapped[str] = mapped_column(String(20), default="food")
    note: Mapped[str | None] = mapped_column(Text)
    items: Mapped[list["FoodLogItem"]] = relationship(
        cascade="all, delete-orphan", order_by="FoodLogItem.position", lazy="selectin"
    )
    meal_category = relationship("MealCategory", lazy="joined")
    __table_args__ = (Index("ix_food_logs_user_date", "user_id", "date", "logged_at"),)


class FoodLogItem(IdMixin, NutrientTotalsMixin, Base):
    """Immutable nutrient snapshot of what was eaten."""

    __tablename__ = "food_log_items"
    log_id: Mapped[int] = mapped_column(ForeignKey("food_logs.id", ondelete="CASCADE"), index=True)
    food_id: Mapped[int | None] = mapped_column(ForeignKey("foods.id", ondelete="SET NULL"), index=True)
    recipe_id: Mapped[int | None] = mapped_column(ForeignKey("recipes.id", ondelete="SET NULL"), index=True)
    name_snapshot: Mapped[str] = mapped_column(String(200))
    quantity: Mapped[float] = mapped_column(Num)
    unit: Mapped[str] = mapped_column(String(40))
    grams: Mapped[float | None] = mapped_column(Num)
    extra: Mapped[dict] = mapped_column(JSONB, default=dict, server_default=text("'{}'::jsonb"))
    is_estimate: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    estimate_note: Mapped[str | None] = mapped_column(String(300))
    position: Mapped[int] = mapped_column(Integer, default=0)
    __table_args__ = (CheckConstraint("quantity > 0", name="ck_fli_qty"),)


class DailyNutritionSnapshot(IdMixin, NutrientTotalsMixin, Base):
    __tablename__ = "daily_nutrition_snapshots"
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    date: Mapped[date] = mapped_column(Date)
    day_type: Mapped[str] = mapped_column(String(8), default="rest")
    target_set_id: Mapped[int | None] = mapped_column(ForeignKey("nutrition_target_sets.id", ondelete="SET NULL"))
    target_kcal: Mapped[float | None] = mapped_column(Num)
    target_protein_g: Mapped[float | None] = mapped_column(Num)
    target_carbs_g: Mapped[float | None] = mapped_column(Num)
    target_fat_g: Mapped[float | None] = mapped_column(Num)
    target_fiber_g: Mapped[float | None] = mapped_column(Num)
    log_count: Mapped[int] = mapped_column(Integer, default=0)
    has_estimates: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"), onupdate=text("now()"))
    __table_args__ = (Index("uq_daily_snapshot", "user_id", "date", unique=True),)


class WeightEntry(IdMixin, TimestampMixin, Base):
    __tablename__ = "weight_entries"
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    date: Mapped[date] = mapped_column(Date)
    weight_kg: Mapped[float] = mapped_column(Num)
    body_fat_pct: Mapped[float | None] = mapped_column(Num)
    waist_cm: Mapped[float | None] = mapped_column(Num)
    chest_cm: Mapped[float | None] = mapped_column(Num)
    hips_cm: Mapped[float | None] = mapped_column(Num)
    arm_cm: Mapped[float | None] = mapped_column(Num)
    thigh_cm: Mapped[float | None] = mapped_column(Num)
    note: Mapped[str | None] = mapped_column(Text)
    __table_args__ = (
        Index("uq_weight_user_date", "user_id", "date", unique=True),
        CheckConstraint("weight_kg > 0 AND weight_kg < 700", name="ck_weight_range"),
    )


class DayState(IdMixin, Base):
    """Marks that a date's plan was materialised (so deleting every meal doesn't re-create them)."""

    __tablename__ = "day_states"
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    date: Mapped[date] = mapped_column(Date)
    plan_id: Mapped[int | None] = mapped_column(ForeignKey("diet_plans.id", ondelete="SET NULL"))
    note: Mapped[str | None] = mapped_column(Text)
    materialized_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    __table_args__ = (Index("uq_day_state", "user_id", "date", unique=True),)


class HouseholdMember(IdMixin, TimestampMixin, Base):
    """Someone you cook for. They have no targets; they only scale cooking quantities.

    portion_factor is relative to *your* portion (1.0 = eats what you eat, 0.8 = 80 %).
    meal_category_ids: which meals they usually share; empty list = every meal.
    """

    __tablename__ = "household_members"
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    relation: Mapped[str | None] = mapped_column(String(40))
    portion_factor: Mapped[float] = mapped_column(Num, default=1.0)
    sex: Mapped[str | None] = mapped_column(String(8))
    age: Mapped[int | None] = mapped_column(Integer)
    activity_level: Mapped[str | None] = mapped_column(String(20))
    meal_category_ids: Mapped[list] = mapped_column(JSONB, default=list, server_default=text("'[]'::jsonb"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    position: Mapped[int] = mapped_column(Integer, default=0)
    __table_args__ = (CheckConstraint("portion_factor > 0 AND portion_factor <= 4", name="ck_member_factor"),)

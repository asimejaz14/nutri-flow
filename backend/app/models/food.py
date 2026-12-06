from datetime import datetime

from sqlalchemy import (
    BigInteger, Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint, func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.base import IdMixin, Num, TimestampMixin

PREPARATIONS = ("raw", "cooked", "boiled", "grilled", "fried", "baked", "roasted", "steamed", "dried", "prepared", "other")


class FoodSource(IdMixin, Base):
    __tablename__ = "food_sources"
    code: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    citation: Mapped[str | None] = mapped_column(Text)
    url: Mapped[str | None] = mapped_column(String(300))
    notes: Mapped[str | None] = mapped_column(Text)


class FoodCategory(IdMixin, TimestampMixin, Base):
    __tablename__ = "food_categories"
    user_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(80))
    slug: Mapped[str] = mapped_column(String(80))
    position: Mapped[int] = mapped_column(Integer, default=0)
    __table_args__ = (
        Index("uq_food_cat_system_slug", "slug", unique=True, postgresql_where=text("user_id IS NULL")),
        Index("uq_food_cat_user_slug", "user_id", "slug", unique=True, postgresql_where=text("user_id IS NOT NULL")),
    )


class Food(IdMixin, TimestampMixin, Base):
    __tablename__ = "foods"
    user_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    seed_key: Mapped[str | None] = mapped_column(String(120))
    seed_hash: Mapped[str | None] = mapped_column(String(64))
    name: Mapped[str] = mapped_column(String(200))
    brand: Mapped[str | None] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(Text)
    category_id: Mapped[int | None] = mapped_column(ForeignKey("food_categories.id", ondelete="SET NULL"), index=True)
    preparation: Mapped[str] = mapped_column(String(12), default="raw")
    nutrient_basis: Mapped[str] = mapped_column(String(10), default="as_sold")  # raw | cooked | as_sold
    kcal: Mapped[float] = mapped_column(Num)
    protein_g: Mapped[float] = mapped_column(Num)
    carbs_g: Mapped[float] = mapped_column(Num)
    fat_g: Mapped[float] = mapped_column(Num)
    fiber_g: Mapped[float] = mapped_column(Num, default=0)
    sugar_g: Mapped[float | None] = mapped_column(Num)
    density_g_per_ml: Mapped[float | None] = mapped_column(Num)
    default_unit: Mapped[str | None] = mapped_column(String(40))
    source_id: Mapped[int | None] = mapped_column(ForeignKey("food_sources.id", ondelete="SET NULL"))
    source_ref: Mapped[str | None] = mapped_column(String(300))
    data_quality: Mapped[str] = mapped_column(String(10), default="user")  # reference | estimate | user
    confidence: Mapped[str] = mapped_column(String(8), default="medium")  # high | medium | low
    overrides_food_id: Mapped[int | None] = mapped_column(ForeignKey("foods.id", ondelete="SET NULL"))
    duplicated_from_id: Mapped[int | None] = mapped_column(ForeignKey("foods.id", ondelete="SET NULL"))
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))

    category: Mapped[FoodCategory | None] = relationship(lazy="joined")
    source: Mapped[FoodSource | None] = relationship(lazy="joined")
    aliases: Mapped[list["FoodAlias"]] = relationship(cascade="all, delete-orphan", lazy="selectin")
    servings: Mapped[list["FoodServingUnit"]] = relationship(cascade="all, delete-orphan", lazy="selectin")
    nutrients: Mapped[list["FoodNutrient"]] = relationship(cascade="all, delete-orphan", lazy="selectin")

    __table_args__ = (
        Index("uq_foods_seed_key", "seed_key", unique=True, postgresql_where=text("seed_key IS NOT NULL")),
        Index("ix_foods_name_trgm", func.lower(name), postgresql_using="gin", postgresql_ops={"lower_1": "gin_trgm_ops"}),
        CheckConstraint("kcal >= 0 AND protein_g >= 0 AND carbs_g >= 0 AND fat_g >= 0 AND fiber_g >= 0", name="ck_food_nonneg"),
        CheckConstraint("protein_g + carbs_g + fat_g <= 100.5", name="ck_food_macro_sum"),
        CheckConstraint("density_g_per_ml IS NULL OR density_g_per_ml > 0", name="ck_food_density"),
    )


class FoodAlias(IdMixin, Base):
    __tablename__ = "food_aliases"
    food_id: Mapped[int] = mapped_column(ForeignKey("foods.id", ondelete="CASCADE"), index=True)
    alias: Mapped[str] = mapped_column(String(200))
    __table_args__ = (
        Index("uq_alias_food_lower", "food_id", func.lower(alias), unique=True),
        Index("ix_alias_trgm", func.lower(alias), postgresql_using="gin", postgresql_ops={"lower_1": "gin_trgm_ops"}),
    )


class Nutrient(IdMixin, Base):
    __tablename__ = "nutrients"
    code: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    unit: Mapped[str] = mapped_column(String(10))
    position: Mapped[int] = mapped_column(Integer, default=0)


class FoodNutrient(Base):
    __tablename__ = "food_nutrients"
    food_id: Mapped[int] = mapped_column(ForeignKey("foods.id", ondelete="CASCADE"), primary_key=True)
    nutrient_id: Mapped[int] = mapped_column(ForeignKey("nutrients.id", ondelete="CASCADE"), primary_key=True)
    amount_per_100g: Mapped[float] = mapped_column(Num)
    nutrient: Mapped[Nutrient] = relationship(lazy="joined")
    __table_args__ = (CheckConstraint("amount_per_100g >= 0", name="ck_food_nutrient_nonneg"),)


class FoodServingUnit(IdMixin, Base):
    __tablename__ = "food_serving_units"
    food_id: Mapped[int] = mapped_column(ForeignKey("foods.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(40))
    label: Mapped[str | None] = mapped_column(String(80))
    grams: Mapped[float] = mapped_column(Num)
    __table_args__ = (
        Index("uq_serving_food_name", "food_id", func.lower(name), unique=True),
        CheckConstraint("grams > 0", name="ck_serving_grams_pos"),
    )


class UserFoodPref(Base):
    __tablename__ = "user_food_prefs"
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    food_id: Mapped[int] = mapped_column(ForeignKey("foods.id", ondelete="CASCADE"), primary_key=True)
    is_favorite: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    is_hidden: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    use_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_quantity: Mapped[float | None] = mapped_column(Num)
    last_unit: Mapped[str | None] = mapped_column(String(40))
    __table_args__ = (Index("ix_food_prefs_recent", "user_id", "last_used_at"),)

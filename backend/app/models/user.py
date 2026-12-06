from datetime import date, datetime, time

from sqlalchemy import (
    BigInteger, Boolean, Date, DateTime, ForeignKey, Index, SmallInteger, String, Time, UniqueConstraint, func, text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.base import IdMixin, Num, TimestampMixin


class User(IdMixin, TimestampMixin, Base):
    __tablename__ = "users"
    email: Mapped[str] = mapped_column(String(255))
    password_hash: Mapped[str] = mapped_column(String(255))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))

    profile: Mapped["UserProfile"] = relationship(back_populates="user", uselist=False, cascade="all, delete-orphan")

    __table_args__ = (Index("uq_users_email_lower", func.lower(email), unique=True),)


class UserProfile(TimestampMixin, Base):
    __tablename__ = "user_profiles"
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    display_name: Mapped[str] = mapped_column(String(120), default="")
    birth_date: Mapped[date | None] = mapped_column(Date)
    sex: Mapped[str | None] = mapped_column(String(16))  # male | female
    height_cm: Mapped[float | None] = mapped_column(Num)
    current_weight_kg: Mapped[float | None] = mapped_column(Num)
    target_weight_kg: Mapped[float | None] = mapped_column(Num)
    goal: Mapped[str] = mapped_column(String(20), default="maintenance")
    activity_level: Mapped[str] = mapped_column(String(20), default="moderate")
    unit_system: Mapped[str] = mapped_column(String(10), default="metric")
    energy_unit: Mapped[str] = mapped_column(String(4), default="kcal")
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    theme_prefs: Mapped[dict] = mapped_column(JSONB, default=dict, server_default=text("'{}'::jsonb"))
    onboarding_complete: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))

    user: Mapped[User] = relationship(back_populates="profile")


class ProfileHistory(IdMixin, Base):
    __tablename__ = "profile_history"
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    snapshot: Mapped[dict] = mapped_column(JSONB)
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ActivitySchedule(IdMixin, TimestampMixin, Base):
    __tablename__ = "activity_schedules"
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    weekday: Mapped[int] = mapped_column(SmallInteger)  # 0=Mon
    day_type: Mapped[str] = mapped_column(String(8), default="rest")  # gym | rest
    workout_time: Mapped[time | None] = mapped_column(Time)
    workout_label: Mapped[str | None] = mapped_column(String(80))
    __table_args__ = (UniqueConstraint("user_id", "weekday"),)


class DayTypeOverride(IdMixin, Base):
    __tablename__ = "day_type_overrides"
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    date: Mapped[date] = mapped_column(Date)
    day_type: Mapped[str] = mapped_column(String(8))
    __table_args__ = (UniqueConstraint("user_id", "date"),)


class NutritionTargetSet(IdMixin, Base):
    """Immutable target version. New targets => new row; history is never rewritten."""

    __tablename__ = "nutrition_target_sets"
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    day_type: Mapped[str] = mapped_column(String(8), default="default")  # default | gym | rest
    effective_from: Mapped[date] = mapped_column(Date)
    kcal: Mapped[float] = mapped_column(Num)
    protein_g: Mapped[float] = mapped_column(Num)
    carbs_g: Mapped[float] = mapped_column(Num)
    fat_g: Mapped[float] = mapped_column(Num)
    fiber_g: Mapped[float] = mapped_column(Num)
    source: Mapped[str] = mapped_column(String(12), default="manual")
    # False => "no gym/rest-specific target from this date" (falls back to default). Keeps history immutable.
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    __table_args__ = (Index("ix_targets_lookup", "user_id", "day_type", "effective_from"),)

from datetime import datetime

from sqlalchemy import BigInteger, DateTime, Numeric, func
from sqlalchemy.orm import Mapped, mapped_column

# One numeric type for every stored nutrient/quantity: 4 decimals internally, rounding happens only in the UI.
Num = Numeric(14, 4, asdecimal=False)

CORE_NUTRIENTS = ("kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g")


class IdMixin:
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class NutrientTotalsMixin:
    """Cached nutrient totals (recipes, templates, log items, snapshots)."""

    kcal: Mapped[float] = mapped_column(Num, default=0, server_default="0")
    protein_g: Mapped[float] = mapped_column(Num, default=0, server_default="0")
    carbs_g: Mapped[float] = mapped_column(Num, default=0, server_default="0")
    fat_g: Mapped[float] = mapped_column(Num, default=0, server_default="0")
    fiber_g: Mapped[float] = mapped_column(Num, default=0, server_default="0")
    sugar_g: Mapped[float] = mapped_column(Num, default=0, server_default="0")

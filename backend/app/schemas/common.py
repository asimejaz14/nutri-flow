from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, PlainSerializer

# Full-precision Decimal internally; serialized as a JSON number. Rounding is a UI concern.
Num = Annotated[Decimal, PlainSerializer(lambda v: float(v), return_type=float, when_used="json")]
OptNum = Annotated[Decimal | None, PlainSerializer(lambda v: None if v is None else float(v), return_type=float | None, when_used="json")]
PosNum = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=4)]


class Schema(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class NutrientsOut(Schema):
    energy_kcal: Num
    protein_g: Num
    carbs_g: Num
    fat_g: Num
    fiber_g: Num
    sugar_g: Num


class TargetsOut(Schema):
    energy_kcal: Num
    protein_g: Num
    carbs_g: Num
    fat_g: Num
    fiber_g: Num


class ItemIn(BaseModel):
    food_id: int | None = None
    recipe_id: int | None = None
    quantity: PosNum
    unit: str = Field(min_length=1, max_length=60)
    serving_unit_id: int | None = None


class Ok(BaseModel):
    ok: bool = True

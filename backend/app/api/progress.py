import datetime as dt
from decimal import Decimal

from fastapi import APIRouter, Response
from pydantic import BaseModel, Field

from app.deps import DB, CurrentUser
from app.errors import BadRequest, NotFound
from app.models import WeightEntry
from app.services import data_io, progress
from app.services import day as day_svc
from app.services.targets import today_for

router = APIRouter(tags=["progress"])


class WeightIn(BaseModel):
    entry_date: dt.date
    weight_kg: Decimal = Field(gt=20, lt=400)
    body_fat_pct: Decimal | None = Field(default=None, gt=1, lt=75)
    measurements: dict[str, Decimal | None] | None = None
    note: str | None = Field(default=None, max_length=2000)


@router.get("/weights")
def list_weights(user: CurrentUser, db: DB, start: dt.date | None = None, end: dt.date | None = None):
    return [progress.serialize_weight(w) for w in progress.list_weights(db, user.id, start, end)]


@router.post("/weights")
def upsert_weight(data: WeightIn, user: CurrentUser, db: DB):
    if data.entry_date > today_for(user):
        raise BadRequest("Weight entries can't be in the future.")
    allowed = {"waist", "chest", "hips", "arm", "thigh", "neck"}
    if data.measurements and set(data.measurements) - allowed:
        raise BadRequest(f"Measurements can be: {', '.join(sorted(allowed))}.")
    w = progress.upsert_weight(db, user.id, data)
    db.commit()
    return progress.serialize_weight(w)


@router.delete("/weights/{weight_id}")
def delete_weight(weight_id: int, user: CurrentUser, db: DB):
    w = db.get(WeightEntry, weight_id)
    if w is None or w.owner_id != user.id:
        raise NotFound("Weight entry")
    db.delete(w)
    db.commit()
    return {"ok": True}


@router.get("/progress")
def analytics(user: CurrentUser, db: DB, start: dt.date | None = None, end: dt.date | None = None, days: int = 30):
    end = end or today_for(user)
    start = start or end - dt.timedelta(days=max(1, min(days, 366)) - 1)
    if start > end or (end - start).days > 366:
        raise BadRequest("Choose a range of up to one year.")
    return progress.analytics(db, user.id, start, end)


@router.get("/history/{date}")
def history_day(date: dt.date, user: CurrentUser, db: DB):
    """Planned vs actual for any past day (read-only, does not modify stored snapshots)."""
    ov = day_svc.overview(db, user, date, refresh=False)
    db.rollback()
    return ov


# ---------------- data management ----------------


@router.get("/data/export.json")
def export_json(user: CurrentUser, db: DB):
    import json

    payload = json.dumps(data_io.export_json(db, user), indent=2, default=str)
    filename = f"nutriloop-export-{today_for(user).isoformat()}.json"
    return Response(payload, media_type="application/json", headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/data/export.zip")
def export_csv(user: CurrentUser, db: DB):
    filename = f"nutriloop-csv-{today_for(user).isoformat()}.zip"
    return Response(data_io.export_csv_zip(db, user), media_type="application/zip", headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.post("/data/import")
def import_json(payload: dict, user: CurrentUser, db: DB):
    stats = data_io.import_json(db, user, payload)
    db.commit()
    return {"ok": True, "imported": stats}


class ResetIn(BaseModel):
    scope: str = Field(pattern="^(journal|all)$")
    confirm: str


@router.post("/data/reset")
def reset(data: ResetIn, user: CurrentUser, db: DB):
    if data.confirm != "RESET":
        raise BadRequest("Type RESET to confirm.")
    data_io.reset_data(db, user, data.scope)
    db.commit()
    return {"ok": True}



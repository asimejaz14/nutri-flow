import logging

from fastapi import APIRouter, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError

from app.api import auth, day, foods, logs, plans, profile, progress, recipes
from app.config import get_settings
from app.deps import DB, CurrentUser
from app.models import FoodSource, NutrientDef
from app.services.nutrition import MASS_UNITS, VOLUME_UNITS_ML

log = logging.getLogger("nutriloop")

app = FastAPI(title="NutriLoop API", version="1.0.0", description="Nutrition that adapts to you.")

settings = get_settings()
if settings.cors_origin_list:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )


@app.exception_handler(IntegrityError)
def integrity_error(_: Request, exc: IntegrityError):
    log.warning("Integrity error: %s", exc.orig)
    return JSONResponse(status_code=409, content={"detail": "That change conflicts with existing data. Refresh and try again."})


@app.exception_handler(RequestValidationError)
def validation_error(_: Request, exc: RequestValidationError):
    errors = []
    for e in exc.errors():
        loc = [str(p) for p in e.get("loc", []) if p not in ("body", "query", "path")]
        errors.append({"field": ".".join(loc), "message": e.get("msg", "Invalid value").removeprefix("Value error, ")})
    first = errors[0] if errors else {"field": "", "message": "Invalid request"}
    detail = f"{first['field']}: {first['message']}" if first["field"] else first["message"]
    return JSONResponse(status_code=422, content={"detail": detail, "errors": errors})


api = APIRouter(prefix="/api")
for r in (auth.router, profile.router, foods.router, recipes.router, plans.router, day.router, logs.router, progress.router):
    api.include_router(r)


@api.get("/health")
def health(db: DB):
    db.execute(text("select 1"))
    return {"ok": True}


@api.get("/meta")
def meta(_: CurrentUser, db: DB):
    return {
        "mass_units": {k: float(v) for k, v in MASS_UNITS.items()},
        "volume_units_ml": {k: float(v) for k, v in VOLUME_UNITS_ML.items()},
        "nutrients": [{"code": n.code, "name": n.name, "unit": n.unit} for n in db.scalars(select(NutrientDef).order_by(NutrientDef.position))],
        "sources": [
            {"key": s.key, "name": s.name, "citation": s.citation, "url": s.url, "notes": s.notes} for s in db.scalars(select(FoodSource).order_by(FoodSource.id))
        ],
    }


app.include_router(api)

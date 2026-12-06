from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError

from app.api import auth, categories, data, days, foods, household, logs, plans, profile, progress, recipes
from app.core.config import get_settings
from app.core.errors import DomainError

settings = get_settings()
app = FastAPI(title="NutriLoop API", version="1.0.0", description="Nutrition that adapts to you.")
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origin_list, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"], expose_headers=["Content-Disposition"])


@app.exception_handler(DomainError)
async def domain_error(_: Request, exc: DomainError):
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.message, "code": exc.code})


@app.exception_handler(IntegrityError)
async def integrity_error(_: Request, exc: IntegrityError):
    return JSONResponse(status_code=409, content={"detail": "This change conflicts with existing data.", "code": "integrity_error"})


for r in (auth, profile, categories, foods, recipes, plans, days, logs, progress, household, data):
    app.include_router(r.router, prefix="/api/v1")


@app.get("/api/health")
def health():
    return {"status": "ok"}

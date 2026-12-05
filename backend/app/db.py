from collections.abc import Iterator

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.config import get_settings


def make_engine(url: str | None = None, pool_mode: str | None = None) -> Engine:
    settings = get_settings()
    url = url or settings.database_url
    pool_mode = pool_mode or settings.database_pool_mode
    connect_args: dict = {}
    if pool_mode == "transaction":
        # Supabase transaction pooler (pgbouncer-style) does not support prepared statements.
        connect_args["prepare_threshold"] = None
    return create_engine(url, pool_pre_ping=True, pool_size=5, max_overflow=10, connect_args=connect_args)


engine = make_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

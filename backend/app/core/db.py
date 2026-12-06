from collections.abc import Iterator

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings


class Base(DeclarativeBase):
    pass


def make_engine(url: str | None = None):
    settings = get_settings()
    return create_engine(
        url or settings.database_url,
        echo=settings.sql_echo,
        pool_pre_ping=True,
        # prepare_threshold=None keeps Supabase's transaction pooler (pgbouncer) happy
        connect_args={"prepare_threshold": None},
    )


engine = make_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

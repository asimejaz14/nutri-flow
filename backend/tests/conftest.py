"""Test harness: real Postgres, schema via Alembic, seeded once; each test runs in a rolled-back transaction."""

import os
from collections.abc import Iterator

import pytest
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session, sessionmaker

from alembic import command
from app.config import get_settings
from app.db import get_db
from app.main import app
from app.seed.seeder import seed_database

TEST_URL = os.environ.get("TEST_DATABASE_URL") or get_settings().test_database_url


@pytest.fixture(scope="session")
def engine():
    eng = create_engine(TEST_URL)
    with eng.begin() as conn:
        conn.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public;"))
    cfg = Config(os.path.join(os.path.dirname(__file__), "..", "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(os.path.dirname(__file__), "..", "alembic"))
    cfg.attributes["database_url"] = TEST_URL
    command.upgrade(cfg, "head")
    with Session(eng) as s:
        seed_database(s)
        s.commit()
    yield eng
    eng.dispose()


@pytest.fixture()
def db(engine) -> Iterator[Session]:
    conn = engine.connect()
    outer = conn.begin()
    session = sessionmaker(bind=conn, join_transaction_mode="create_savepoint", autoflush=False, expire_on_commit=False)()
    try:
        yield session
    finally:
        session.close()
        outer.rollback()
        conn.close()


@pytest.fixture()
def client(db) -> Iterator[TestClient]:
    app.dependency_overrides[get_db] = lambda: db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


@pytest.fixture()
def user_client(client) -> TestClient:
    r = client.post("/api/auth/register", json={"email": "tester@example.com", "password": "Str0ngPassw0rd", "name": "Test", "timezone": "Asia/Karachi"})
    assert r.status_code == 200, r.text
    return client


def food_id(db: Session, seed_key: str) -> int:
    return db.execute(text("select id from food where seed_key = :k"), {"k": seed_key}).scalar_one()

import os
import uuid

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import sessionmaker

from app.core.db import get_db, make_engine

TEST_DB_URL = os.environ.get("TEST_DATABASE_URL", "postgresql+psycopg://nutriloop:nutriloop@localhost:5433/nutriloop_test")
ROOT = os.path.dirname(os.path.dirname(__file__))


@pytest.fixture(scope="session")
def engine():
    eng = make_engine(TEST_DB_URL)
    with eng.begin() as c:
        c.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public;"))
    cfg = Config(os.path.join(ROOT, "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(ROOT, "alembic"))
    cfg.attributes["database_url"] = TEST_DB_URL
    command.upgrade(cfg, "head")
    from app.seed.loader import seed

    Session = sessionmaker(bind=eng, expire_on_commit=False)
    with Session() as s:
        rep = seed(s)
        assert not rep.errors, rep.errors
        s.commit()
    yield eng
    eng.dispose()


@pytest.fixture(scope="session")
def SessionT(engine):
    return sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


@pytest.fixture()
def db(SessionT):
    s = SessionT()
    yield s
    s.close()


@pytest.fixture(scope="session")
def app(SessionT):
    from app.main import app as fastapi_app

    def _get_db():
        s = SessionT()
        try:
            yield s
        finally:
            s.close()

    fastapi_app.dependency_overrides[get_db] = _get_db
    return fastapi_app


@pytest.fixture()
def client(app):
    c = TestClient(app)
    email = f"u{uuid.uuid4().hex[:10]}@example.com"
    r = c.post("/api/v1/auth/register", json={"email": email, "password": "password123", "display_name": "Test"})
    assert r.status_code == 201, r.text
    c.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    c.email = email
    return c


def food_id(client, query: str) -> int:
    r = client.get("/api/v1/foods", params={"q": query, "limit": 5})
    assert r.status_code == 200 and r.json()["items"], f"no food for {query}"
    return r.json()["items"][0]["id"]

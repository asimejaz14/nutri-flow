from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5432/nutriloop"
    database_pool_mode: str = "session"  # "session" | "transaction" (Supabase pooler :6543)
    test_database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5432/nutriloop_test"

    jwt_secret: str = "dev-insecure-secret-change-me"
    jwt_algorithm: str = "HS256"
    jwt_expire_days: int = 30
    cookie_name: str = "nutriloop_session"
    cookie_secure: bool = False

    cors_origins: str = "http://localhost:3000"
    allow_registration: bool = True

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()

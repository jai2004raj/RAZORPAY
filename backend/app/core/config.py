"""Application configuration loaded from environment variables."""

from functools import lru_cache
import os
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BACKEND_DIR.parent
IS_SERVERLESS = bool(os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"))
DEFAULT_SQLITE_PATH = (
    "/tmp/recoverai.db"
    if IS_SERVERLESS
    else (BACKEND_DIR / "recoverai.db").as_posix()
)


class Settings(BaseSettings):
    """Typed application configuration with safe local defaults."""

    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "RevivePay"
    APP_ENV: str = "development"
    DEBUG: bool = True
    SECRET_KEY: str = "dev-only-change-in-production"

    DATABASE_URL: str = f"sqlite:///{DEFAULT_SQLITE_PATH}"
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    DEFAULT_MAX_RETRIES: int = 3
    RETRY_COOLDOWN_MINUTES: int = 15
    RATE_LIMIT_PER_MINUTE: int = 60
    SIMULATED_PAYMENT_MODE: bool = True

    LLM_PROVIDER: str = "none"
    LLM_API_KEY: str = ""
    LLM_MODEL: str = ""

    RAZORPAY_TEST_KEY_ID: str = ""
    RAZORPAY_TEST_KEY_SECRET: str = ""

    @property
    def cors_origins_list(self) -> List[str]:
        return [origin.strip().rstrip("/") for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

    @property
    def llm_enabled(self) -> bool:
        return bool(self.LLM_API_KEY.strip() and self.LLM_PROVIDER.lower() not in ("", "none"))


@lru_cache
def get_settings() -> Settings:
    return Settings()

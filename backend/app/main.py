"""RevivePay FastAPI application entrypoint."""

from contextlib import asynccontextmanager
from threading import Lock

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes import router as api_router
from app.core.config import get_settings
from app.core.logging_config import logger
from app.database.seed import init_db_schema, seed_demo_data
from app.database.session import SessionLocal

_INIT_LOCK = Lock()
_INITIALIZED = False


def ensure_app_initialized() -> None:
    """Idempotently initialize schema and seed data (supports both Uvicorn and Vercel serverless)."""
    global _INITIALIZED
    if _INITIALIZED:
        return
    with _INIT_LOCK:
        if _INITIALIZED:
            return
        logger.info("Initializing RevivePay database schema and seed data...")
        init_db_schema()
        db = SessionLocal()
        try:
            seed_demo_data(db)
        finally:
            db.close()
        _INITIALIZED = True


@asynccontextmanager
async def lifespan(_: FastAPI):
    ensure_app_initialized()
    yield
    logger.info("Shutting down RevivePay backend.")


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="RevivePay API",
        description="Agentic AI-Powered Intelligent Payment Recovery & Revenue Optimisation System",
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def ensure_initialized_middleware(request: Request, call_next):
        ensure_app_initialized()
        return await call_next(request)

    @app.exception_handler(Exception)
    async def safe_global_exception_handler(_: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled exception: %s", type(exc).__name__)
        return JSONResponse(
            status_code=500,
            content={"detail": "An internal server error occurred. Check audit logs for details."},
        )

    @app.get("/")
    def root_status():
        return {
            "status": "ok",
            "service": "RevivePay API",
            "health": "/api/v1/health",
            "docs": "/docs",
        }

    app.include_router(api_router)
    return app


app = create_app()

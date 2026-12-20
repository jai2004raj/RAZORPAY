"""RecoverAI FastAPI application entrypoint."""

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes import router as api_router
from app.core.config import get_settings
from app.core.logging_config import logger
from app.database.seed import init_db_schema, seed_demo_data
from app.database.session import SessionLocal


@asynccontextmanager
async def lifespan(_: FastAPI):
    logger.info("Initializing RecoverAI database schema and seed data...")
    init_db_schema()
    db = SessionLocal()
    try:
        seed_demo_data(db)
    finally:
        db.close()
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

    @app.exception_handler(Exception)
    async def safe_global_exception_handler(_: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled exception: %s", type(exc).__name__)
        return JSONResponse(
            status_code=500,
            content={"detail": "An internal server error occurred. Check audit logs for details."},
        )

    app.include_router(api_router)
    return app


app = create_app()

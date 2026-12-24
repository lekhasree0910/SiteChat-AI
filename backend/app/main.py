"""FastAPI application entry point for SiteChat AI."""

from __future__ import annotations

import logging
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.db.mongo import close_mongo_connection, connect_to_mongo
from app.routes import chat, health, sites
from app.utils.logging import configure_logging

settings = get_settings()
configure_logging(settings.log_level)
logger = logging.getLogger("sitechat.api")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    logger.info("Starting SiteChat AI API (%s mode)...", settings.app_env)
    await connect_to_mongo()
    yield
    await close_mongo_connection()
    logger.info("SiteChat AI API shut down cleanly.")


app = FastAPI(
    title="SiteChat AI API",
    description=(
        "Full-stack RAG platform to scrape websites, embed chunks in MongoDB Atlas Vector Search, "
        "and chat with clickable citations via SSE streaming."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def log_requests(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    elapsed_ms = (time.perf_counter() - start) * 1000.0
    logger.info(
        "%s %s -> %d (%.1f ms)",
        request.method,
        request.url.path,
        response.status_code,
        elapsed_ms,
    )
    return response


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=500,
        content={
            "detail": "An unexpected server error occurred. Check backend logs for details.",
            "code": "INTERNAL_ERROR",
        },
    )


app.include_router(health.router)
app.include_router(sites.router)
app.include_router(chat.router)


@app.get("/", tags=["root"])
async def root() -> dict[str, str]:
    return {
        "name": "SiteChat AI API",
        "status": "running",
        "docs": "/docs",
    }

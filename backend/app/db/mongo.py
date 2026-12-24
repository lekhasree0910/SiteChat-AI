"""Async MongoDB connection manager using Motor."""

from __future__ import annotations

import logging
from typing import Optional

from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorCollection, AsyncIOMotorDatabase
from pymongo import ASCENDING, DESCENDING, IndexModel

from app.config import get_settings

logger = logging.getLogger(__name__)

_client: Optional[AsyncIOMotorClient] = None
_db: Optional[AsyncIOMotorDatabase] = None


async def connect_to_mongo() -> AsyncIOMotorDatabase:
    """Initialize global Motor client and verify connectivity."""
    global _client, _db
    settings = get_settings()

    if _client is not None and _db is not None:
        return _db

    logger.info("Connecting to MongoDB database '%s'...", settings.mongodb_db_name)
    _client = AsyncIOMotorClient(
        settings.mongodb_uri,
        serverSelectionTimeoutMS=8000,
        connectTimeoutMS=8000,
        uuidRepresentation="standard",
    )
    _db = _client[settings.mongodb_db_name]

    try:
        await _client.admin.command("ping")
        logger.info("Successfully connected to MongoDB.")
        await ensure_standard_indexes(_db)
    except Exception as exc:
        logger.warning(
            "MongoDB ping failed during startup (check MONGODB_URI): %s", exc
        )

    return _db


async def close_mongo_connection() -> None:
    """Cleanly close the MongoDB connection pool."""
    global _client, _db
    if _client is not None:
        _client.close()
        _client = None
        _db = None
        logger.info("MongoDB connection closed.")


def get_database() -> AsyncIOMotorDatabase:
    if _db is None:
        raise RuntimeError("Database is not initialized. Call connect_to_mongo() first.")
    return _db


def sites_collection() -> AsyncIOMotorCollection:
    return get_database()["sites"]


def chunks_collection() -> AsyncIOMotorCollection:
    return get_database()["chunks"]


def conversations_collection() -> AsyncIOMotorCollection:
    return get_database()["conversations"]


async def ping_mongo() -> bool:
    if _client is None:
        return False
    try:
        await _client.admin.command("ping")
        return True
    except Exception:
        return False


async def ensure_standard_indexes(db: AsyncIOMotorDatabase) -> None:
    """Create standard B-tree indexes for sites, chunks, and conversations."""
    try:
        await db["sites"].create_indexes(
            [
                IndexModel([("url", ASCENDING)], unique=True, name="idx_sites_url_unique"),
                IndexModel([("domain", ASCENDING)], name="idx_sites_domain"),
                IndexModel([("updated_at", DESCENDING)], name="idx_sites_updated_desc"),
            ]
        )
        await db["chunks"].create_indexes(
            [
                IndexModel(
                    [("site_id", ASCENDING), ("chunk_index", ASCENDING)],
                    name="idx_chunks_site_chunk",
                ),
                IndexModel(
                    [("site_id", ASCENDING), ("source_url", ASCENDING)],
                    name="idx_chunks_site_url",
                ),
                IndexModel(
                    [("site_id", ASCENDING), ("content_hash", ASCENDING)],
                    name="idx_chunks_site_hash",
                ),
            ]
        )
        await db["conversations"].create_indexes(
            [
                IndexModel(
                    [("session_id", ASCENDING)],
                    unique=True,
                    name="idx_conversations_session_unique",
                ),
                IndexModel(
                    [("site_id", ASCENDING), ("updated_at", DESCENDING)],
                    name="idx_conversations_site_updated",
                ),
            ]
        )
        logger.info("Standard MongoDB indexes verified.")
    except Exception as exc:
        logger.warning("Could not ensure standard MongoDB indexes: %s", exc)

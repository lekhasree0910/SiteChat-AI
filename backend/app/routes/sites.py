"""Website management, indexing triggers, and live progress SSE routes."""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timezone
from typing import Any

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from pymongo.errors import DuplicateKeyError

from app.config import get_settings
from app.db.mongo import chunks_collection, conversations_collection, sites_collection
from app.models.schemas import (
    CrawlProgressSnapshot,
    SiteCreateRequest,
    SiteListResponse,
    SiteReindexRequest,
    SiteResponse,
)
from app.services.indexer import _compute_percent, broadcaster, schedule_indexing
from app.services.llm_provider import is_api_key_configured
from app.utils.security import UnsafeURLError, validate_url_for_ssrf
from app.utils.text_hash import extract_domain, normalize_url

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/sites", tags=["sites"])


def _doc_to_site_response(doc: dict[str, Any]) -> SiteResponse:
    now = datetime.now(timezone.utc)
    return SiteResponse(
        id=str(doc["_id"]),
        url=str(doc["url"]),
        domain=str(doc.get("domain", "")),
        title=str(doc.get("title") or doc.get("domain") or doc["url"]),
        description=str(doc.get("description", "")),
        status=doc.get("status", "pending"),
        mode=doc.get("mode", "crawl"),
        max_pages=int(doc.get("max_pages", 15)),
        max_depth=int(doc.get("max_depth", 2)),
        page_count=int(doc.get("page_count", 0)),
        total_chunks=int(doc.get("total_chunks", 0)),
        pages_discovered=int(doc.get("pages_discovered", 0)),
        pages_scraped=int(doc.get("pages_scraped", 0)),
        chunks_created=int(doc.get("chunks_created", 0)),
        chunks_embedded=int(doc.get("chunks_embedded", 0)),
        progress_message=str(doc.get("progress_message", "")),
        current_url=doc.get("current_url"),
        error_message=doc.get("error_message"),
        starter_questions=list(doc.get("starter_questions", [])),
        created_at=doc.get("created_at") or now,
        updated_at=doc.get("updated_at") or now,
        last_indexed_at=doc.get("last_indexed_at"),
    )


def _format_sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


def _parse_object_id(site_id: str) -> ObjectId:
    if not ObjectId.is_valid(site_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid site identifier.",
        )
    return ObjectId(site_id)


@router.post("", response_model=SiteResponse, status_code=status.HTTP_201_CREATED)
async def create_site(payload: SiteCreateRequest) -> SiteResponse:
    settings = get_settings()

    if not is_api_key_configured(settings):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                f"API key for provider '{settings.embedding_provider}' is not configured. "
                "Please set it in your .env file and restart the backend."
            ),
        )

    try:
        validated_url = validate_url_for_ssrf(
            payload.url, allow_local=settings.ssrf_allow_local
        )
    except UnsafeURLError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    normalized = normalize_url(validated_url)
    domain = extract_domain(normalized)
    max_pages = 1 if payload.mode == "single" else payload.max_pages
    max_depth = 0 if payload.mode == "single" else payload.max_depth

    col = sites_collection()
    existing = await col.find_one({"url": normalized})
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This website URL is already in your library. Use Re-index to refresh it.",
        )

    now = datetime.now(timezone.utc)
    doc = {
        "url": normalized,
        "domain": domain,
        "title": domain,
        "description": "",
        "status": "pending",
        "mode": payload.mode,
        "max_pages": max_pages,
        "max_depth": max_depth,
        "page_count": 0,
        "total_chunks": 0,
        "pages_discovered": 0,
        "pages_scraped": 0,
        "chunks_created": 0,
        "chunks_embedded": 0,
        "progress_message": "Queued for indexing...",
        "current_url": normalized,
        "error_message": None,
        "starter_questions": [],
        "created_at": now,
        "updated_at": now,
        "last_indexed_at": None,
    }

    try:
        result = await col.insert_one(doc)
    except DuplicateKeyError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This website URL is already in your library.",
        ) from exc

    doc["_id"] = result.inserted_id
    site_id = str(result.inserted_id)
    schedule_indexing(site_id)

    return _doc_to_site_response(doc)


@router.get("", response_model=SiteListResponse)
async def list_sites() -> SiteListResponse:
    cursor = sites_collection().find({}).sort("updated_at", -1)
    docs = await cursor.to_list(length=200)
    sites = [_doc_to_site_response(d) for d in docs]
    return SiteListResponse(sites=sites, total=len(sites))


@router.get("/{site_id}", response_model=SiteResponse)
async def get_site(site_id: str) -> SiteResponse:
    oid = _parse_object_id(site_id)
    doc = await sites_collection().find_one({"_id": oid})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Website not found.")
    return _doc_to_site_response(doc)


@router.post("/{site_id}/reindex", response_model=SiteResponse)
async def reindex_site(
    site_id: str,
    payload: SiteReindexRequest | None = None,
) -> SiteResponse:
    settings = get_settings()
    if not is_api_key_configured(settings):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                f"API key for provider '{settings.embedding_provider}' is not configured. "
                "Please set it in your .env file and restart the backend."
            ),
        )

    oid = _parse_object_id(site_id)
    col = sites_collection()
    doc = await col.find_one({"_id": oid})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Website not found.")

    try:
        validate_url_for_ssrf(str(doc["url"]), allow_local=settings.ssrf_allow_local)
    except UnsafeURLError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    mode = payload.mode if (payload and payload.mode is not None) else doc.get("mode", "crawl")
    max_pages = (
        payload.max_pages
        if (payload and payload.max_pages is not None)
        else int(doc.get("max_pages", 15))
    )
    max_depth = (
        payload.max_depth
        if (payload and payload.max_depth is not None)
        else int(doc.get("max_depth", 2))
    )
    if mode == "single":
        max_pages = 1
        max_depth = 0

    now = datetime.now(timezone.utc)
    await col.update_one(
        {"_id": oid},
        {
            "$set": {
                "status": "pending",
                "mode": mode,
                "max_pages": max_pages,
                "max_depth": max_depth,
                "pages_discovered": 0,
                "pages_scraped": 0,
                "chunks_created": 0,
                "chunks_embedded": 0,
                "progress_message": "Queued for re-indexing...",
                "current_url": doc["url"],
                "error_message": None,
                "updated_at": now,
            }
        },
    )

    schedule_indexing(site_id)
    updated = await col.find_one({"_id": oid})
    assert updated is not None
    return _doc_to_site_response(updated)


@router.get("/{site_id}/progress")
async def stream_site_progress(site_id: str, request: Request) -> StreamingResponse:
    """SSE endpoint broadcasting real-time indexing progress for a site."""
    oid = _parse_object_id(site_id)
    doc = await sites_collection().find_one({"_id": oid})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Website not found.")

    async def event_generator():
        queue = broadcaster.subscribe(site_id)
        try:
            # Emit current persisted snapshot immediately on connection
            phase = doc.get("status", "pending")
            max_pages = int(doc.get("max_pages", 15))
            initial = CrawlProgressSnapshot(
                phase=phase,
                progress_message=str(doc.get("progress_message", "")),
                current_url=doc.get("current_url"),
                pages_discovered=int(doc.get("pages_discovered", 0)),
                pages_scraped=int(doc.get("pages_scraped", 0)),
                chunks_created=int(doc.get("chunks_created", 0)),
                chunks_embedded=int(doc.get("chunks_embedded", 0)),
                error_message=doc.get("error_message"),
                percent=_compute_percent(
                    phase,
                    int(doc.get("pages_discovered", 0)),
                    int(doc.get("pages_scraped", 0)),
                    int(doc.get("chunks_created", 0)),
                    int(doc.get("chunks_embedded", 0)),
                    max_pages,
                ),
            )
            yield _format_sse("progress", initial.model_dump(mode="json"))

            if phase in ("ready", "failed") and not broadcaster.is_running(site_id):
                return

            while True:
                if await request.is_disconnected():
                    break
                try:
                    payload = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield _format_sse("progress", payload)
                    if payload.get("phase") in ("ready", "failed"):
                        break
                except asyncio.TimeoutError:
                    # Keep-alive heartbeat comment for proxies/browsers
                    yield ": ping\n\n"
        finally:
            broadcaster.unsubscribe(site_id, queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.delete("/{site_id}", status_code=status.HTTP_200_OK)
async def delete_site(site_id: str) -> dict[str, Any]:
    """Cascading delete of a website, all its chunks, and all its conversations."""
    oid = _parse_object_id(site_id)
    doc = await sites_collection().find_one({"_id": oid})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Website not found.")

    broadcaster.cancel_task(site_id)

    chunks_res = await chunks_collection().delete_many({"site_id": site_id})
    convos_res = await conversations_collection().delete_many({"site_id": site_id})
    await sites_collection().delete_one({"_id": oid})

    logger.info(
        "Deleted site_id=%s (%s): %d chunks, %d conversations removed.",
        site_id,
        doc.get("domain"),
        chunks_res.deleted_count,
        convos_res.deleted_count,
    )

    return {
        "deleted": True,
        "site_id": site_id,
        "deleted_chunks": chunks_res.deleted_count,
        "deleted_conversations": convos_res.deleted_count,
    }

"""Background indexing orchestrator with live SSE progress broadcasting."""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timezone
from typing import Any

from bson import ObjectId

from app.config import get_settings
from app.db.mongo import chunks_collection, sites_collection
from app.models.schemas import CrawlProgressSnapshot, SiteStatus
from app.services.chunker import split_markdown_into_chunks
from app.services.llm_provider import (
    AIProviderError,
    batch_embed_documents,
    get_embedding_provider,
    get_llm_provider,
)
from app.services.scraper import SiteScraper
from app.utils.text_hash import extract_domain

logger = logging.getLogger(__name__)


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _compute_percent(
    phase: SiteStatus,
    pages_discovered: int,
    pages_scraped: int,
    chunks_created: int,
    chunks_embedded: int,
    max_pages: int,
) -> float:
    if phase == "ready":
        return 100.0
    if phase == "failed":
        return 0.0
    if phase == "pending":
        return 5.0
    if phase == "crawling":
        denom = max(1, min(pages_discovered, max_pages))
        return round(8.0 + (min(pages_scraped / denom, 1.0) * 42.0), 1)
    if phase == "chunking":
        return 55.0
    if phase == "embedding":
        denom = max(1, chunks_created)
        return round(60.0 + (min(chunks_embedded / denom, 1.0) * 35.0), 1)
    return 0.0


class ProgressBroadcaster:
    """In-memory pub/sub broadcasting live indexing progress events to SSE clients."""

    def __init__(self) -> None:
        self._subscribers: dict[str, set[asyncio.Queue[dict[str, Any]]]] = {}
        self._active_tasks: dict[str, asyncio.Task[None]] = {}

    def subscribe(self, site_id: str) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=100)
        self._subscribers.setdefault(site_id, set()).add(queue)
        return queue

    def unsubscribe(self, site_id: str, queue: asyncio.Queue[dict[str, Any]]) -> None:
        subs = self._subscribers.get(site_id)
        if subs:
            subs.discard(queue)
            if not subs:
                self._subscribers.pop(site_id, None)

    async def publish(self, site_id: str, snapshot: CrawlProgressSnapshot) -> None:
        payload = snapshot.model_dump(mode="json")
        for queue in list(self._subscribers.get(site_id, ())):
            if queue.full():
                try:
                    queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                queue.put_nowait(payload)
            except asyncio.QueueFull:
                pass

    def register_task(self, site_id: str, task: asyncio.Task[None]) -> None:
        old = self._active_tasks.get(site_id)
        if old and not old.done():
            old.cancel()
        self._active_tasks[site_id] = task

    def cancel_task(self, site_id: str) -> None:
        task = self._active_tasks.pop(site_id, None)
        if task and not task.done():
            task.cancel()

    def is_running(self, site_id: str) -> bool:
        task = self._active_tasks.get(site_id)
        return task is not None and not task.done()


broadcaster = ProgressBroadcaster()


async def _update_site_progress(
    site_id: str,
    *,
    phase: SiteStatus,
    progress_message: str,
    max_pages: int,
    current_url: str | None = None,
    pages_discovered: int = 0,
    pages_scraped: int = 0,
    chunks_created: int = 0,
    chunks_embedded: int = 0,
    error_message: str | None = None,
    extra_fields: dict[str, Any] | None = None,
) -> None:
    update_doc: dict[str, Any] = {
        "status": phase,
        "progress_message": progress_message,
        "current_url": current_url,
        "pages_discovered": pages_discovered,
        "pages_scraped": pages_scraped,
        "chunks_created": chunks_created,
        "chunks_embedded": chunks_embedded,
        "error_message": error_message,
        "updated_at": _utc_now(),
    }
    if extra_fields:
        update_doc.update(extra_fields)

    await sites_collection().update_one(
        {"_id": ObjectId(site_id)},
        {"$set": update_doc},
    )

    snapshot = CrawlProgressSnapshot(
        phase=phase,
        progress_message=progress_message,
        current_url=current_url,
        pages_discovered=pages_discovered,
        pages_scraped=pages_scraped,
        chunks_created=chunks_created,
        chunks_embedded=chunks_embedded,
        error_message=error_message,
        percent=_compute_percent(
            phase,
            pages_discovered,
            pages_scraped,
            chunks_created,
            chunks_embedded,
            max_pages,
        ),
    )
    await broadcaster.publish(site_id, snapshot)


async def _generate_starter_questions(site_title: str, sample_text: str) -> list[str]:
    """Generate 3–4 relevant starter questions based on scraped content."""
    settings = get_settings()
    fallback = [
        f"What is {site_title} about?",
        "What are the main features or services offered?",
        "How can I get started or contact them?",
    ]
    if not sample_text.strip():
        return fallback

    try:
        llm = get_llm_provider(settings)
        prompt = (
            "Based on the website excerpt below, generate exactly 4 concise, useful "
            "starter questions a user might ask to explore this website. "
            "Return ONLY a valid JSON array of 4 short question strings (no markdown fences, no commentary).\n\n"
            f"Website title: {site_title}\n"
            f"Content excerpt:\n{sample_text[:3500]}"
        )
        raw = await llm.generate_text(
            prompt,
            system_prompt="You output strictly valid JSON arrays of concise user questions.",
            temperature=0.3,
            max_tokens=300,
        )
        cleaned = raw.strip()
        if cleaned.startswith("```"):
            cleaned = cleaned.split("\n", 1)[-1].rsplit("```", 1)[0].strip()
        parsed = json.loads(cleaned)
        if isinstance(parsed, list):
            questions = [str(q).strip() for q in parsed if str(q).strip()]
            if questions:
                return questions[:4]
    except Exception as exc:
        logger.debug("Starter question generation fell back to defaults: %s", exc)

    return fallback


async def run_indexing_pipeline(site_id: str) -> None:
    """Full end-to-end indexing pipeline: scrape -> chunk -> embed -> store -> starter questions."""
    settings = get_settings()
    sites_col = sites_collection()
    chunks_col = chunks_collection()

    doc = await sites_col.find_one({"_id": ObjectId(site_id)})
    if not doc:
        logger.warning("Indexing requested for missing site_id=%s", site_id)
        return

    url = str(doc["url"])
    mode = str(doc.get("mode", "crawl"))
    max_pages = int(doc.get("max_pages", 15))
    max_depth = int(doc.get("max_depth", 2))
    domain = str(doc.get("domain") or extract_domain(url))

    pages_discovered = 0
    pages_scraped = 0
    chunks_created = 0
    chunks_embedded = 0

    try:
        # Validate embedding provider up front so we fail fast on missing API keys
        embed_provider = get_embedding_provider(settings)

        await _update_site_progress(
            site_id,
            phase="crawling",
            progress_message=f"Starting {'single page scrape' if mode == 'single' else 'site crawl'} for {domain}...",
            max_pages=max_pages,
            current_url=url,
            pages_discovered=1,
        )

        scraper = SiteScraper(settings)

        async def _on_scrape_progress(current_url: str, discovered: int, scraped: int) -> None:
            nonlocal pages_discovered, pages_scraped
            pages_discovered = discovered
            pages_scraped = scraped
            await _update_site_progress(
                site_id,
                phase="crawling",
                progress_message=f"Scraped {scraped} page(s) ({discovered} discovered)...",
                max_pages=max_pages,
                current_url=current_url,
                pages_discovered=discovered,
                pages_scraped=scraped,
            )

        pages, stats = await scraper.crawl(
            url,
            mode=mode,
            max_pages=max_pages,
            max_depth=max_depth,
            on_progress=_on_scrape_progress,
        )

        pages_discovered = stats.pages_discovered
        pages_scraped = len(pages)

        if not pages:
            err_detail = stats.errors[0] if stats.errors else "No readable content could be extracted from the website."
            raise RuntimeError(err_detail)

        site_title = pages[0].title or domain
        site_description = pages[0].description or ""

        # Step 2: Smart chunking
        await _update_site_progress(
            site_id,
            phase="chunking",
            progress_message=f"Chunking content from {pages_scraped} page(s)...",
            max_pages=max_pages,
            pages_discovered=pages_discovered,
            pages_scraped=pages_scraped,
        )

        seen_hashes: set[str] = set()
        all_chunks = []
        chunk_idx = 0
        for page in pages:
            page_chunks = split_markdown_into_chunks(
                page.markdown,
                source_url=page.url,
                page_title=page.title,
                chunk_size=settings.chunk_size,
                chunk_overlap=settings.chunk_overlap,
                start_index=chunk_idx,
                seen_hashes=seen_hashes,
            )
            all_chunks.extend(page_chunks)
            chunk_idx += len(page_chunks)

        if not all_chunks:
            raise RuntimeError("Scraped pages did not contain enough text to create searchable chunks.")

        chunks_created = len(all_chunks)

        # Step 3: Batch embedding generation
        await _update_site_progress(
            site_id,
            phase="embedding",
            progress_message=f"Generating embeddings for {chunks_created} chunks...",
            max_pages=max_pages,
            pages_discovered=pages_discovered,
            pages_scraped=pages_scraped,
            chunks_created=chunks_created,
            chunks_embedded=0,
        )

        async def _on_embed_progress(done: int, total: int) -> None:
            nonlocal chunks_embedded
            chunks_embedded = done
            await _update_site_progress(
                site_id,
                phase="embedding",
                progress_message=f"Embedded {done} / {total} chunks...",
                max_pages=max_pages,
                pages_discovered=pages_discovered,
                pages_scraped=pages_scraped,
                chunks_created=total,
                chunks_embedded=done,
            )

        async def _on_embed_status(message: str) -> None:
            await _update_site_progress(
                site_id,
                phase="embedding",
                progress_message=message,
                max_pages=max_pages,
                pages_discovered=pages_discovered,
                pages_scraped=pages_scraped,
                chunks_created=chunks_created,
                chunks_embedded=chunks_embedded,
            )

        texts_to_embed = [f"{c.page_title}\n\n{c.content}" for c in all_chunks]
        embeddings = await batch_embed_documents(
            embed_provider,
            texts_to_embed,
            batch_size=settings.embedding_batch_size,
            on_batch_complete=_on_embed_progress,
            on_status_message=_on_embed_status,
        )

        if len(embeddings) != len(all_chunks):
            raise RuntimeError("Embedding count mismatch during indexing.")

        # Step 4: Replace chunks in MongoDB (only after full success so re-index is safe!)
        now = _utc_now()
        chunk_docs = [
            {
                "site_id": site_id,
                "source_url": chunk.source_url,
                "page_title": chunk.page_title,
                "content": chunk.content,
                "chunk_index": chunk.chunk_index,
                "content_hash": chunk.content_hash,
                "embedding": embedding,
                "token_count": chunk.token_count,
                "created_at": now,
            }
            for chunk, embedding in zip(all_chunks, embeddings)
        ]

        await chunks_col.delete_many({"site_id": site_id})
        if chunk_docs:
            await chunks_col.insert_many(chunk_docs)

        # Step 5: Generate starter questions
        sample_excerpt = "\n\n".join(c.content for c in all_chunks[:5])
        starter_questions = await _generate_starter_questions(site_title, sample_excerpt)

        await _update_site_progress(
            site_id,
            phase="ready",
            progress_message=f"Ready! Indexed {pages_scraped} page(s) and {chunks_created} chunks.",
            max_pages=max_pages,
            current_url=None,
            pages_discovered=pages_discovered,
            pages_scraped=pages_scraped,
            chunks_created=chunks_created,
            chunks_embedded=chunks_created,
            error_message=None,
            extra_fields={
                "title": site_title,
                "description": site_description,
                "page_count": pages_scraped,
                "total_chunks": chunks_created,
                "starter_questions": starter_questions,
                "last_indexed_at": now,
            },
        )
        logger.info(
            "Indexing complete for site_id=%s (%s): %d pages, %d chunks.",
            site_id,
            domain,
            pages_scraped,
            chunks_created,
        )

    except asyncio.CancelledError:
        logger.info("Indexing task cancelled for site_id=%s", site_id)
        raise
    except Exception as exc:
        err_msg = str(exc)
        if not isinstance(exc, AIProviderError) and len(err_msg) > 400:
            err_msg = err_msg[:400] + "..."
        logger.error("Indexing failed for site_id=%s: %s", site_id, err_msg)
        try:
            await _update_site_progress(
                site_id,
                phase="failed",
                progress_message="Indexing failed",
                max_pages=max_pages,
                pages_discovered=pages_discovered,
                pages_scraped=pages_scraped,
                chunks_created=chunks_created,
                chunks_embedded=chunks_embedded,
                error_message=err_msg,
            )
        except Exception:
            pass


def schedule_indexing(site_id: str) -> None:
    task = asyncio.create_task(run_indexing_pipeline(site_id), name=f"index-{site_id}")
    broadcaster.register_task(site_id, task)

"""Hybrid RAG Q&A Engine with query rewriting, strict grounding, citations, and SSE streaming."""

from __future__ import annotations

import logging
import uuid
from collections.abc import AsyncIterator
from datetime import datetime, timezone
from typing import Any

from bson import ObjectId

from app.config import get_settings
from app.db.mongo import conversations_collection, sites_collection
from app.db.vector_search import VectorIndexError, hybrid_vector_search
from app.models.schemas import SourceCitation
from app.services.llm_provider import (
    AIProviderError,
    BaseLLMProvider,
    get_embedding_provider,
    get_llm_provider,
)

logger = logging.getLogger(__name__)

_SYSTEM_PROMPT = """You are SiteChat AI, a helpful and strictly grounded website assistant for "{site_title}" ({site_url}).

Answer the user's question using ONLY the retrieved website excerpts provided inside <context> tags below.

Rules:
1. Grounding & Honesty: Only state facts explicitly supported by the context. If the answer cannot be found in the context, clearly say: "I couldn't find information about that on {site_title}." Do not invent features, prices, dates, or URLs.
2. Inline Citations: Cite your sources inline immediately after the relevant statement using clickable Markdown links in the exact format `[[N]](URL)` matching the numbered excerpts (for example: `[[1]](https://example.com/pricing)`).
3. Formatting: Use clean Markdown — concise paragraphs, bullet lists, tables, or code blocks when appropriate.
4. Tone: Direct, clear, professional, and helpful. Never mention "the provided context" awkwardly; speak naturally as an expert guide to the website."""

_REWRITE_SYSTEM_PROMPT = """You rewrite follow-up questions into standalone search queries for a website RAG retriever.
Rules:
- Keep the query concise and focused on the core subject and intent.
- Resolve pronouns like "it", "its", "they", "that plan", "this feature" using the recent chat history.
- If the question is already standalone, return it unchanged.
- Output ONLY the rewritten query text, with no quotes, labels, or explanations."""

_NO_CONTEXT_REPLY = (
    "I couldn't find relevant information about that in the indexed content of **{site_title}**.\n\n"
    "Try rephrasing your question, asking about a topic covered on the website, or re-indexing the site "
    "with a higher `max_pages` / `max_depth` limit if the information lives on a deeper page."
)


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _build_conversation_title(first_message: str) -> str:
    cleaned = " ".join(first_message.strip().split())
    if len(cleaned) <= 60:
        return cleaned
    return cleaned[:57].rstrip() + "..."


async def _rewrite_query_with_history(
    llm: BaseLLMProvider,
    question: str,
    history: list[dict[str, Any]],
) -> str:
    """Rewrite follow-up questions into standalone retrieval queries."""
    if not history:
        return question

    recent = history[-6:]
    transcript = "\n".join(
        f"{'User' if m['role'] == 'user' else 'Assistant'}: {str(m['content'])[:400]}"
        for m in recent
    )
    prompt = (
        f"Recent conversation:\n{transcript}\n\n"
        f"Follow-up question: {question}\n\n"
        "Standalone search query:"
    )
    try:
        rewritten = await llm.generate_text(
            prompt,
            system_prompt=_REWRITE_SYSTEM_PROMPT,
            temperature=0.0,
            max_tokens=120,
        )
        rewritten = rewritten.strip().strip('"').strip("'")
        if rewritten and len(rewritten) <= 400:
            logger.debug("Rewrote query '%s' -> '%s'", question, rewritten)
            return rewritten
    except Exception as exc:
        logger.debug("Query rewrite skipped due to error: %s", exc)
    return question


def _format_context_block(chunks: list[dict[str, Any]]) -> tuple[str, list[SourceCitation]]:
    blocks: list[str] = []
    sources: list[SourceCitation] = []

    for idx, doc in enumerate(chunks, start=1):
        url = str(doc.get("source_url", ""))
        title = str(doc.get("page_title", "") or url)
        content = str(doc.get("content", "")).strip()
        chunk_index = int(doc.get("chunk_index", 0))
        score = float(doc.get("score", 0.0))

        snippet = " ".join(content.split())
        if len(snippet) > 260:
            snippet = snippet[:257].rstrip() + "..."

        blocks.append(f"[{idx}] Title: {title}\nURL: {url}\nExcerpt:\n{content}")
        sources.append(
            SourceCitation(
                index=idx,
                source_url=url,
                page_title=title,
                chunk_index=chunk_index,
                score=round(score, 4),
                snippet=snippet,
            )
        )

    return "\n\n---\n\n".join(blocks), sources


async def _load_or_create_conversation(
    site_id: str,
    session_id: str | None,
    first_message: str,
) -> tuple[str, list[dict[str, Any]]]:
    col = conversations_collection()
    if session_id:
        existing = await col.find_one({"session_id": session_id, "site_id": site_id})
        if existing:
            return session_id, list(existing.get("messages", []))

    new_session_id = session_id or uuid.uuid4().hex
    now = _utc_now()
    await col.insert_one(
        {
            "site_id": site_id,
            "session_id": new_session_id,
            "title": _build_conversation_title(first_message),
            "messages": [],
            "created_at": now,
            "updated_at": now,
        }
    )
    return new_session_id, []


async def _persist_turn(
    session_id: str,
    user_message: str,
    assistant_message: str,
    sources: list[SourceCitation],
) -> None:
    now = _utc_now()
    user_doc = {
        "role": "user",
        "content": user_message,
        "sources": [],
        "timestamp": now,
    }
    assistant_doc = {
        "role": "assistant",
        "content": assistant_message,
        "sources": [s.model_dump() for s in sources],
        "timestamp": _utc_now(),
    }
    await conversations_collection().update_one(
        {"session_id": session_id},
        {
            "$push": {"messages": {"$each": [user_doc, assistant_doc]}},
            "$set": {"updated_at": _utc_now()},
        },
    )


async def stream_rag_response(
    *,
    site_id: str,
    message: str,
    session_id: str | None = None,
) -> AsyncIterator[dict[str, Any]]:
    """Yield typed SSE event dicts for a streaming RAG turn.

    Events emitted:
      - ``status``: progress label ("Understanding question...", "Searching...")
      - ``meta``: ``{session_id, rewritten_query}``
      - ``sources``: list of ``SourceCitation`` dicts
      - ``token``: ``{content: "..."}``
      - ``done``: ``{session_id, sources, content}``
      - ``error``: ``{detail, code}``
    """
    settings = get_settings()

    if not ObjectId.is_valid(site_id):
        yield {"event": "error", "data": {"detail": "Invalid site_id.", "code": "INVALID_SITE"}}
        return

    site = await sites_collection().find_one({"_id": ObjectId(site_id)})
    if not site:
        yield {"event": "error", "data": {"detail": "Website not found.", "code": "SITE_NOT_FOUND"}}
        return

    if site.get("status") != "ready":
        yield {
            "event": "error",
            "data": {
                "detail": "This website is not ready for chat yet. Please wait for indexing to finish.",
                "code": "SITE_NOT_READY",
            },
        }
        return

    site_title = str(site.get("title") or site.get("domain") or "this website")
    site_url = str(site.get("url", ""))

    active_session_id, history = await _load_or_create_conversation(site_id, session_id, message)

    try:
        llm = get_llm_provider(settings)
        embedder = get_embedding_provider(settings)
    except AIProviderError as exc:
        yield {"event": "error", "data": {"detail": str(exc), "code": "PROVIDER_ERROR"}}
        return

    # Step 1: Query rewriting for multi-turn follow-ups
    rewritten_query = message
    if history:
        yield {"event": "status", "data": {"label": "Understanding follow-up context..."}}
        rewritten_query = await _rewrite_query_with_history(llm, message, history)

    yield {
        "event": "meta",
        "data": {
            "session_id": active_session_id,
            "rewritten_query": rewritten_query,
        },
    }

    # Step 2: Embed query & run hybrid MongoDB Atlas $vectorSearch
    yield {"event": "status", "data": {"label": "Searching indexed pages..."}}
    try:
        query_vector = await embedder.embed_query(rewritten_query)
        retrieved_chunks = await hybrid_vector_search(
            site_id=site_id,
            query_embedding=query_vector,
            query_text=rewritten_query,
            top_k=settings.rag_top_k,
            score_threshold=settings.rag_score_threshold,
        )
    except VectorIndexError as exc:
        yield {"event": "error", "data": {"detail": str(exc), "code": "VECTOR_INDEX_MISSING"}}
        return
    except AIProviderError as exc:
        yield {"event": "error", "data": {"detail": str(exc), "code": "PROVIDER_ERROR"}}
        return
    except Exception as exc:
        logger.exception("Retrieval error for site_id=%s", site_id)
        yield {"event": "error", "data": {"detail": f"Search failed: {exc}", "code": "SEARCH_ERROR"}}
        return

    # Step 3: Refuse to hallucinate when nothing passes relevance threshold
    if not retrieved_chunks:
        fallback_answer = _NO_CONTEXT_REPLY.format(site_title=site_title)
        yield {"event": "sources", "data": {"sources": []}}
        yield {"event": "token", "data": {"content": fallback_answer}}
        await _persist_turn(active_session_id, message, fallback_answer, [])
        yield {
            "event": "done",
            "data": {
                "session_id": active_session_id,
                "sources": [],
                "content": fallback_answer,
            },
        }
        return

    context_block, sources = _format_context_block(retrieved_chunks)
    yield {
        "event": "sources",
        "data": {"sources": [s.model_dump() for s in sources]},
    }
    yield {"event": "status", "data": {"label": "Generating cited answer..."}}

    # Step 4: Build multi-turn message list + grounded user turn
    max_messages = settings.rag_max_history_turns * 2
    trimmed_history = history[-max_messages:] if max_messages > 0 else []
    llm_messages: list[dict[str, str]] = [
        {"role": str(m["role"]), "content": str(m["content"])}
        for m in trimmed_history
    ]
    llm_messages.append(
        {
            "role": "user",
            "content": (
                f"<context>\n{context_block}\n</context>\n\n"
                f"Question: {message}\n\n"
                "Provide a well-structured, accurate answer grounded strictly in the context above, "
                "with inline clickable Markdown citations like [[1]](URL)."
            ),
        }
    )

    system_prompt = _SYSTEM_PROMPT.format(site_title=site_title, site_url=site_url)

    collected_tokens: list[str] = []
    try:
        async for token in llm.stream_chat(
            llm_messages,
            system_prompt=system_prompt,
            temperature=0.2,
            max_tokens=2048,
        ):
            collected_tokens.append(token)
            yield {"event": "token", "data": {"content": token}}
    except AIProviderError as exc:
        yield {"event": "error", "data": {"detail": str(exc), "code": "PROVIDER_ERROR"}}
        return
    except Exception as exc:
        logger.exception("Streaming generation failed for site_id=%s", site_id)
        yield {"event": "error", "data": {"detail": f"Generation failed: {exc}", "code": "LLM_ERROR"}}
        return

    full_answer = "".join(collected_tokens).strip()
    if not full_answer:
        full_answer = _NO_CONTEXT_REPLY.format(site_title=site_title)
        yield {"event": "token", "data": {"content": full_answer}}

    await _persist_turn(active_session_id, message, full_answer, sources)

    yield {
        "event": "done",
        "data": {
            "session_id": active_session_id,
            "sources": [s.model_dump() for s in sources],
            "content": full_answer,
        },
    }

"""MongoDB Atlas Vector Search pipeline with hybrid lexical fusion."""

from __future__ import annotations

import logging
import re
from typing import Any

from pymongo.errors import OperationFailure

from app.config import get_settings
from app.db.mongo import chunks_collection

logger = logging.getLogger(__name__)

_TOKEN_RE = re.compile(r"[a-zA-Z0-9]{2,}")
_STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
    "have", "has", "had", "what", "when", "where", "which", "who", "how", "why",
    "about", "into", "your", "their", "they", "them", "will", "would", "could",
    "should", "can", "does", "did", "not", "but", "all", "any", "its", "out",
}


class VectorIndexError(RuntimeError):
    """Raised when the MongoDB Atlas Vector Search index is missing or unavailable."""


def build_vector_index_definition(dimensions: int) -> dict[str, Any]:
    """Return the exact Atlas Vector Search index definition JSON."""
    return {
        "fields": [
            {
                "type": "vector",
                "path": "embedding",
                "numDimensions": dimensions,
                "similarity": "cosine",
            },
            {
                "type": "filter",
                "path": "site_id",
            },
        ]
    }


async def check_vector_index_status() -> tuple[bool, str]:
    """Inspect Atlas Search index readiness for the chunks collection."""
    settings = get_settings()
    collection = chunks_collection()

    try:
        cursor = collection.list_search_indexes(name=settings.vector_index_name)
        indexes = await cursor.to_list(length=5)
        if not indexes:
            return (
                False,
                f"Index '{settings.vector_index_name}' not found. Run backend/setup_mongo_index.py.",
            )
        idx = indexes[0]
        status = str(idx.get("status", "UNKNOWN")).upper()
        queryable = bool(idx.get("queryable", status == "READY"))
        if queryable or status == "READY":
            return True, "READY"
        return False, f"Index status: {status}"
    except OperationFailure as exc:
        msg = str(exc)
        if "not supported" in msg.lower() or "search" in msg.lower() or exc.code in (31082, 40324, 6047401):
            return (
                False,
                "Atlas Vector Search not supported on this MongoDB deployment. Use MongoDB Atlas.",
            )
        return False, f"Search index check failed: {msg[:140]}"
    except Exception as exc:
        return False, f"Unavailable: {str(exc)[:140]}"


def _extract_keywords(text: str) -> list[str]:
    tokens = [t.lower() for t in _TOKEN_RE.findall(text)]
    return [t for t in tokens if t not in _STOPWORDS]


def _lexical_overlap_score(query_keywords: list[str], content: str, title: str) -> float:
    if not query_keywords:
        return 0.0
    haystack = f"{title} {content}".lower()
    haystack_tokens = set(_TOKEN_RE.findall(haystack))
    matched = sum(1 for kw in set(query_keywords) if kw in haystack_tokens)
    phrase_bonus = 0.15 if len(query_keywords) >= 2 and " ".join(query_keywords[:3]) in haystack else 0.0
    return min(1.0, (matched / max(len(set(query_keywords)), 1)) + phrase_bonus)


async def hybrid_vector_search(
    *,
    site_id: str,
    query_embedding: list[float],
    query_text: str,
    top_k: int | None = None,
    score_threshold: float | None = None,
) -> list[dict[str, Any]]:
    """Run MongoDB Atlas ``$vectorSearch`` filtered by ``site_id`` with hybrid reranking.

    Returns chunks sorted by fused relevance score descending. Raises
    ``VectorIndexError`` if the Atlas Vector Search index is missing/unavailable.
    """
    settings = get_settings()
    limit = top_k or settings.rag_top_k
    threshold = settings.rag_score_threshold if score_threshold is None else score_threshold
    candidate_limit = max(limit * 3, 18)
    num_candidates = max(settings.rag_num_candidates, candidate_limit * 4)

    pipeline: list[dict[str, Any]] = [
        {
            "$vectorSearch": {
                "index": settings.vector_index_name,
                "path": "embedding",
                "queryVector": query_embedding,
                "numCandidates": num_candidates,
                "limit": candidate_limit,
                "filter": {"site_id": site_id},
            }
        },
        {
            "$project": {
                "_id": 0,
                "site_id": 1,
                "source_url": 1,
                "page_title": 1,
                "content": 1,
                "chunk_index": 1,
                "token_count": 1,
                "score": {"$meta": "vectorSearchScore"},
            }
        },
    ]

    try:
        cursor = chunks_collection().aggregate(pipeline)
        vector_results = await cursor.to_list(length=candidate_limit)
    except OperationFailure as exc:
        logger.error("MongoDB $vectorSearch failed: %s", exc)
        raise VectorIndexError(
            f"MongoDB Atlas Vector Search failed ({exc}). Ensure index "
            f"'{settings.vector_index_name}' exists on collection 'chunks' with "
            f"{settings.embedding_dimensions} dimensions and 'site_id' filter field. "
            "Run `python setup_mongo_index.py` in backend/ for setup instructions."
        ) from exc

    if not vector_results:
        return []

    # Check if the Atlas index returned suspiciously empty/missing scores
    # Hybrid reranking: boost vector candidates with exact keyword overlap using RRF + raw score blend
    keywords = _extract_keywords(query_text)
    scored_candidates: list[dict[str, Any]] = []

    for doc in vector_results:
        vec_score = float(doc.get("score", 0.0))
        lex_score = _lexical_overlap_score(
            keywords,
            str(doc.get("content", "")),
            str(doc.get("page_title", "")),
        )
        # Keep vec_score as the primary gate so irrelevant queries still get filtered out
        fused_score = min(1.0, (0.82 * vec_score) + (0.18 * lex_score))
        enriched = dict(doc)
        enriched["vector_score"] = vec_score
        enriched["lexical_score"] = lex_score
        enriched["score"] = round(fused_score, 4)
        scored_candidates.append(enriched)

    # Filter using the raw vector score threshold OR strong combined relevance
    filtered = [
        doc
        for doc in scored_candidates
        if doc["vector_score"] >= threshold
        or (doc["vector_score"] >= max(0.0, threshold - 0.08) and doc["lexical_score"] >= 0.5)
    ]

    # Sort by fused score descending and deduplicate near-identical snippets from same URL+chunk
    filtered.sort(key=lambda d: d["score"], reverse=True)

    deduped: list[dict[str, Any]] = []
    seen_keys: set[tuple[str, int]] = set()
    for doc in filtered:
        key = (str(doc.get("source_url", "")), int(doc.get("chunk_index", -1)))
        if key in seen_keys:
            continue
        seen_keys.add(key)
        deduped.append(doc)
        if len(deduped) >= limit:
            break

    return deduped

"""Streaming RAG chat and conversation management routes."""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from typing import Any

from bson import ObjectId
from fastapi import APIRouter, HTTPException, status
from fastapi.responses import PlainTextResponse, StreamingResponse

from app.db.mongo import conversations_collection, sites_collection
from app.models.schemas import (
    ChatMessage,
    ChatRequest,
    ConversationDetail,
    ConversationSummary,
    SourceCitation,
)
from app.services.rag import stream_rag_response

router = APIRouter(prefix="/api", tags=["chat"])


def _format_sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


def _doc_to_message(msg: dict[str, Any]) -> ChatMessage:
    sources = [SourceCitation(**s) for s in msg.get("sources", [])]
    return ChatMessage(
        role=msg["role"],
        content=str(msg.get("content", "")),
        sources=sources,
        timestamp=msg.get("timestamp") or datetime.now(timezone.utc),
    )


@router.post("/chat/stream")
async def chat_stream(payload: ChatRequest) -> StreamingResponse:
    """Stream cited RAG responses over Server-Sent Events (SSE)."""

    async def event_generator():
        async for event in stream_rag_response(
            site_id=payload.site_id,
            message=payload.message,
            session_id=payload.session_id,
        ):
            yield _format_sse(event["event"], event["data"])

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/sites/{site_id}/conversations", response_model=list[ConversationSummary])
async def list_site_conversations(site_id: str) -> list[ConversationSummary]:
    if not ObjectId.is_valid(site_id):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid site identifier.")

    cursor = (
        conversations_collection()
        .find({"site_id": site_id})
        .sort("updated_at", -1)
    )
    docs = await cursor.to_list(length=100)
    now = datetime.now(timezone.utc)

    summaries: list[ConversationSummary] = []
    for doc in docs:
        msgs = doc.get("messages", [])
        preview = ""
        if msgs:
            raw_preview = " ".join(str(msgs[-1].get("content", "")).split())
            preview = raw_preview[:90] + ("..." if len(raw_preview) > 90 else "")
        summaries.append(
            ConversationSummary(
                session_id=str(doc["session_id"]),
                site_id=str(doc["site_id"]),
                title=str(doc.get("title") or "Untitled Chat"),
                message_count=len(msgs),
                last_message_preview=preview,
                created_at=doc.get("created_at") or now,
                updated_at=doc.get("updated_at") or now,
            )
        )
    return summaries


@router.get("/conversations/{session_id}", response_model=ConversationDetail)
async def get_conversation(session_id: str) -> ConversationDetail:
    doc = await conversations_collection().find_one({"session_id": session_id})
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation thread not found.",
        )
    now = datetime.now(timezone.utc)
    return ConversationDetail(
        session_id=str(doc["session_id"]),
        site_id=str(doc["site_id"]),
        title=str(doc.get("title") or "Untitled Chat"),
        messages=[_doc_to_message(m) for m in doc.get("messages", [])],
        created_at=doc.get("created_at") or now,
        updated_at=doc.get("updated_at") or now,
    )


@router.delete("/conversations/{session_id}", status_code=status.HTTP_200_OK)
async def delete_conversation(session_id: str) -> dict[str, Any]:
    res = await conversations_collection().delete_one({"session_id": session_id})
    if res.deleted_count == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation thread not found.",
        )
    return {"deleted": True, "session_id": session_id}


@router.get("/conversations/{session_id}/export")
async def export_conversation_markdown(session_id: str) -> PlainTextResponse:
    """Export a conversation thread as a clean Markdown file."""
    doc = await conversations_collection().find_one({"session_id": session_id})
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation thread not found.",
        )

    site_title = "Website"
    site_url = ""
    site_id = doc.get("site_id", "")
    if ObjectId.is_valid(site_id):
        site_doc = await sites_collection().find_one({"_id": ObjectId(site_id)})
        if site_doc:
            site_title = str(site_doc.get("title") or site_doc.get("domain") or "Website")
            site_url = str(site_doc.get("url", ""))

    title = str(doc.get("title") or "SiteChat AI Conversation")
    lines = [
        f"# {title}",
        "",
        f"- **Website:** [{site_title}]({site_url})" if site_url else f"- **Website:** {site_title}",
        f"- **Exported:** {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}",
        "",
        "---",
        "",
    ]

    for msg in doc.get("messages", []):
        role_label = "User" if msg.get("role") == "user" else "SiteChat AI"
        ts = msg.get("timestamp")
        ts_str = ts.strftime("%Y-%m-%d %H:%M UTC") if isinstance(ts, datetime) else ""
        header = f"### {role_label}" + (f" · _{ts_str}_" if ts_str else "")
        lines.append(header)
        lines.append("")
        lines.append(str(msg.get("content", "")).strip())
        sources = msg.get("sources", [])
        if sources:
            lines.append("")
            lines.append("**Sources:**")
            for src in sources:
                idx = src.get("index", "")
                stitle = src.get("page_title") or src.get("source_url")
                surl = src.get("source_url", "")
                score = src.get("score", 0.0)
                lines.append(f"- [{idx}] [{stitle}]({surl}) _(relevance: {int(round(score * 100))}%)_")
        lines.append("")
        lines.append("---")
        lines.append("")

    slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", title.lower()).strip("-")[:40] or "conversation"
    filename = f"sitechat-{slug}.md"

    return PlainTextResponse(
        content="\n".join(lines),
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )

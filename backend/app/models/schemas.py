"""Pydantic v2 schemas defining SiteChat AI API contracts."""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator


SiteStatus = Literal[
    "pending",
    "crawling",
    "chunking",
    "embedding",
    "ready",
    "failed",
]

CrawlMode = Literal["single", "crawl"]


class SiteCreateRequest(BaseModel):
    url: str = Field(..., min_length=4, max_length=2048, description="Target website URL")
    mode: CrawlMode = Field(default="crawl", description="Single page or full site crawl")
    max_pages: int = Field(default=15, ge=1, le=100, description="Maximum pages to scrape")
    max_depth: int = Field(default=2, ge=0, le=5, description="Maximum link depth to follow")

    @field_validator("url")
    @classmethod
    def strip_url(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("URL cannot be empty")
        if "://" not in cleaned:
            cleaned = f"https://{cleaned}"
        return cleaned


class SiteReindexRequest(BaseModel):
    mode: Optional[CrawlMode] = None
    max_pages: Optional[int] = Field(default=None, ge=1, le=100)
    max_depth: Optional[int] = Field(default=None, ge=0, le=5)


class CrawlProgressSnapshot(BaseModel):
    phase: SiteStatus
    progress_message: str = ""
    current_url: Optional[str] = None
    pages_discovered: int = 0
    pages_scraped: int = 0
    chunks_created: int = 0
    chunks_embedded: int = 0
    error_message: Optional[str] = None
    percent: float = Field(default=0.0, ge=0.0, le=100.0)


class SiteResponse(BaseModel):
    id: str
    url: str
    domain: str
    title: str
    description: str = ""
    status: SiteStatus
    mode: CrawlMode
    max_pages: int
    max_depth: int
    page_count: int = 0
    total_chunks: int = 0
    pages_discovered: int = 0
    pages_scraped: int = 0
    chunks_created: int = 0
    chunks_embedded: int = 0
    progress_message: str = ""
    current_url: Optional[str] = None
    error_message: Optional[str] = None
    starter_questions: list[str] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime
    last_indexed_at: Optional[datetime] = None


class SiteListResponse(BaseModel):
    sites: list[SiteResponse]
    total: int


class SourceCitation(BaseModel):
    index: int
    source_url: str
    page_title: str
    chunk_index: int
    score: float
    snippet: str


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str
    sources: list[SourceCitation] = Field(default_factory=list)
    timestamp: datetime


class ChatRequest(BaseModel):
    site_id: str = Field(..., min_length=1)
    session_id: Optional[str] = Field(default=None, max_length=128)
    message: str = Field(..., min_length=1, max_length=4000)

    @field_validator("message")
    @classmethod
    def strip_message(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Message cannot be empty")
        return cleaned


class ConversationSummary(BaseModel):
    session_id: str
    site_id: str
    title: str
    message_count: int
    last_message_preview: str = ""
    created_at: datetime
    updated_at: datetime


class ConversationDetail(BaseModel):
    session_id: str
    site_id: str
    title: str
    messages: list[ChatMessage]
    created_at: datetime
    updated_at: datetime


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    mongodb_connected: bool
    vector_index_ready: bool
    vector_index_status: str
    llm_provider: str
    llm_model: str
    embedding_provider: str
    embedding_model: str
    embedding_dimensions: int
    api_key_configured: bool


class ErrorResponse(BaseModel):
    detail: str
    code: Optional[str] = None

"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_DIR = Path(__file__).resolve().parents[1]
_ROOT_DIR = _BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(_ROOT_DIR / ".env"), str(_BACKEND_DIR / ".env")),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # MongoDB & Atlas Vector Search
    mongodb_uri: str = Field(
        default="mongodb://localhost:27017",
        description="MongoDB Atlas or local connection string",
    )
    mongodb_db_name: str = Field(default="sitechat_ai")
    vector_index_name: str = Field(default="vector_index")
    embedding_dimensions: int = Field(default=768, ge=64, le=4096)

    # Provider selection
    llm_provider: Literal["gemini", "openai", "ollama"] = Field(default="gemini")
    embedding_provider: Literal["gemini", "openai", "ollama"] = Field(default="gemini")

    # Gemini
    gemini_api_key: str = Field(default="")
    gemini_chat_model: str = Field(default="gemini-3.5-flash-lite")
    gemini_embedding_model: str = Field(default="gemini-embedding-001")

    # OpenAI
    openai_api_key: str = Field(default="")
    openai_chat_model: str = Field(default="gpt-4o-mini")
    openai_embedding_model: str = Field(default="text-embedding-3-small")

    # Ollama
    ollama_base_url: str = Field(default="http://localhost:11434")
    ollama_chat_model: str = Field(default="llama3.2")
    ollama_embedding_model: str = Field(default="nomic-embed-text")

    # Chunking & RAG
    chunk_size: int = Field(default=800, ge=200, le=4000)
    chunk_overlap: int = Field(default=150, ge=0, le=1000)
    embedding_batch_size: int = Field(default=20, ge=1, le=128)
    rag_top_k: int = Field(default=6, ge=1, le=20)
    rag_num_candidates: int = Field(default=80, ge=10, le=500)
    rag_score_threshold: float = Field(default=0.58, ge=0.0, le=1.0)
    rag_max_history_turns: int = Field(default=6, ge=0, le=20)

    # Scraping
    scraper_user_agent: str = Field(
        default="SiteChatAI-Bot/1.0 (+https://sitechat.local/bot)"
    )
    scraper_timeout_seconds: int = Field(default=25, ge=5, le=120)
    scraper_concurrency: int = Field(default=3, ge=1, le=10)
    scraper_use_playwright: bool = Field(default=True)
    scraper_respect_robots: bool = Field(default=True)
    ssrf_allow_local: bool = Field(default=False)

    # Server
    app_env: str = Field(default="development")
    api_host: str = Field(default="0.0.0.0")
    api_port: int = Field(default=8000)
    cors_origins: str = Field(default="http://localhost:5173,http://127.0.0.1:5173")
    log_level: str = Field(default="INFO")

    @property
    def cors_origin_list(self) -> list[str]:
        origins = [o.strip() for o in self.cors_origins.split(",") if o.strip()]
        return origins or ["http://localhost:5173"]

    @property
    def active_chat_model(self) -> str:
        if self.llm_provider == "gemini":
            return self.gemini_chat_model
        if self.llm_provider == "openai":
            return self.openai_chat_model
        return self.ollama_chat_model

    @property
    def active_embedding_model(self) -> str:
        if self.embedding_provider == "gemini":
            return self.gemini_embedding_model
        if self.embedding_provider == "openai":
            return self.openai_embedding_model
        return self.ollama_embedding_model


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()

"""Provider-agnostic async LLM and Embedding abstraction layer.

Defaults to Google Gemini API (gemini-3.5-flash-lite + gemini-embedding-001), with
drop-in support for OpenAI and Ollama via environment variables.
"""

from __future__ import annotations

import asyncio
import logging
import re
from abc import ABC, abstractmethod
from collections.abc import AsyncIterator
from typing import Literal

import httpx
from tenacity import (
    retry,
    retry_if_exception,
    stop_after_attempt,
    wait_exponential,
)

from app.config import Settings, get_settings

logger = logging.getLogger(__name__)

_RETRY_IN_RE = re.compile(r"retry in\s+([0-9]+(?:\.[0-9]+)?)s", re.IGNORECASE)
_RETRY_DELAY_JSON_RE = re.compile(r"retryDelay['\"]?\s*[:=]\s*['\"]?([0-9]+(?:\.[0-9]+)?)s", re.IGNORECASE)


def _extract_retry_delay_seconds(exc: BaseException) -> float | None:
    """Parse provider-suggested retry delay (e.g. Gemini 429 RetryInfo)."""
    msg = str(exc)
    for pattern in (_RETRY_IN_RE, _RETRY_DELAY_JSON_RE):
        match = pattern.search(msg)
        if match:
            try:
                return min(90.0, max(2.0, float(match.group(1)) + 2.0))
            except ValueError:
                pass
    return None


def _is_rate_limit_error(exc: BaseException) -> bool:
    lower = str(exc).lower()
    return any(k in lower for k in ("429", "rate limit", "resource_exhausted", "quota"))


class AIProviderError(RuntimeError):
    """Raised on configuration, authentication, or provider API failures."""


def _is_retryable_error(exc: BaseException) -> bool:
    msg = str(exc).lower()
    if any(code in msg for code in ("429", "rate limit", "quota", "resource_exhausted", "temporarily unavailable", "503", "500", "504", "timeout")):
        # Do not retry clearly permanent invalid-key or hard billing exhaustion errors
        if "api_key_invalid" in msg or "invalid api key" in msg or "unauthorized" in msg:
            return False
        return True
    if isinstance(exc, (httpx.TimeoutException, httpx.ConnectError, httpx.RemoteProtocolError)):
        return True
    return False


def _format_provider_error(provider: str, exc: Exception) -> AIProviderError:
    msg = str(exc)
    lower = msg.lower()
    if any(k in lower for k in ("api_key_invalid", "invalid api key", "incorrect api key", "401", "unauthorized", "permission denied")):
        return AIProviderError(
            f"Authentication failed for {provider}. Please verify your API key in .env."
        )
    if any(k in lower for k in ("429", "rate limit", "resource_exhausted", "quota")):
        return AIProviderError(
            f"{provider} rate limit or quota exceeded. Please wait a moment and try again."
        )
    if "not found" in lower and "model" in lower:
        return AIProviderError(
            f"Configured {provider} model was not found: {msg[:200]}"
        )
    return AIProviderError(f"{provider} request failed: {msg[:240]}")


class BaseEmbeddingProvider(ABC):
    @abstractmethod
    async def embed_texts(
        self,
        texts: list[str],
        task_type: Literal["document", "query"] = "document",
    ) -> list[list[float]]:
        """Embed a batch of texts into float vectors."""

    async def embed_query(self, text: str) -> list[float]:
        vectors = await self.embed_texts([text], task_type="query")
        return vectors[0]


class BaseLLMProvider(ABC):
    @abstractmethod
    async def generate_text(
        self,
        prompt: str,
        *,
        system_prompt: str = "",
        temperature: float = 0.2,
        max_tokens: int = 1024,
    ) -> str:
        """Generate a complete text response."""

    @abstractmethod
    async def stream_chat(
        self,
        messages: list[dict[str, str]],
        *,
        system_prompt: str = "",
        temperature: float = 0.2,
        max_tokens: int = 2048,
    ) -> AsyncIterator[str]:
        """Yield generated text tokens incrementally."""
        if False:  # pragma: no cover - satisfies async generator typing
            yield ""


# ---------------------------------------------------------------------------
# Google Gemini Providers (Default)
# ---------------------------------------------------------------------------

class GeminiEmbeddingProvider(BaseEmbeddingProvider):
    def __init__(self, settings: Settings) -> None:
        if not settings.gemini_api_key:
            raise AIProviderError(
                "GEMINI_API_KEY is not configured. Add it to your .env file."
            )
        from google import genai
        from google.genai import types

        self._client = genai.Client(api_key=settings.gemini_api_key)
        self._types = types
        self._model = settings.gemini_embedding_model
        self._dimensions = settings.embedding_dimensions

    async def _embed_batch(
        self,
        batch: list[str],
        task_type: Literal["document", "query"],
    ) -> list[list[float]]:
        gemini_task = (
            "RETRIEVAL_DOCUMENT" if task_type == "document" else "RETRIEVAL_QUERY"
        )
        config = self._types.EmbedContentConfig(
            task_type=gemini_task,
            output_dimensionality=self._dimensions,
        )
        max_attempts = 6
        for attempt in range(1, max_attempts + 1):
            try:
                response = await self._client.aio.models.embed_content(
                    model=self._model,
                    contents=batch,
                    config=config,
                )
                if not response.embeddings:
                    raise AIProviderError("Gemini returned empty embeddings.")
                return [list(emb.values) for emb in response.embeddings]
            except AIProviderError:
                raise
            except Exception as exc:
                if attempt >= max_attempts or not _is_retryable_error(exc):
                    raise
                if _is_rate_limit_error(exc):
                    wait_sec = _extract_retry_delay_seconds(exc) or min(65.0, 15.0 * attempt)
                else:
                    wait_sec = min(16.0, 1.5 * (2 ** (attempt - 1)))
                logger.warning(
                    "Gemini embeddings hit transient/rate-limit error (attempt %d/%d). Waiting %.1fs...",
                    attempt,
                    max_attempts,
                    wait_sec,
                )
                await asyncio.sleep(wait_sec)
        raise AIProviderError("Gemini Embeddings exhausted retry attempts.")

    async def embed_texts(
        self,
        texts: list[str],
        task_type: Literal["document", "query"] = "document",
    ) -> list[list[float]]:
        if not texts:
            return []
        try:
            return await self._embed_batch(texts, task_type)
        except AIProviderError:
            raise
        except Exception as exc:
            raise _format_provider_error("Gemini Embeddings", exc) from exc


class GeminiLLMProvider(BaseLLMProvider):
    def __init__(self, settings: Settings) -> None:
        if not settings.gemini_api_key:
            raise AIProviderError(
                "GEMINI_API_KEY is not configured. Add it to your .env file."
            )
        from google import genai
        from google.genai import types

        self._client = genai.Client(api_key=settings.gemini_api_key)
        self._types = types
        self._model = settings.gemini_chat_model

    @retry(
        reraise=True,
        stop=stop_after_attempt(3),
        wait=wait_exponential(multiplier=1.0, min=1.0, max=10.0),
        retry=retry_if_exception(_is_retryable_error),
    )
    async def generate_text(
        self,
        prompt: str,
        *,
        system_prompt: str = "",
        temperature: float = 0.2,
        max_tokens: int = 1024,
    ) -> str:
        try:
            config = self._types.GenerateContentConfig(
                system_instruction=system_prompt or None,
                temperature=temperature,
                max_output_tokens=max_tokens,
            )
            response = await self._client.aio.models.generate_content(
                model=self._model,
                contents=prompt,
                config=config,
            )
            return (response.text or "").strip()
        except Exception as exc:
            if _is_retryable_error(exc):
                raise
            raise _format_provider_error("Gemini", exc) from exc

    async def stream_chat(
        self,
        messages: list[dict[str, str]],
        *,
        system_prompt: str = "",
        temperature: float = 0.2,
        max_tokens: int = 2048,
    ) -> AsyncIterator[str]:
        contents = []
        for msg in messages:
            role = "model" if msg["role"] == "assistant" else "user"
            contents.append(
                self._types.Content(
                    role=role,
                    parts=[self._types.Part.from_text(text=msg["content"])],
                )
            )
        config = self._types.GenerateContentConfig(
            system_instruction=system_prompt or None,
            temperature=temperature,
            max_output_tokens=max_tokens,
        )
        try:
            stream = await self._client.aio.models.generate_content_stream(
                model=self._model,
                contents=contents,
                config=config,
            )
            async for chunk in stream:
                if chunk.text:
                    yield chunk.text
        except Exception as exc:
            raise _format_provider_error("Gemini", exc) from exc


# ---------------------------------------------------------------------------
# OpenAI Providers (Optional)
# ---------------------------------------------------------------------------

class OpenAIEmbeddingProvider(BaseEmbeddingProvider):
    def __init__(self, settings: Settings) -> None:
        if not settings.openai_api_key:
            raise AIProviderError(
                "OPENAI_API_KEY is not configured. Add it to your .env file."
            )
        from openai import AsyncOpenAI

        self._client = AsyncOpenAI(api_key=settings.openai_api_key)
        self._model = settings.openai_embedding_model
        self._dimensions = settings.embedding_dimensions

    @retry(
        reraise=True,
        stop=stop_after_attempt(4),
        wait=wait_exponential(multiplier=1.2, min=1.0, max=16.0),
        retry=retry_if_exception(_is_retryable_error),
    )
    async def _embed_batch(self, batch: list[str]) -> list[list[float]]:
        kwargs: dict[str, object] = {"model": self._model, "input": batch}
        if "text-embedding-3" in self._model:
            kwargs["dimensions"] = self._dimensions
        response = await self._client.embeddings.create(**kwargs)  # type: ignore[arg-type]
        return [list(item.embedding) for item in sorted(response.data, key=lambda x: x.index)]

    async def embed_texts(
        self,
        texts: list[str],
        task_type: Literal["document", "query"] = "document",
    ) -> list[list[float]]:
        if not texts:
            return []
        try:
            return await self._embed_batch(texts)
        except Exception as exc:
            raise _format_provider_error("OpenAI Embeddings", exc) from exc


class OpenAILLMProvider(BaseLLMProvider):
    def __init__(self, settings: Settings) -> None:
        if not settings.openai_api_key:
            raise AIProviderError(
                "OPENAI_API_KEY is not configured. Add it to your .env file."
            )
        from openai import AsyncOpenAI

        self._client = AsyncOpenAI(api_key=settings.openai_api_key)
        self._model = settings.openai_chat_model

    @retry(
        reraise=True,
        stop=stop_after_attempt(3),
        wait=wait_exponential(multiplier=1.0, min=1.0, max=10.0),
        retry=retry_if_exception(_is_retryable_error),
    )
    async def generate_text(
        self,
        prompt: str,
        *,
        system_prompt: str = "",
        temperature: float = 0.2,
        max_tokens: int = 1024,
    ) -> str:
        messages = []
        if system_prompt:
            messages.append({"role": "system", "content": system_prompt})
        messages.append({"role": "user", "content": prompt})
        try:
            response = await self._client.chat.completions.create(
                model=self._model,
                messages=messages,  # type: ignore[arg-type]
                temperature=temperature,
                max_tokens=max_tokens,
            )
            return (response.choices[0].message.content or "").strip()
        except Exception as exc:
            if _is_retryable_error(exc):
                raise
            raise _format_provider_error("OpenAI", exc) from exc

    async def stream_chat(
        self,
        messages: list[dict[str, str]],
        *,
        system_prompt: str = "",
        temperature: float = 0.2,
        max_tokens: int = 2048,
    ) -> AsyncIterator[str]:
        payload = []
        if system_prompt:
            payload.append({"role": "system", "content": system_prompt})
        payload.extend(messages)
        try:
            stream = await self._client.chat.completions.create(
                model=self._model,
                messages=payload,  # type: ignore[arg-type]
                temperature=temperature,
                max_tokens=max_tokens,
                stream=True,
            )
            async for chunk in stream:
                if chunk.choices and chunk.choices[0].delta.content:
                    yield chunk.choices[0].delta.content
        except Exception as exc:
            raise _format_provider_error("OpenAI", exc) from exc


# ---------------------------------------------------------------------------
# Ollama Providers (Optional Local)
# ---------------------------------------------------------------------------

class OllamaEmbeddingProvider(BaseEmbeddingProvider):
    def __init__(self, settings: Settings) -> None:
        self._base_url = settings.ollama_base_url.rstrip("/")
        self._model = settings.ollama_embedding_model

    async def embed_texts(
        self,
        texts: list[str],
        task_type: Literal["document", "query"] = "document",
    ) -> list[list[float]]:
        if not texts:
            return []
        try:
            async with httpx.AsyncClient(timeout=60.0) as client:
                resp = await client.post(
                    f"{self._base_url}/api/embed",
                    json={"model": self._model, "input": texts},
                )
                resp.raise_for_status()
                data = resp.json()
                embeddings = data.get("embeddings")
                if not embeddings:
                    raise AIProviderError("Ollama returned empty embeddings.")
                return embeddings
        except AIProviderError:
            raise
        except Exception as exc:
            raise _format_provider_error("Ollama Embeddings", exc) from exc


class OllamaLLMProvider(BaseLLMProvider):
    def __init__(self, settings: Settings) -> None:
        self._base_url = settings.ollama_base_url.rstrip("/")
        self._model = settings.ollama_chat_model

    async def generate_text(
        self,
        prompt: str,
        *,
        system_prompt: str = "",
        temperature: float = 0.2,
        max_tokens: int = 1024,
    ) -> str:
        messages = []
        if system_prompt:
            messages.append({"role": "system", "content": system_prompt})
        messages.append({"role": "user", "content": prompt})
        try:
            async with httpx.AsyncClient(timeout=120.0) as client:
                resp = await client.post(
                    f"{self._base_url}/api/chat",
                    json={
                        "model": self._model,
                        "messages": messages,
                        "stream": False,
                        "options": {
                            "temperature": temperature,
                            "num_predict": max_tokens,
                        },
                    },
                )
                resp.raise_for_status()
                data = resp.json()
                return str(data.get("message", {}).get("content", "")).strip()
        except Exception as exc:
            raise _format_provider_error("Ollama", exc) from exc

    async def stream_chat(
        self,
        messages: list[dict[str, str]],
        *,
        system_prompt: str = "",
        temperature: float = 0.2,
        max_tokens: int = 2048,
    ) -> AsyncIterator[str]:
        import json

        payload = []
        if system_prompt:
            payload.append({"role": "system", "content": system_prompt})
        payload.extend(messages)
        try:
            async with httpx.AsyncClient(timeout=120.0) as client:
                async with client.stream(
                    "POST",
                    f"{self._base_url}/api/chat",
                    json={
                        "model": self._model,
                        "messages": payload,
                        "stream": True,
                        "options": {
                            "temperature": temperature,
                            "num_predict": max_tokens,
                        },
                    },
                ) as resp:
                    resp.raise_for_status()
                    async for line in resp.aiter_lines():
                        if not line:
                            continue
                        data = json.loads(line)
                        token = data.get("message", {}).get("content", "")
                        if token:
                            yield token
        except Exception as exc:
            raise _format_provider_error("Ollama", exc) from exc


# ---------------------------------------------------------------------------
# Factory helpers
# ---------------------------------------------------------------------------

def get_embedding_provider(settings: Settings | None = None) -> BaseEmbeddingProvider:
    cfg = settings or get_settings()
    if cfg.embedding_provider == "gemini":
        return GeminiEmbeddingProvider(cfg)
    if cfg.embedding_provider == "openai":
        return OpenAIEmbeddingProvider(cfg)
    if cfg.embedding_provider == "ollama":
        return OllamaEmbeddingProvider(cfg)
    raise AIProviderError(f"Unsupported embedding provider: {cfg.embedding_provider}")


def get_llm_provider(settings: Settings | None = None) -> BaseLLMProvider:
    cfg = settings or get_settings()
    if cfg.llm_provider == "gemini":
        return GeminiLLMProvider(cfg)
    if cfg.llm_provider == "openai":
        return OpenAILLMProvider(cfg)
    if cfg.llm_provider == "ollama":
        return OllamaLLMProvider(cfg)
    raise AIProviderError(f"Unsupported LLM provider: {cfg.llm_provider}")


def is_api_key_configured(settings: Settings | None = None) -> bool:
    cfg = settings or get_settings()
    if cfg.llm_provider == "ollama" and cfg.embedding_provider == "ollama":
        return True
    needs_gemini = "gemini" in (cfg.llm_provider, cfg.embedding_provider)
    needs_openai = "openai" in (cfg.llm_provider, cfg.embedding_provider)
    if needs_gemini and (not cfg.gemini_api_key or cfg.gemini_api_key.startswith("your_")):
        return False
    if needs_openai and (not cfg.openai_api_key or cfg.openai_api_key.startswith("your_")):
        return False
    return True


async def batch_embed_documents(
    provider: BaseEmbeddingProvider,
    texts: list[str],
    *,
    batch_size: int = 20,
    on_batch_complete=None,
    on_status_message=None,
) -> list[list[float]]:
    """Embed texts in batches with free-tier friendly pacing and rate-limit recovery."""
    all_embeddings: list[list[float]] = []
    total = len(texts)
    effective_batch_size = max(1, min(batch_size, 20))

    for start in range(0, total, effective_batch_size):
        batch = texts[start : start + effective_batch_size]
        max_batch_retries = 4
        for attempt in range(1, max_batch_retries + 1):
            try:
                vectors = await provider.embed_texts(batch, task_type="document")
                break
            except AIProviderError as exc:
                if "rate limit" not in str(exc).lower() and "quota" not in str(exc).lower():
                    raise
                if attempt >= max_batch_retries:
                    raise
                wait_sec = 45.0
                if on_status_message is not None:
                    await on_status_message(
                        f"Rate limit reached at {len(all_embeddings)}/{total} chunks. Waiting {int(wait_sec)}s to resume..."
                    )
                logger.warning(
                    "Embedding batch rate-limited at %d/%d; waiting %.0fs (retry %d/%d)",
                    len(all_embeddings),
                    total,
                    wait_sec,
                    attempt,
                    max_batch_retries,
                )
                await asyncio.sleep(wait_sec)

        all_embeddings.extend(vectors)
        if on_batch_complete is not None:
            await on_batch_complete(len(all_embeddings), total)
        if start + effective_batch_size < total:
            # Gentle pacing avoids bursting over per-minute free-tier quotas
            await asyncio.sleep(2.0 if total > 60 else 0.4)

    return all_embeddings

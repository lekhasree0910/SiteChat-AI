"""Health check and system status endpoint."""

from fastapi import APIRouter

from app.config import get_settings
from app.db.mongo import ping_mongo
from app.db.vector_search import check_vector_index_status
from app.models.schemas import HealthResponse
from app.services.llm_provider import is_api_key_configured

router = APIRouter(prefix="/api", tags=["health"])


@router.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    settings = get_settings()
    mongo_ok = await ping_mongo()
    index_ok = False
    index_status = "MongoDB disconnected"

    if mongo_ok:
        index_ok, index_status = await check_vector_index_status()

    key_ok = is_api_key_configured(settings)
    overall = "ok" if (mongo_ok and index_ok and key_ok) else "degraded"

    return HealthResponse(
        status=overall,
        mongodb_connected=mongo_ok,
        vector_index_ready=index_ok,
        vector_index_status=index_status,
        llm_provider=settings.llm_provider,
        llm_model=settings.active_chat_model,
        embedding_provider=settings.embedding_provider,
        embedding_model=settings.active_embedding_model,
        embedding_dimensions=settings.embedding_dimensions,
        api_key_configured=key_ok,
    )

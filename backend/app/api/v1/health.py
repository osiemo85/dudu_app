from fastapi import APIRouter
from pydantic import BaseModel

router = APIRouter()


class HealthResponse(BaseModel):
    status: str
    service: str


@router.get("/health", response_model=HealthResponse, tags=["health"])
async def health_check() -> HealthResponse:
    # Async on purpose: no blocking work, so it answers even when the worker threadpool is busy.
    return HealthResponse(status="ok", service="agricultural-advisory-api")

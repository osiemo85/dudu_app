from typing import Literal

from pydantic import BaseModel, Field

EvidenceStatus = Literal["verified", "simulated", "awaiting_validation"]


class KnowledgeDocument(BaseModel):
    id: int
    title: str
    filename: str
    source_name: str
    source_date: str
    coverage: str
    evidence_status: EvidenceStatus
    pages: int
    chunk_count: int
    created_at: str


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class AskRequest(BaseModel):
    question: str = Field(min_length=2, max_length=1000)
    history: list[ChatTurn] = Field(default_factory=list, max_length=8)


class AnswerSource(BaseModel):
    document_id: int
    title: str
    page: int
    source_name: str
    source_date: str
    coverage: str
    evidence_status: EvidenceStatus


class AskResponse(BaseModel):
    answer: str
    found_in_knowledge: bool
    sources: list[AnswerSource]
    # Only what the user stated; Mkulima AI never infers a location or season.
    location: str | None
    season: str | None
    disclaimer: str

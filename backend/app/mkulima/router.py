from fastapi import APIRouter, Depends, File, Form, Request, Response, UploadFile

from app.mkulima import assistant, knowledge
from app.mkulima.models import AskRequest, AskResponse, EvidenceStatus, KnowledgeDocument
from app.models.user_plans import Account
from app.services.accounts import current_admin

router = APIRouter(prefix="/mkulima", tags=["Mkulima AI"])


@router.post("/ask", response_model=AskResponse)
async def ask(body: AskRequest, request: Request) -> AskResponse:
    assistant.check_rate(request.client.host if request.client else "unknown")
    return await assistant.ask(body)


@router.get("/documents", response_model=list[KnowledgeDocument])
def documents(_: Account = Depends(current_admin)) -> list[KnowledgeDocument]:
    return knowledge.list_documents()


@router.post("/documents", response_model=KnowledgeDocument, status_code=201)
def upload_document(
    file: UploadFile = File(...),
    title: str = Form(min_length=2, max_length=200),
    source_name: str = Form(min_length=2, max_length=200),
    source_date: str = Form(min_length=4, max_length=40),
    coverage: str = Form(min_length=2, max_length=200),
    evidence_status: EvidenceStatus = Form(),
    admin: Account = Depends(current_admin),
) -> KnowledgeDocument:
    data = file.file.read(knowledge.MAX_PDF_BYTES + 1)
    return knowledge.ingest(data, filename=file.filename or "document.pdf", title=title.strip(),
                            source_name=source_name.strip(), source_date=source_date.strip(),
                            coverage=coverage.strip(), evidence_status=evidence_status, uploaded_by=admin.id)


@router.delete("/documents/{document_id}", status_code=204)
def delete_document(document_id: int, _: Account = Depends(current_admin)) -> Response:
    knowledge.delete_document(document_id)
    return Response(status_code=204)

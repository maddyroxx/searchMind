try:
    import pymupdf as fitz
except ImportError:
    import fitz

import logging
import uuid
from typing import Optional, List, Dict, Any
from fastapi import Depends, FastAPI, File, HTTPException, UploadFile, status, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from starlette.responses import StreamingResponse
from urllib.parse import quote

from exam import generate_exam_questions
from auth import get_current_user
from llm import generate_rag_answer
from notes import generate_document_notes, save_extracted_document, get_document_full_pages
from rag import index_pdf_chunks, retrieve_relevant_chunks
import storage
import library

# Configure logger
logger = logging.getLogger("searchmind.api")

# Initialize FastAPI application
app = FastAPI(
    title="SearchMind AI Backend",
    description="API for SearchMind AI web search engine and PDF study assistant (with LLM-powered RAG pipeline)",
    version="0.3.0",
)

# Configure CORS so the React frontend (running at http://localhost:5173) can talk to the backend
origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class RetrieveRequest(BaseModel):
    document_id: str = Field(
        ...,
        description="Unique document ID returned upon PDF upload",
        examples=["b65a5fc9-6c46-4524-8258-06ced74e2ff1"],
    )
    question: str = Field(
        ...,
        description="Study question or concept to retrieve relevant chunks for",
        examples=["Which passengers are from Chennai?"],
    )
    top_k: Optional[int] = Field(
        default=4,
        ge=3,
        le=5,
        description="Number of relevant chunks to retrieve (between 3 and 5, default 4)",
        examples=[4],
    )


class AskRequest(BaseModel):
    document_id: str = Field(
        ...,
        description="Unique document ID returned upon PDF upload",
        examples=["b65a5fc9-6c46-4524-8258-06ced74e2ff1"],
    )
    question: str = Field(
        ...,
        description="Study question to answer strictly using the PDF document content",
        examples=["Which passengers are from Chennai and what are their details?"],
    )
    context_snippet: Optional[str] = Field(
        default=None,
        description="Optional active study note section, active MCQ question, or selected text passage",
        examples=["Question 3: What is the fare for booking B108?"],
    )
    conversation_history: Optional[list] = Field(
        default=None,
        description="Optional conversation history for follow-up doubt clarification",
    )


class NotesRequest(BaseModel):
    document_id: str = Field(
        ...,
        description="Unique document ID returned upon PDF upload",
        examples=["b65a5fc9-6c46-4524-8258-06ced74e2ff1"],
    )
    notes_style: Optional[str] = Field(
        default="study",
        description="Style of notes: 'study' (comprehensive study notes), 'summary' (concise executive summary), 'detailed' (in-depth reference notes)",
        examples=["study"],
    )


class ExamRequest(BaseModel):
    document_id: str = Field(
        ...,
        description="Unique document ID returned upon PDF upload",
        examples=["b65a5fc9-6c46-4524-8258-06ced74e2ff1"],
    )
    question_type: Optional[str] = Field(
        default="mixed",
        description="Type of questions: 'mcq', 'short', 'long', or 'mixed' (default 'mixed')",
        examples=["mixed"],
    )
    difficulty: Optional[str] = Field(
        default="mixed",
        description="Difficulty level: 'easy', 'medium', 'hard', or 'mixed' (default 'mixed')",
        examples=["mixed"],
    )
    question_count: Optional[int] = Field(
        default=10,
        ge=5,
        le=30,
        description="Number of questions to generate (between 5 and 30, default 10)",
        examples=[10],
    )


class RenameDocumentRequest(BaseModel):
    title: str = Field(
        ...,
        min_length=1,
        max_length=200,
        description="New display title for the saved PDF document",
        examples=["Railway Database Exercises"],
    )


class ProgressUpdateRequest(BaseModel):
    last_page: Optional[int] = Field(default=None, ge=1)
    scroll_position: Optional[float] = Field(default=None, ge=0)
    notes_markdown: Optional[str] = None
    notes_source_pages: Optional[List[int]] = None
    notes_style: Optional[str] = None
    selected_section: Optional[str] = None
    exam_state: Optional[Dict[str, Any]] = None
    doubt_messages: Optional[List[Dict[str, Any]]] = None
    active_tab: Optional[str] = None


def extract_page_text_with_tables(page) -> str:
    """
    Extracts text from a PDF page while detecting structured tables using PyMuPDF.
    Converts tables to Markdown format so column headers remain attached to row data.
    """
    try:
        tabs = page.find_tables()
        if not tabs.tables:
            return page.get_text()

        # Sort tables by top coordinate (y0)
        tables = sorted(tabs.tables, key=lambda t: t.bbox[1])
        blocks = page.get_text("blocks")

        def is_inside_table(bbox):
            bx0, by0, bx1, by1 = bbox[:4]
            for t in tables:
                tx0, ty0, tx1, ty1 = t.bbox
                if not (bx1 <= tx0 or bx0 >= tx1 or by1 <= ty0 or by0 >= ty1):
                    return True
            return False

        items = []
        for b in blocks:
            if b[6] == 0:  # Text block
                if not is_inside_table(b):
                    items.append((b[1], "text", b[4]))

        for t in tables:
            try:
                md = t.to_markdown()
                if md and md.strip():
                    items.append((t.bbox[1], "table", md.strip()))
            except Exception:
                pass

        # Sort all elements in reading order by vertical position
        items.sort(key=lambda x: x[0])
        return "\n\n".join(item[2].strip() for item in items if item[2].strip())

    except Exception:
        return page.get_text()


@app.get("/")
def read_root():
    """Health check endpoint."""
    return {"message": "SearchMind AI Backend API is running."}


@app.get("/api/auth/me")
def read_current_user(current_user: Dict[str, Any] = Depends(get_current_user)):
    return {"id": current_user["id"], "email": current_user.get("email")}


@app.post("/api/pdf/upload")
async def upload_pdf(
    file: UploadFile = File(...),
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    """
    Accepts a single PDF file, validates it, extracts text page by page with table awareness,
    chunks the text (200-250 words, 40-50 overlap), preserves table headers,
    generates embeddings, and stores them in ChromaDB.
    """
    # 1. Validate file extension
    filename = file.filename or ""
    if not filename.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported file type. Please upload a file with a .pdf extension.",
        )

    # 2. Read file contents into memory
    try:
        pdf_bytes = await file.read()
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to read uploaded file: {str(exc)}",
        )

    if not pdf_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The uploaded PDF file is empty (0 bytes).",
        )

    # 3. Open PDF document using PyMuPDF
    try:
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid or corrupted PDF file: {str(exc)}",
        )

    document_id = str(uuid.uuid4())
    storage_path = None
    document_registered = False
    # 4. Extract text page by page with table preservation
    try:
        total_pages = len(doc)
        if total_pages == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="The PDF contains no pages.",
            )

        pages = []
        total_extracted_characters = 0

        for page_index in range(total_pages):
            page = doc[page_index]
            page_text = extract_page_text_with_tables(page)
            stripped_text = page_text.strip()
            total_extracted_characters += len(stripped_text)

            pages.append({
                "page_number": page_index + 1,
                "text": page_text,
            })

        # 5. Handle empty or scanned PDFs gracefully
        message = None
        has_extractable_text = total_extracted_characters > 0
        total_chunks = 0

        if not has_extractable_text:
            message = (
                "No text could be extracted. This document may be scanned or image-based. "
                "OCR is not implemented yet."
            )
        storage_path = storage.upload_pdf(
            owner_id=current_user["id"],
            document_id=document_id,
            filename=filename,
            pdf_bytes=pdf_bytes,
        )

        if has_extractable_text:
            # 6. Index document chunks in ChromaDB with improved 200-250 word chunking
            index_result = index_pdf_chunks(
                filename=filename,
                pages=pages,
                document_id=document_id,
                owner_id=current_user["id"],
            )
            document_id = index_result["document_id"]
            total_chunks = index_result["total_chunks"]

            # 7. Persist full extracted pages for comprehensive notes generation
            save_extracted_document(
                document_id=document_id,
                filename=filename,
                pages=pages,
                owner_id=current_user["id"],
            )

        # Register extractable and scanned PDFs with their private cloud object.
        doc_meta = library.register_document(
            document_id=document_id,
            filename=filename,
            page_count=total_pages,
            owner_id=current_user["id"],
            storage_path=storage_path,
        )
        document_registered = True
        title = doc_meta.get("title", filename) if doc_meta else filename

        return {
            "filename": filename,
            "title": title if has_extractable_text else filename,
            "total_pages": total_pages,
            "pages": pages,
            "has_extractable_text": has_extractable_text,
            "message": message,
            "document_id": document_id,
            "total_chunks": total_chunks,
            "has_original_pdf": True,
        }

    except HTTPException:
        if storage_path and not document_registered:
            try:
                storage.delete_pdf(storage_path, current_user["id"], document_id)
            except HTTPException:
                logger.exception(
                    "[API /api/pdf/upload] Failed to clean up uploaded object after processing failure."
                )
        raise
    except Exception as exc:
        if storage_path and not document_registered:
            try:
                storage.delete_pdf(storage_path, current_user["id"], document_id)
            except HTTPException:
                logger.exception(
                    "[API /api/pdf/upload] Failed to clean up uploaded object after processing failure."
                )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"An error occurred while processing the PDF: {str(exc)}",
        )
    finally:
        doc.close()


@app.get("/api/pdf/library/{document_id}/file")
def download_library_pdf(
    document_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    """Streams a user's original PDF without exposing a public or reusable storage URL."""
    doc_id = document_id.strip()
    if not doc_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="document_id cannot be empty.")

    doc_meta = library.get_document(doc_id, current_user["id"])
    if not doc_meta:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    storage_path = doc_meta.get("storage_path")
    if not storage_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No cloud-stored original PDF is available for this document.",
        )

    pdf_bytes = storage.download_pdf(storage_path, current_user["id"], doc_id)
    filename = doc_meta["original_filename"]
    return StreamingResponse(
        iter([pdf_bytes]),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f"inline; filename*=UTF-8''{quote(filename, safe='')}",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@app.post("/api/pdf/retrieve")
def retrieve_pdf_chunks(
    request: RetrieveRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    """
    Retrieves the top 3-5 most relevant chunks for a question from an indexed PDF document.
    Maintains strict document isolation using document_id.
    """
    doc_id = request.document_id.strip()
    question = request.question.strip()
    top_k = request.top_k or 4

    if not doc_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="document_id cannot be empty.",
        )

    if not question:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="question cannot be empty.",
        )

    if not library.get_document(doc_id, current_user["id"]):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    try:
        retrieval_response = retrieve_relevant_chunks(
            document_id=doc_id,
            question=question,
            top_k=top_k,
        )
        return retrieval_response

    except ValueError as val_err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(val_err),
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"An error occurred during retrieval: {str(exc)}",
        )


@app.post("/api/pdf/ask")
def ask_pdf(
    request: AskRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    """
    Retrieves the top 3-5 relevant chunks for the given document_id, passes them strictly
    as context to the configured LLM, and returns a grounded answer with page citations.
    """
    doc_id = request.document_id.strip()
    question = request.question.strip()

    if not doc_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="document_id cannot be empty.",
        )

    if not question:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="question cannot be empty.",
        )

    if not library.get_document(doc_id, current_user["id"]):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    # 1. Retrieve the top relevant chunks for this isolated document
    retrieval_query = f"{question}\n{request.context_snippet}" if request.context_snippet else question
    try:
        retrieval_response = retrieve_relevant_chunks(
            document_id=doc_id,
            question=retrieval_query,
            top_k=4,
        )
    except ValueError as val_err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(val_err),
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to retrieve context chunks: {str(exc)}",
        )

    retrieved_chunks = retrieval_response.get("results", [])
    mode = retrieval_response.get("mode", "Standard Semantic")
    pages = sorted(list(set(c.get("page_number", 1) for c in retrieved_chunks)))
    logger.info(
        f"[API /api/pdf/ask] Doc: {doc_id} | Mode: '{mode}' | Question: '{question}' | "
        f"HasContext: {bool(request.context_snippet)} | Context: {len(retrieved_chunks)} chunks from Pages: {pages}"
    )

    # 2. Generate answer strictly based on retrieved chunks
    try:
        answer = generate_rag_answer(
            question=question,
            context_chunks=retrieved_chunks,
            context_snippet=request.context_snippet,
            conversation_history=request.conversation_history,
        )
    except ValueError as val_err:
        # Missing or unconfigured API key
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(val_err),
        )
    except RuntimeError as run_err:
        # LLM provider network / rate limit / API error
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(run_err),
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"An unexpected error occurred during answer generation: {str(exc)}",
        )

    return {
        "document_id": doc_id,
        "question": question,
        "answer": answer,
        "sources": retrieved_chunks,
    }


@app.post("/api/pdf/notes")
def generate_pdf_notes_endpoint(
    request: NotesRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    """
    Generates structured, grounded Markdown study notes covering the whole PDF document.
    Retrieves full extracted text organized by page and batches long documents to avoid model context limits.
    """
    doc_id = request.document_id.strip()
    style = (request.notes_style or "study").strip().lower()

    if not doc_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="document_id cannot be empty.",
        )

    if not library.get_document(doc_id, current_user["id"]):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    logger.info(f"[API /api/pdf/notes] Generating notes for doc_id='{doc_id}' | style='{style}'")

    try:
        notes_response = generate_document_notes(document_id=doc_id, notes_style=style)
        try:
            library.save_study_progress(
                document_id=doc_id,
                owner_id=current_user["id"],
                progress_data={
                    "notes_markdown": notes_response.get("notes_markdown", ""),
                    "notes_source_pages": notes_response.get("source_pages", []),
                    "notes_style": style,
                    "active_tab": "notes",
                },
            )
        except Exception as p_err:
            logger.warning(f"[API /api/pdf/notes] Failed to auto-save notes progress for {doc_id}: {p_err}")
        return notes_response
    except ValueError as val_err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(val_err),
        )
    except RuntimeError as run_err:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(run_err),
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"An unexpected error occurred during notes generation: {str(exc)}",
        )


@app.post("/api/pdf/exam")
def generate_pdf_exam_endpoint(
    request: ExamRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    """
    Generates structured, grounded assessment questions for Exam Preparation Mode.
    Retrieves full-document text organized by page and batches long documents to avoid model context limits.
    """
    doc_id = request.document_id.strip()
    q_type = (request.question_type or "mixed").strip().lower()
    diff = (request.difficulty or "mixed").strip().lower()
    q_count = request.question_count or 10

    if not doc_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="document_id cannot be empty.",
        )

    if not library.get_document(doc_id, current_user["id"]):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    if q_type not in {"mcq", "short", "long", "mixed"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid question_type '{request.question_type}'. Must be one of: mcq, short, long, mixed",
        )

    if diff not in {"easy", "medium", "hard", "mixed"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid difficulty '{request.difficulty}'. Must be one of: easy, medium, hard, mixed",
        )

    logger.info(
        f"[API /api/pdf/exam] Generating exam for doc_id='{doc_id}' | "
        f"type='{q_type}' | difficulty='{diff}' | count={q_count}"
    )

    try:
        exam_response = generate_exam_questions(
            document_id=doc_id,
            question_type=q_type,
            difficulty=diff,
            question_count=q_count,
        )
        try:
            library.save_study_progress(
                document_id=doc_id,
                owner_id=current_user["id"],
                progress_data={
                    "exam_state": {
                        "examData": exam_response,
                        "examPhase": "taking",
                        "currentIndex": 0,
                        "userAnswers": {},
                        "isSubmitted": False,
                    },
                    "active_tab": "exam",
                },
            )
        except Exception as p_err:
            logger.warning(f"[API /api/pdf/exam] Failed to auto-save exam progress for {doc_id}: {p_err}")
        return exam_response
    except ValueError as val_err:
        err_msg = str(val_err)
        # Check if error is due to non-existent document
        if "no indexed document found" in err_msg.lower() or "contains no pages" in err_msg.lower():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=err_msg,
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=err_msg,
        )
    except RuntimeError as run_err:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(run_err),
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"An unexpected error occurred during exam generation: {str(exc)}",
        )


@app.on_event("startup")
def on_startup():
    library.init_database()


@app.get("/api/pdf/library")
def get_saved_library(
    search: Optional[str] = Query(None, description="Search query to filter documents by title or filename"),
    sort_by: Optional[str] = Query("recent_studied", description="Sort by: 'recent_studied', 'recent_uploaded', or 'title'"),
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    """
    Lists saved PDF documents in the library with study progress summary and sorting.
    """
    try:
        documents = library.list_documents(
            owner_id=current_user["id"],
            search=search,
            sort_by=sort_by or "recent_studied",
        )
        return {
            "documents": documents,
            "total": len(documents),
        }
    except Exception as exc:
        logger.error(f"[API /api/pdf/library] Error listing documents: {exc}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to list library documents: {str(exc)}",
        )


@app.get("/api/pdf/library/{document_id}")
def get_library_document(
    document_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    """
    Returns full document details, extracted text pages, and restored study progress.
    Updates the document's last_studied_at timestamp.
    """
    doc_id = document_id.strip()
    if not doc_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="document_id cannot be empty.",
        )

    doc_meta = library.get_document(doc_id, current_user["id"])
    if not doc_meta:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No saved document found with ID '{doc_id}'.",
        )

    # Touch last_studied_at
    library.update_last_studied(doc_id, current_user["id"])

    # Retrieve full extracted pages for the workspace viewer
    try:
        extracted_data = get_document_full_pages(doc_id)
    except Exception as exc:
        logger.warning(f"[API /api/pdf/library/{doc_id}] Could not fetch full pages: {exc}")
        extracted_data = {
            "document_id": doc_id,
            "filename": doc_meta.get("original_filename", "document.pdf"),
            "total_pages": doc_meta.get("page_count", 1),
            "pages": [],
            "has_extractable_text": True,
        }

    # Retrieve persistent study progress
    progress = library.get_study_progress(doc_id, current_user["id"]) or {
        "document_id": doc_id,
        "last_page": 1,
        "scroll_position": 0,
        "notes_markdown": "",
        "notes_source_pages": [],
        "notes_style": "study",
        "selected_section": None,
        "exam_state": None,
        "doubt_messages": [],
        "active_tab": "notes",
    }

    return {
        "document": {
            key: value for key, value in doc_meta.items() if key != "storage_path"
        } | {"has_original_pdf": bool(doc_meta.get("storage_path"))},
        "extracted_data": {
            "filename": extracted_data.get("filename") or doc_meta.get("original_filename"),
            "title": doc_meta.get("title"),
            "total_pages": extracted_data.get("total_pages") or doc_meta.get("page_count", 1),
            "pages": extracted_data.get("pages", []),
            "has_extractable_text": len(extracted_data.get("pages", [])) > 0,
            "document_id": doc_id,
            "total_chunks": 0,
            "has_original_pdf": bool(doc_meta.get("storage_path")),
        },
        "progress": progress,
    }


@app.patch("/api/pdf/library/{document_id}/rename")
def rename_library_document(
    document_id: str,
    request: RenameDocumentRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    """
    Renames a document title in the library.
    """
    doc_id = document_id.strip()
    new_title = request.title.strip()
    if not doc_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="document_id cannot be empty.",
        )
    if not new_title:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Title cannot be empty.",
        )

    try:
        updated_doc = library.rename_document(doc_id, new_title, current_user["id"])
        if not updated_doc:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Document with ID '{doc_id}' not found.",
            )
        return {
            key: value for key, value in updated_doc.items() if key != "storage_path"
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to rename document: {str(exc)}",
        )


@app.delete("/api/pdf/library/{document_id}")
def delete_library_document(
    document_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    """
    Deletes a document and its associated extracted text, vector chunks, and study progress.
    """
    doc_id = document_id.strip()
    if not doc_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="document_id cannot be empty.",
        )

    try:
        doc_meta = library.get_document(doc_id, current_user["id"])
        if not doc_meta:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Document with ID '{doc_id}' not found.",
            )
        if doc_meta.get("storage_path"):
            storage.delete_pdf(doc_meta["storage_path"], current_user["id"], doc_id)

        existed = library.delete_document(doc_id, current_user["id"])
        if not existed:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Document with ID '{doc_id}' not found.",
            )
        return {
            "success": True,
            "document_id": doc_id,
            "message": "Document and all associated study data successfully deleted.",
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to delete document: {str(exc)}",
        )


@app.post("/api/pdf/library/{document_id}/study")
def touch_library_document_study(
    document_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    """
    Updates the last_studied_at timestamp for a document.
    """
    doc_id = document_id.strip()
    if not doc_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="document_id cannot be empty.")
    doc = library.get_document(doc_id, current_user["id"])
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Document '{doc_id}' not found.")
    library.update_last_studied(doc_id, current_user["id"])
    return {"success": True, "document_id": doc_id}


@app.get("/api/pdf/library/{document_id}/progress")
def get_document_progress_endpoint(
    document_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    """
    Retrieves saved study progress (active tab, notes, exam state, doubt messages) for a document.
    """
    doc_id = document_id.strip()
    if not doc_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="document_id cannot be empty.")
    doc = library.get_document(doc_id, current_user["id"])
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    progress = library.get_study_progress(doc_id, current_user["id"])
    if not progress:
        return {
            "document_id": doc_id,
            "last_page": 1,
            "scroll_position": 0,
            "notes_markdown": "",
            "notes_source_pages": [],
            "notes_style": "study",
            "selected_section": None,
            "exam_state": None,
            "doubt_messages": [],
            "active_tab": "notes",
        }
    return progress


@app.put("/api/pdf/library/{document_id}/progress")
def update_document_progress_endpoint(
    document_id: str,
    request: ProgressUpdateRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    """
    Persists updated study progress (page, scroll, notes, exam state, doubt messages) for a document.
    """
    doc_id = document_id.strip()
    if not doc_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="document_id cannot be empty.")

    doc = library.get_document(doc_id, current_user["id"])
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Document '{doc_id}' not found.")

    progress_payload = request.dict(exclude_unset=True)
    try:
        updated_progress = library.save_study_progress(
            doc_id,
            owner_id=current_user["id"],
            progress_data=progress_payload,
        )
        return updated_progress
    except Exception as exc:
        logger.error(f"[API /api/pdf/library/{doc_id}/progress] Save error: {exc}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to save study progress: {str(exc)}",
        )

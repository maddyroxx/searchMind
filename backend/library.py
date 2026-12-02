import json
import logging
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from rag import get_chroma_collection

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("searchmind.library")

BACKEND_DIR = Path(__file__).resolve().parent
DB_PATH = BACKEND_DIR / "library.db"
EXTRACTED_DOCS_DIR = BACKEND_DIR / "extracted_docs"


def get_db_connection() -> sqlite3.Connection:
    """Creates a connection to the SQLite database with WAL mode and row factory."""
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    return conn


def init_database() -> None:
    """Initializes tables and scans existing extracted_docs to register previously uploaded files."""
    conn = get_db_connection()
    try:
        with conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS documents (
                    document_id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    original_filename TEXT NOT NULL,
                    upload_date TEXT NOT NULL,
                    page_count INTEGER NOT NULL DEFAULT 1,
                    last_studied_at TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    storage_path TEXT
                );
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS study_progress (
                    document_id TEXT PRIMARY KEY,
                    last_page INTEGER DEFAULT 1,
                    scroll_position REAL DEFAULT 0,
                    notes_markdown TEXT,
                    notes_source_pages TEXT,
                    notes_style TEXT DEFAULT 'study',
                    selected_section TEXT,
                    exam_state TEXT,
                    doubt_messages TEXT,
                    active_tab TEXT DEFAULT 'notes',
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (document_id) REFERENCES documents (document_id) ON DELETE CASCADE
                );
                """
            )
            document_columns = {
                row["name"] for row in conn.execute("PRAGMA table_info(documents);")
            }
            if "owner_id" not in document_columns:
                conn.execute("ALTER TABLE documents ADD COLUMN owner_id TEXT;")
            if "storage_path" not in document_columns:
                conn.execute("ALTER TABLE documents ADD COLUMN storage_path TEXT;")

            progress_columns = {
                row["name"] for row in conn.execute("PRAGMA table_info(study_progress);")
            }
            if "owner_id" not in progress_columns:
                conn.execute("ALTER TABLE study_progress ADD COLUMN owner_id TEXT;")

            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_documents_owner_id ON documents(owner_id);"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_study_progress_owner_id ON study_progress(owner_id);"
            )
        logger.info("[Library DB] Schema initialized successfully.")

        # Migrate/register any pre-existing files in extracted_docs
        _sync_existing_extracted_docs(conn)
    finally:
        conn.close()


def _sync_existing_extracted_docs(conn: sqlite3.Connection) -> None:
    """Discovers unindexed files in extracted_docs and adds them to documents and study_progress."""
    if not EXTRACTED_DOCS_DIR.exists():
        return

    json_files = list(EXTRACTED_DOCS_DIR.glob("*.json"))
    if not json_files:
        return

    existing_ids = set()
    cursor = conn.cursor()
    cursor.execute("SELECT document_id FROM documents;")
    for row in cursor.fetchall():
        existing_ids.add(row["document_id"])

    new_count = 0
    now_iso = datetime.now(timezone.utc).isoformat()

    for jf in json_files:
        doc_id = jf.stem
        if doc_id in existing_ids:
            continue

        try:
            with open(jf, "r", encoding="utf-8") as f:
                doc_data = json.load(f)

            orig_filename = doc_data.get("filename") or f"{doc_id}.pdf"
            title = orig_filename
            if title.lower().endswith(".pdf"):
                title = title[:-4]

            pages = doc_data.get("pages", [])
            total_pages = doc_data.get("total_pages", len(pages))

            try:
                mtime = os.path.getmtime(jf)
                file_time_iso = datetime.fromtimestamp(mtime, tz=timezone.utc).isoformat()
            except Exception:
                file_time_iso = now_iso

            with conn:
                conn.execute(
                    """
                    INSERT INTO documents (
                        document_id, title, original_filename, upload_date,
                        page_count, last_studied_at, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (doc_id, title, orig_filename, file_time_iso, total_pages, file_time_iso, file_time_iso, file_time_iso),
                )
                conn.execute(
                    """
                    INSERT INTO study_progress (
                        document_id, last_page, scroll_position, active_tab, updated_at
                    ) VALUES (?, ?, ?, ?, ?)
                    """,
                    (doc_id, 1, 0, "notes", file_time_iso),
                )
            new_count += 1
            existing_ids.add(doc_id)
        except Exception as exc:
            logger.warning(f"[Library DB] Failed to auto-sync pre-existing document {jf.name}: {exc}")

    if new_count > 0:
        logger.info(f"[Library DB] Synced {new_count} pre-existing document(s) into database.")


def register_document(
    document_id: str,
    filename: str,
    page_count: int,
    owner_id: str,
    storage_path: str,
    title: Optional[str] = None,
) -> Dict[str, Any]:
    """Registers a freshly uploaded PDF document into the database."""
    now_iso = datetime.now(timezone.utc).isoformat()
    clean_title = title.strip() if title and title.strip() else filename
    if clean_title.lower().endswith(".pdf"):
        clean_title = clean_title[:-4]

    conn = get_db_connection()
    try:
        with conn:
            conn.execute(
                """
                INSERT INTO documents (
                    document_id, title, original_filename, upload_date,
                    page_count, last_studied_at, created_at, updated_at, owner_id, storage_path
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(document_id) DO NOTHING;
                """,
                (
                    document_id, clean_title, filename, now_iso, page_count,
                    now_iso, now_iso, now_iso, owner_id, storage_path,
                ),
            )
            conn.execute(
                """
                INSERT INTO study_progress (
                    document_id, last_page, scroll_position, active_tab, updated_at, owner_id
                ) VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(document_id) DO NOTHING;
                """,
                (document_id, 1, 0, "notes", now_iso, owner_id),
            )
        document = get_document(document_id, owner_id)
        if document is None:
            raise ValueError("Document ID already exists and cannot be reassigned.")
        return document
    finally:
        conn.close()


def list_documents(
    owner_id: str,
    search: Optional[str] = None,
    sort_by: str = "recent_studied",
) -> List[Dict[str, Any]]:
    """Lists saved documents with progress summaries and flexible sorting."""
    conn = get_db_connection()
    try:
        query = """
            SELECT 
                d.document_id,
                d.title,
                d.original_filename,
                d.upload_date,
                d.page_count,
                d.last_studied_at,
                d.created_at,
                d.updated_at,
                d.storage_path,
                p.last_page,
                p.active_tab,
                CASE WHEN p.notes_markdown IS NOT NULL AND length(p.notes_markdown) > 0 THEN 1 ELSE 0 END AS has_notes,
                p.notes_source_pages,
                p.exam_state,
                p.doubt_messages
            FROM documents d
            LEFT JOIN study_progress p
                ON d.document_id = p.document_id AND p.owner_id = d.owner_id
            WHERE d.owner_id = ?
        """
        params = [owner_id]
        if search and search.strip():
            query += " AND (d.title LIKE ? OR d.original_filename LIKE ?)"
            term = f"%{search.strip()}%"
            params.extend([term, term])

        # Sorting logic
        if sort_by == "recent_uploaded":
            query += " ORDER BY d.upload_date DESC"
        elif sort_by == "title":
            query += " ORDER BY LOWER(d.title) ASC"
        else:  # default 'recent_studied'
            query += " ORDER BY d.last_studied_at DESC"

        cursor = conn.cursor()
        cursor.execute(query, params)
        rows = cursor.fetchall()

        results = []
        for r in rows:
            exam_q_count = 0
            exam_submitted = False
            if r["exam_state"]:
                try:
                    exam_obj = json.loads(r["exam_state"])
                    questions = exam_obj.get("questions") or exam_obj.get("examData", {}).get("questions") or []
                    exam_q_count = len(questions)
                    exam_submitted = bool(exam_obj.get("isSubmitted") or exam_obj.get("is_submitted"))
                except Exception:
                    pass

            doubt_count = 0
            if r["doubt_messages"]:
                try:
                    doubts = json.loads(r["doubt_messages"])
                    doubt_count = len(doubts)
                except Exception:
                    pass

            results.append({
                "document_id": r["document_id"],
                "title": r["title"],
                "original_filename": r["original_filename"],
                "upload_date": r["upload_date"],
                "page_count": r["page_count"],
                "last_studied_at": r["last_studied_at"],
                "created_at": r["created_at"],
                "updated_at": r["updated_at"],
                "last_page": r["last_page"] or 1,
                "active_tab": r["active_tab"] or "notes",
                "has_notes": bool(r["has_notes"]),
                "exam_questions_count": exam_q_count,
                "exam_submitted": exam_submitted,
                "doubt_messages_count": doubt_count,
                "has_original_pdf": bool(r["storage_path"]),
            })
        return results
    finally:
        conn.close()


def get_document(document_id: str, owner_id: str) -> Optional[Dict[str, Any]]:
    """Fetches a single document's metadata."""
    conn = get_db_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT document_id, title, original_filename, upload_date, page_count,
                   last_studied_at, created_at, updated_at, storage_path
            FROM documents WHERE document_id = ? AND owner_id = ?;
            """,
            (document_id, owner_id),
        )
        row = cursor.fetchone()
        if not row:
            return None
        return dict(row)
    finally:
        conn.close()


def rename_document(document_id: str, new_title: str, owner_id: str) -> Optional[Dict[str, Any]]:
    """Renames a document title."""
    clean_title = new_title.strip()
    if not clean_title:
        raise ValueError("Document title cannot be empty.")

    now_iso = datetime.now(timezone.utc).isoformat()
    conn = get_db_connection()
    try:
        with conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                UPDATE documents
                SET title = ?, updated_at = ?
                WHERE document_id = ? AND owner_id = ?;
                """,
                (clean_title, now_iso, document_id, owner_id),
            )
            if cursor.rowcount == 0:
                return None
        return get_document(document_id, owner_id)
    finally:
        conn.close()


def update_last_studied(document_id: str, owner_id: str) -> None:
    """Updates the last_studied_at timestamp for a document."""
    now_iso = datetime.now(timezone.utc).isoformat()
    conn = get_db_connection()
    try:
        with conn:
            conn.execute(
                "UPDATE documents SET last_studied_at = ?, updated_at = ? WHERE document_id = ? AND owner_id = ?;",
                (now_iso, now_iso, document_id, owner_id),
            )
    finally:
        conn.close()


def delete_document(document_id: str, owner_id: str) -> bool:
    """
    Deletes a document and cleans up all associated resources safely:
    1. Removes database rows from documents & study_progress (via foreign key CASCADE).
    2. Removes backend/extracted_docs/{document_id}.json if present.
    3. Deletes vectorized chunks from ChromaDB for this document_id.
    """
    conn = get_db_connection()
    doc_existed = False
    try:
        with conn:
            cursor = conn.cursor()
            cursor.execute(
                "DELETE FROM documents WHERE document_id = ? AND owner_id = ?;",
                (document_id, owner_id),
            )
            doc_existed = cursor.rowcount > 0
    finally:
        conn.close()

    if not doc_existed:
        return False

    # Clean up extracted JSON file
    json_path = EXTRACTED_DOCS_DIR / f"{document_id}.json"
    if json_path.exists():
        try:
            json_path.unlink()
            logger.info(f"[Library] Removed extracted JSON file for {document_id}.")
        except Exception as exc:
            logger.warning(f"[Library] Failed to remove extracted JSON for {document_id}: {exc}")

    # Clean up ChromaDB chunks
    try:
        collection = get_chroma_collection()
        collection.delete(where={"document_id": document_id})
        logger.info(f"[Library] Removed ChromaDB embeddings for {document_id}.")
    except Exception as exc:
        logger.warning(f"[Library] ChromaDB deletion warning for {document_id}: {exc}")

    return doc_existed


def get_study_progress(document_id: str, owner_id: str) -> Optional[Dict[str, Any]]:
    """Retrieves saved study progress for a document."""
    conn = get_db_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT document_id, last_page, scroll_position, notes_markdown,
                   notes_source_pages, notes_style, selected_section,
                   exam_state, doubt_messages, active_tab, updated_at
            FROM study_progress WHERE document_id = ? AND owner_id = ?;
            """,
            (document_id, owner_id),
        )
        row = cursor.fetchone()
        if not row:
            return None

        # Parse JSON fields
        notes_source_pages = []
        if row["notes_source_pages"]:
            try:
                notes_source_pages = json.loads(row["notes_source_pages"])
            except Exception:
                pass

        exam_state = None
        if row["exam_state"]:
            try:
                exam_state = json.loads(row["exam_state"])
            except Exception:
                pass

        doubt_messages = []
        if row["doubt_messages"]:
            try:
                doubt_messages = json.loads(row["doubt_messages"])
            except Exception:
                pass

        return {
            "document_id": row["document_id"],
            "last_page": row["last_page"] or 1,
            "scroll_position": row["scroll_position"] or 0,
            "notes_markdown": row["notes_markdown"] or "",
            "notes_source_pages": notes_source_pages,
            "notes_style": row["notes_style"] or "study",
            "selected_section": row["selected_section"],
            "exam_state": exam_state,
            "doubt_messages": doubt_messages,
            "active_tab": row["active_tab"] or "notes",
            "updated_at": row["updated_at"],
        }
    finally:
        conn.close()


def save_study_progress(
    document_id: str,
    owner_id: str,
    progress_data: Dict[str, Any],
) -> Dict[str, Any]:
    """Updates study progress and marks document as recently studied."""
    now_iso = datetime.now(timezone.utc).isoformat()
    conn = get_db_connection()
    try:
        owner_cursor = conn.execute(
            "SELECT document_id FROM documents WHERE document_id = ? AND owner_id = ?;",
            (document_id, owner_id),
        )
        if owner_cursor.fetchone() is None:
            raise ValueError("Document not found for this owner.")

        # Check if progress record exists
        cursor = conn.cursor()
        cursor.execute(
            "SELECT document_id FROM study_progress WHERE document_id = ? AND owner_id = ?;",
            (document_id, owner_id),
        )
        exists = cursor.fetchone() is not None

        last_page = progress_data.get("last_page")
        scroll_position = progress_data.get("scroll_position")
        notes_markdown = progress_data.get("notes_markdown")
        notes_source_pages = progress_data.get("notes_source_pages")
        notes_style = progress_data.get("notes_style")
        selected_section = progress_data.get("selected_section")
        exam_state = progress_data.get("exam_state")
        doubt_messages = progress_data.get("doubt_messages")
        active_tab = progress_data.get("active_tab")

        # Serialize JSON if provided
        notes_source_pages_str = json.dumps(notes_source_pages) if notes_source_pages is not None else None
        exam_state_str = json.dumps(exam_state) if exam_state is not None else None
        doubt_messages_str = json.dumps(doubt_messages) if doubt_messages is not None else None

        with conn:
            if not exists:
                conn.execute(
                    """
                    INSERT INTO study_progress (
                        document_id, last_page, scroll_position, notes_markdown,
                        notes_source_pages, notes_style, selected_section,
                        exam_state, doubt_messages, active_tab, updated_at, owner_id
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                    """,
                    (
                        document_id,
                        last_page or 1,
                        scroll_position or 0,
                        notes_markdown,
                        notes_source_pages_str,
                        notes_style or "study",
                        selected_section,
                        exam_state_str,
                        doubt_messages_str,
                        active_tab or "notes",
                        now_iso,
                        owner_id,
                    ),
                )
            else:
                # Dynamic update of non-None fields
                updates = ["updated_at = ?"]
                values = [now_iso]

                if last_page is not None:
                    updates.append("last_page = ?")
                    values.append(last_page)
                if scroll_position is not None:
                    updates.append("scroll_position = ?")
                    values.append(scroll_position)
                if notes_markdown is not None:
                    updates.append("notes_markdown = ?")
                    values.append(notes_markdown)
                if notes_source_pages is not None:
                    updates.append("notes_source_pages = ?")
                    values.append(notes_source_pages_str)
                if notes_style is not None:
                    updates.append("notes_style = ?")
                    values.append(notes_style)
                if selected_section is not None:
                    updates.append("selected_section = ?")
                    values.append(selected_section)
                if exam_state is not None:
                    updates.append("exam_state = ?")
                    values.append(exam_state_str)
                if doubt_messages is not None:
                    updates.append("doubt_messages = ?")
                    values.append(doubt_messages_str)
                if active_tab is not None:
                    updates.append("active_tab = ?")
                    values.append(active_tab)

                values.extend([document_id, owner_id])
                conn.execute(
                    f"UPDATE study_progress SET {', '.join(updates)} WHERE document_id = ? AND owner_id = ?;",
                    values,
                )

            # Update document's last_studied_at
            conn.execute(
                "UPDATE documents SET last_studied_at = ?, updated_at = ? WHERE document_id = ? AND owner_id = ?;",
                (now_iso, now_iso, document_id, owner_id),
            )

        return get_study_progress(document_id, owner_id)  # type: ignore
    finally:
        conn.close()

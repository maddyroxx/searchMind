import sqlite3
import sys
from io import BytesIO
from urllib.error import HTTPError
from pathlib import Path

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent))

import auth
import library
import main
import notes
import rag
import storage


@pytest.fixture
def api(monkeypatch, tmp_path):
    monkeypatch.setattr(library, "DB_PATH", tmp_path / "library.db")
    monkeypatch.setattr(library, "EXTRACTED_DOCS_DIR", tmp_path / "extracted_docs")
    library.EXTRACTED_DOCS_DIR.mkdir()
    library.init_database()

    def verify_token(token):
        if token not in {"user-a-token", "user-b-token"}:
            raise HTTPException(status_code=401, detail="Invalid or expired authentication session.")
        return {"id": token.removesuffix("-token"), "email": f"{token[:-6]}@example.com"}

    monkeypatch.setattr(auth, "verify_access_token", verify_token)
    with TestClient(main.app) as client:
        yield client


def bearer(user):
    return {"Authorization": f"Bearer {user}-token"}


def add_document(owner_id, document_id="owned-pdf"):
    library.register_document(
        document_id=document_id,
        filename=f"{document_id}.pdf",
        page_count=2,
        owner_id=owner_id,
        storage_path=f"{owner_id}/{document_id}/{document_id}.pdf",
    )
    library.save_study_progress(
        document_id=document_id,
        owner_id=owner_id,
        progress_data={
            "notes_markdown": "private notes",
            "exam_state": {"questions": [{"question": "private exam"}]},
            "doubt_messages": [{"role": "user", "content": "private doubt"}],
            "last_page": 2,
        },
    )


def test_missing_invalid_and_valid_sessions(api):
    assert api.get("/api/pdf/library").status_code == 401
    assert api.get("/api/pdf/library", headers=bearer("invalid")).status_code == 401
    response = api.get("/api/auth/me", headers=bearer("user-a"))
    assert response.status_code == 200
    assert response.json() == {"id": "user-a", "email": "user-a@example.com"}


def test_supabase_rejects_expired_access_tokens(monkeypatch):
    class ExpiredResponse:
        def __enter__(self):
            raise HTTPError("https://example.supabase.co/auth/v1/user", 401, "expired", {}, None)

        def __exit__(self, *_args):
            return False

    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "public-anon-key")
    monkeypatch.setattr(auth, "urlopen", lambda *_args, **_kwargs: ExpiredResponse())
    with pytest.raises(HTTPException) as error:
        auth.verify_access_token("expired-token")
    assert error.value.status_code == 401


def test_owner_can_use_library_pdf_features_and_saved_progress(api, monkeypatch):
    add_document("user-a")
    add_document("user-b", "other-pdf")

    listed = api.get("/api/pdf/library", headers=bearer("user-a")).json()
    assert [doc["document_id"] for doc in listed["documents"]] == ["owned-pdf"]
    assert listed["documents"][0]["has_original_pdf"] is True

    opened = api.get("/api/pdf/library/owned-pdf", headers=bearer("user-a"))
    assert opened.status_code == 200
    assert opened.json()["progress"]["notes_markdown"] == "private notes"
    assert opened.json()["document"]["has_original_pdf"] is True
    assert "storage_path" not in opened.json()["document"]

    monkeypatch.setattr(
        main,
        "retrieve_relevant_chunks",
        lambda **_kwargs: {"results": [{"text": "source", "page_number": 1}], "mode": "test"},
    )
    monkeypatch.setattr(main, "generate_rag_answer", lambda **_kwargs: "grounded answer")
    ask = api.post(
        "/api/pdf/ask",
        headers=bearer("user-a"),
        json={"document_id": "owned-pdf", "question": "Explain this."},
    )
    assert ask.status_code == 200
    assert ask.json()["answer"] == "grounded answer"

    monkeypatch.setattr(
        main,
        "generate_document_notes",
        lambda **_kwargs: {
            "document_id": "owned-pdf",
            "notes_markdown": "generated notes",
            "source_pages": [1],
        },
    )
    notes = api.post(
        "/api/pdf/notes",
        headers=bearer("user-a"),
        json={"document_id": "owned-pdf"},
    )
    assert notes.status_code == 200

    monkeypatch.setattr(
        main,
        "generate_exam_questions",
        lambda **_kwargs: {"document_id": "owned-pdf", "questions": [{"question": "generated"}]},
    )
    exam = api.post(
        "/api/pdf/exam",
        headers=bearer("user-a"),
        json={"document_id": "owned-pdf"},
    )
    assert exam.status_code == 200

    saved = api.get("/api/pdf/library/owned-pdf/progress", headers=bearer("user-a"))
    assert saved.status_code == 200
    assert saved.json()["notes_markdown"] == "generated notes"
    assert saved.json()["exam_state"]["examData"]["questions"][0]["question"] == "generated"
    assert saved.json()["doubt_messages"] == [{"role": "user", "content": "private doubt"}]


def test_uploaded_pdf_is_registered_to_authenticated_owner(api, monkeypatch):
    class FakePdf:
        def __len__(self):
            return 1

        def __getitem__(self, _index):
            return object()

        def close(self):
            pass

    monkeypatch.setattr(main.fitz, "open", lambda **_kwargs: FakePdf())
    monkeypatch.setattr(main, "extract_page_text_with_tables", lambda _page: "extracted page")
    indexed = {}
    extracted = {}
    storage_uploads = []

    def fake_index(**kwargs):
        indexed.update(kwargs)
        return {"document_id": "new-owned-pdf", "total_chunks": 1}

    monkeypatch.setattr(main, "index_pdf_chunks", fake_index)
    monkeypatch.setattr(main, "save_extracted_document", lambda **kwargs: extracted.update(kwargs))
    monkeypatch.setattr(
        main.storage,
        "upload_pdf",
        lambda **kwargs: storage_uploads.append(kwargs) or "user-a/new-owned-pdf/lecture.pdf",
    )

    response = api.post(
        "/api/pdf/upload",
        headers=bearer("user-a"),
        files={"file": ("lecture.pdf", b"pdf bytes", "application/pdf")},
    )
    assert response.status_code == 200
    assert indexed["owner_id"] == "user-a"
    assert extracted["owner_id"] == "user-a"
    assert storage_uploads[0]["owner_id"] == "user-a"
    assert storage_uploads[0]["pdf_bytes"] == b"pdf bytes"
    assert library.get_document("new-owned-pdf", "user-a") is not None
    assert library.get_document("new-owned-pdf", "user-b") is None
    assert library.get_document("new-owned-pdf", "user-a")["storage_path"] == (
        "user-a/new-owned-pdf/lecture.pdf"
    )


def test_scanned_pdf_is_stored_even_when_text_extraction_is_empty(api, monkeypatch):
    class FakePdf:
        def __len__(self):
            return 1

        def __getitem__(self, _index):
            return object()

        def close(self):
            pass

    monkeypatch.setattr(main.fitz, "open", lambda **_kwargs: FakePdf())
    monkeypatch.setattr(main, "extract_page_text_with_tables", lambda _page: "")
    monkeypatch.setattr(
        main.storage,
        "upload_pdf",
        lambda **kwargs: f"user-a/{kwargs['document_id']}/scanned.pdf",
    )
    monkeypatch.setattr(
        main,
        "index_pdf_chunks",
        lambda **_kwargs: pytest.fail("Empty extracted text should not be indexed"),
    )

    response = api.post(
        "/api/pdf/upload",
        headers=bearer("user-a"),
        files={"file": ("scanned.pdf", b"pdf bytes", "application/pdf")},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["document_id"]
    assert data["has_extractable_text"] is False
    assert data["has_original_pdf"] is True
    assert library.get_document(data["document_id"], "user-a")["storage_path"] == (
        f"user-a/{data['document_id']}/scanned.pdf"
    )


def test_extracted_text_and_vector_chunks_record_the_owner(monkeypatch, tmp_path):
    extracted_dir = tmp_path / "extracted"
    extracted_dir.mkdir()
    monkeypatch.setattr(notes, "EXTRACTED_DOCS_DIR", extracted_dir)
    notes.save_extracted_document(
        "owned-artifact",
        "lecture.pdf",
        [{"page_number": 1, "text": "lesson text"}],
        owner_id="user-a",
    )
    saved_data = (extracted_dir / "owned-artifact.json").read_text(encoding="utf-8")
    assert '"owner_id": "user-a"' in saved_data

    class FakeEmbeddingModel:
        def encode(self, texts, show_progress_bar=False):
            class Embeddings(list):
                def tolist(self):
                    return list(self)

            return Embeddings([[0.1] for _ in texts])

    class FakeCollection:
        metadatas = []

        def add(self, *, metadatas, **_kwargs):
            self.metadatas = metadatas

    collection = FakeCollection()
    monkeypatch.setattr(rag, "get_embedding_model", lambda: FakeEmbeddingModel())
    monkeypatch.setattr(rag, "get_chroma_collection", lambda: collection)
    rag.index_pdf_chunks(
        "lecture.pdf",
        [{"page_number": 1, "text": "This is document content for ownership indexing."}],
        owner_id="user-a",
    )
    assert collection.metadatas
    assert all(item["owner_id"] == "user-a" for item in collection.metadatas)


def test_original_pdf_download_is_owner_scoped(api, monkeypatch):
    add_document("user-a")
    downloads = []
    monkeypatch.setattr(
        main.storage,
        "download_pdf",
        lambda path, owner_id, document_id: downloads.append((path, owner_id, document_id))
        or b"%PDF-1.7 private bytes",
    )

    own_response = api.get("/api/pdf/library/owned-pdf/file", headers=bearer("user-a"))
    assert own_response.status_code == 200
    assert own_response.content == b"%PDF-1.7 private bytes"
    assert own_response.headers["content-type"] == "application/pdf"
    assert own_response.headers["cache-control"] == "private, no-store"
    assert downloads == [("user-a/owned-pdf/owned-pdf.pdf", "user-a", "owned-pdf")]

    other_response = api.get("/api/pdf/library/owned-pdf/file", headers=bearer("user-b"))
    assert other_response.status_code == 404
    assert len(downloads) == 1


def test_original_pdf_delete_is_owner_scoped(api, monkeypatch):
    add_document("user-a")
    deleted = []
    monkeypatch.setattr(
        main.storage,
        "delete_pdf",
        lambda path, owner_id, document_id: deleted.append((path, owner_id, document_id)),
    )

    other_response = api.delete("/api/pdf/library/owned-pdf", headers=bearer("user-b"))
    assert other_response.status_code == 404
    assert deleted == []
    assert library.get_document("owned-pdf", "user-a") is not None

    own_response = api.delete("/api/pdf/library/owned-pdf", headers=bearer("user-a"))
    assert own_response.status_code == 200
    assert deleted == [("user-a/owned-pdf/owned-pdf.pdf", "user-a", "owned-pdf")]


def test_storage_rejects_paths_outside_verified_user_document(monkeypatch):
    for path in (
        "user-b/doc-1/file.pdf",
        "user-a/other-doc/file.pdf",
        "user-a/doc-1/../other-doc/file.pdf",
        "user-a/doc-1/..\\other-doc\\file.pdf",
    ):
        with pytest.raises(HTTPException) as error:
            storage.download_pdf(path, "user-a", "doc-1")
        assert error.value.status_code == 404
        with pytest.raises(HTTPException) as error:
            storage.delete_pdf(path, "user-a", "doc-1")
        assert error.value.status_code == 404


def test_storage_upload_uses_private_bucket_and_verified_user_path(monkeypatch):
    class Response:
        def __init__(self, content=b""):
            self.content = content

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def read(self):
            return self.content

    requests = []
    responses = iter([
        Response(b'{"id":"user-pdfs","public":false}'),
        Response(),
    ])

    def fake_urlopen(request, timeout):
        requests.append(request)
        assert timeout == 30
        return next(responses)

    monkeypatch.setenv("SUPABASE_URL", "https://project.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "backend-secret")
    monkeypatch.setattr(storage, "urlopen", fake_urlopen)

    path = storage.upload_pdf("verified-user", "doc-id", "../lecture #1.pdf", b"pdf")

    assert path == "verified-user/doc-id/lecture 1.pdf"
    assert requests[0].get_method() == "GET"
    assert requests[1].get_method() == "POST"
    assert requests[1].full_url.endswith(
        "/storage/v1/object/user-pdfs/verified-user/doc-id/lecture%201.pdf"
    )
    assert requests[1].get_header("Authorization") == "Bearer backend-secret"
    assert requests[1].get_header("X-upsert") == "false"
    assert requests[1].data == b"pdf"


def test_storage_creates_bucket_as_private_and_rejects_public_bucket(monkeypatch):
    class Response:
        def __init__(self, content=b""):
            self.content = content

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def read(self):
            return self.content

    requests = []
    responses = iter([
        HTTPError(
            "https://project.supabase.co/storage/v1/bucket/user-pdfs",
            404,
            "missing",
            {},
            BytesIO(b'{"code":"BucketNotFound","message":"Bucket not found"}'),
        ),
        Response(),
        Response(b'{"id":"user-pdfs","public":false}'),
        Response(),
    ])

    def create_bucket_urlopen(request, timeout):
        requests.append(request)
        response = next(responses)
        if isinstance(response, HTTPError):
            raise response
        return response

    monkeypatch.setenv("SUPABASE_URL", "https://project.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "backend-secret")
    monkeypatch.setattr(storage, "urlopen", create_bucket_urlopen)

    storage.upload_pdf("user-a", "doc", "notes.pdf", b"pdf")
    assert requests[1].get_method() == "POST"
    assert b'"public": false' in requests[1].data

    monkeypatch.setattr(
        storage,
        "urlopen",
        lambda *_args, **_kwargs: Response(b'{"id":"user-pdfs","public":true}'),
    )
    with pytest.raises(HTTPException) as error:
        storage.upload_pdf("user-a", "doc-2", "notes.pdf", b"pdf")
    assert error.value.status_code == 503


def test_storage_provider_error_logs_safe_status_code_and_message(monkeypatch, caplog):
    provider_body = (
        b'{"statusCode":"400","code":"InvalidKey",'
        b'"message":"Invalid object name. Bearer test-token-value '
        b'SUPABASE_KEY=not-a-real-key"}'
    )
    error = HTTPError(
        "https://project.supabase.co/storage/v1/object/user-pdfs/user/doc/file.pdf",
        400,
        "Bad Request",
        {},
        BytesIO(provider_body),
    )
    monkeypatch.setattr(storage, "urlopen", lambda *_args, **_kwargs: (_ for _ in ()).throw(error))

    with caplog.at_level("ERROR", logger="searchmind.storage"):
        with pytest.raises(storage.SupabaseStorageError) as caught:
            storage._request(
                "https://project.supabase.co/storage/v1/object/user-pdfs/user/doc/file.pdf",
                "POST",
                "service-role-secret",
                b"private pdf bytes",
                "application/pdf",
            )

    assert caught.value.status_code == 502
    assert caught.value.provider_status == 400
    assert caught.value.provider_code == "InvalidKey"
    assert "Invalid object name" in caplog.text
    assert "InvalidKey" in caplog.text
    assert "status=400" in caplog.text
    assert "Bearer test-token-value" not in caplog.text
    assert "not-a-real-key" not in caplog.text
    assert "service-role-secret" not in caplog.text
    assert "private pdf bytes" not in caplog.text
    assert "user/doc/file.pdf" not in caplog.text


def test_storage_maps_provider_file_size_rejection_to_413(monkeypatch):
    error = HTTPError(
        "https://project.supabase.co/storage/v1/object/user-pdfs/user/doc/file.pdf",
        413,
        "Payload Too Large",
        {},
        BytesIO(b'{"statusCode":"413","message":"File size limit exceeded"}'),
    )
    monkeypatch.setattr(storage, "urlopen", lambda *_args, **_kwargs: (_ for _ in ()).throw(error))

    with pytest.raises(storage.SupabaseStorageError) as caught:
        storage._request(
            "https://project.supabase.co/storage/v1/object/user-pdfs/user/doc/file.pdf",
            "POST",
            "service-role-secret",
            b"pdf",
            "application/pdf",
        )

    assert caught.value.status_code == 413
    assert caught.value.provider_status == 413


def test_upload_storage_failure_does_not_create_document(api, monkeypatch):
    monkeypatch.setattr(
        main.storage,
        "upload_pdf",
        lambda **_kwargs: (_ for _ in ()).throw(
            HTTPException(status_code=503, detail="Storage unavailable")
        ),
    )

    class FakePdf:
        def __len__(self):
            return 1

        def __getitem__(self, _index):
            return object()

        def close(self):
            pass

    monkeypatch.setattr(main.fitz, "open", lambda **_kwargs: FakePdf())
    monkeypatch.setattr(main, "extract_page_text_with_tables", lambda _page: "extracted page")
    response = api.post(
        "/api/pdf/upload",
        headers=bearer("user-a"),
        files={"file": ("lecture.pdf", b"pdf bytes", "application/pdf")},
    )
    assert response.status_code == 503
    assert api.get("/api/pdf/library", headers=bearer("user-a")).json()["documents"] == []


def test_failed_pdf_indexing_cleans_up_uploaded_storage_object(api, monkeypatch):
    class FakePdf:
        def __len__(self):
            return 1

        def __getitem__(self, _index):
            return object()

        def close(self):
            pass

    deleted = []
    monkeypatch.setattr(main.fitz, "open", lambda **_kwargs: FakePdf())
    monkeypatch.setattr(main, "extract_page_text_with_tables", lambda _page: "extracted page")
    monkeypatch.setattr(
        main.storage,
        "upload_pdf",
        lambda **kwargs: f"user-a/{kwargs['document_id']}/lecture.pdf",
    )
    monkeypatch.setattr(
        main,
        "index_pdf_chunks",
        lambda **_kwargs: (_ for _ in ()).throw(RuntimeError("index error")),
    )
    monkeypatch.setattr(
        main.storage,
        "delete_pdf",
        lambda path, owner_id, document_id: deleted.append((path, owner_id, document_id)),
    )

    response = api.post(
        "/api/pdf/upload",
        headers=bearer("user-a"),
        files={"file": ("lecture.pdf", b"pdf bytes", "application/pdf")},
    )
    assert response.status_code == 500
    assert len(deleted) == 1
    path, owner_id, document_id = deleted[0]
    assert path == f"{owner_id}/{document_id}/lecture.pdf"
    assert owner_id == "user-a"
    assert api.get("/api/pdf/library", headers=bearer("user-a")).json()["documents"] == []


def test_other_user_cannot_discover_or_mutate_document_or_progress(api, monkeypatch):
    add_document("user-a")
    headers = bearer("user-b")
    assert api.get("/api/pdf/library", headers=headers).json()["documents"] == []

    protected_gets = [
        "/api/pdf/library/owned-pdf",
        "/api/pdf/library/owned-pdf/progress",
    ]
    for path in protected_gets:
        assert api.get(path, headers=headers).status_code == 404

    assert api.patch(
        "/api/pdf/library/owned-pdf/rename",
        headers=headers,
        json={"title": "taken over"},
    ).status_code == 404
    assert api.delete("/api/pdf/library/owned-pdf", headers=headers).status_code == 404
    assert api.put(
        "/api/pdf/library/owned-pdf/progress",
        headers=headers,
        json={"notes_markdown": "overwritten"},
    ).status_code == 404
    assert api.post("/api/pdf/library/owned-pdf/study", headers=headers).status_code == 404

    monkeypatch.setattr(
        main,
        "retrieve_relevant_chunks",
        lambda **_kwargs: pytest.fail("Document retrieval ran before ownership validation"),
    )
    for path, body in [
        ("/api/pdf/retrieve", {"document_id": "owned-pdf", "question": "private"}),
        ("/api/pdf/ask", {"document_id": "owned-pdf", "question": "private"}),
        ("/api/pdf/notes", {"document_id": "owned-pdf"}),
        ("/api/pdf/exam", {"document_id": "owned-pdf"}),
    ]:
        assert api.post(path, headers=headers, json=body).status_code == 404

    assert library.get_document("owned-pdf", "user-a")["title"] == "owned-pdf"
    saved = library.get_study_progress("owned-pdf", "user-a")
    assert saved["notes_markdown"] == "private notes"
    assert saved["exam_state"]["questions"][0]["question"] == "private exam"
    assert saved["doubt_messages"][0]["content"] == "private doubt"


def test_legacy_ownerless_rows_survive_migration_but_are_not_exposed(api):
    connection = library.get_db_connection()
    try:
        with connection:
            connection.execute(
                """
                INSERT INTO documents (
                    document_id, title, original_filename, upload_date, page_count,
                    last_studied_at, created_at, updated_at, owner_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)
                """,
                ("legacy-pdf", "Legacy", "legacy.pdf", "date", 1, "date", "date", "date"),
            )
            connection.execute(
                """
                INSERT INTO study_progress (
                    document_id, last_page, updated_at, owner_id
                ) VALUES (?, ?, ?, NULL)
                """,
                ("legacy-pdf", 1, "date"),
            )
    finally:
        connection.close()

    for user in ("user-a", "user-b"):
        headers = bearer(user)
        assert "legacy-pdf" not in {
            item["document_id"]
            for item in api.get("/api/pdf/library", headers=headers).json()["documents"]
        }
        assert api.get("/api/pdf/library/legacy-pdf", headers=headers).status_code == 404

    connection = library.get_db_connection()
    try:
        row = connection.execute(
            "SELECT document_id, owner_id, storage_path FROM documents WHERE document_id = ?",
            ("legacy-pdf",),
        ).fetchone()
        assert row["document_id"] == "legacy-pdf"
        assert row["owner_id"] is None
    finally:
        connection.close()


def test_nullable_owner_migration_adds_columns_without_changing_document_ids(monkeypatch, tmp_path):
    old_db = tmp_path / "legacy.db"
    connection = sqlite3.connect(old_db)
    connection.executescript(
        """
        CREATE TABLE documents (
            document_id TEXT PRIMARY KEY, title TEXT NOT NULL, original_filename TEXT NOT NULL,
            upload_date TEXT NOT NULL, page_count INTEGER NOT NULL DEFAULT 1,
            last_studied_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        CREATE TABLE study_progress (
            document_id TEXT PRIMARY KEY, last_page INTEGER DEFAULT 1,
            scroll_position REAL DEFAULT 0, notes_markdown TEXT, notes_source_pages TEXT,
            notes_style TEXT DEFAULT 'study', selected_section TEXT, exam_state TEXT,
            doubt_messages TEXT, active_tab TEXT DEFAULT 'notes', updated_at TEXT NOT NULL,
            FOREIGN KEY (document_id) REFERENCES documents(document_id) ON DELETE CASCADE
        );
        INSERT INTO documents VALUES ('stable-id', 'Title', 'file.pdf', 'date', 1, 'date', 'date', 'date');
        INSERT INTO study_progress (document_id, updated_at) VALUES ('stable-id', 'date');
        """
    )
    connection.close()
    monkeypatch.setattr(library, "DB_PATH", old_db)
    monkeypatch.setattr(library, "EXTRACTED_DOCS_DIR", tmp_path / "empty")
    library.EXTRACTED_DOCS_DIR.mkdir()

    library.init_database()

    connection = library.get_db_connection()
    try:
        document = connection.execute(
            "SELECT document_id, owner_id, storage_path FROM documents WHERE document_id = ?",
            ("stable-id",),
        ).fetchone()
        progress = connection.execute(
            "SELECT document_id, owner_id FROM study_progress WHERE document_id = ?",
            ("stable-id",),
        ).fetchone()
    finally:
        connection.close()
    assert document["document_id"] == "stable-id"
    assert document["owner_id"] is None
    assert document["storage_path"] is None
    assert progress["document_id"] == "stable-id"
    assert progress["owner_id"] is None

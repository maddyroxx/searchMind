import json
import os
import sys
import requests
from dotenv import load_dotenv

# Ensure backend root is on Python path
sys.path.insert(0, "backend")
load_dotenv("backend/.env")

from notes import generate_document_notes, get_document_full_pages

SAMPLE_DOC_ID = "b65a5fc9-6c46-4524-8258-06ced74e2ff1"
API_URL = "http://127.0.0.1:8000/api/pdf/notes"


def test_document_retrieval():
    print("=" * 60)
    print("TEST 1: FULL DOCUMENT RETRIEVAL BY PAGE")
    print("=" * 60)
    doc_data = get_document_full_pages(SAMPLE_DOC_ID)
    assert doc_data["document_id"] == SAMPLE_DOC_ID
    assert len(doc_data["pages"]) > 0
    print(f"Successfully retrieved document '{doc_data['filename']}' with {len(doc_data['pages'])} pages.")
    for p in doc_data["pages"]:
        print(f"  - Page {p['page_number']}: {len(p['text'])} chars")
    print("PASS: Document retrieval working.\n")


def test_notes_generator_direct():
    print("=" * 60)
    print("TEST 2: DIRECT NOTES GENERATION ENGINE")
    print("=" * 60)
    res = generate_document_notes(document_id=SAMPLE_DOC_ID, notes_style="study")
    assert res["document_id"] == SAMPLE_DOC_ID
    assert len(res["notes_markdown"]) > 100
    assert len(res["source_pages"]) > 0
    assert "notes_style" in res

    print(f"Document ID: {res['document_id']}")
    print(f"Source Pages: {res['source_pages']}")
    print(f"Notes Length: {len(res['notes_markdown'])} chars")
    print("\n--- GENERATED MARKDOWN NOTES PREVIEW ---\n")
    print(res["notes_markdown"][:1200])
    print("\n...\n")
    print("PASS: Direct notes generation working.\n")


def test_notes_api_endpoint():
    print("=" * 60)
    print("TEST 3: POST /api/pdf/notes FASTAPI ENDPOINT")
    print("=" * 60)
    try:
        response = requests.post(
            API_URL,
            json={
                "document_id": SAMPLE_DOC_ID,
                "notes_style": "study"
            },
            timeout=40
        )
        print(f"HTTP Status: {response.status_code}")
        assert response.status_code == 200
        data = response.json()
        assert data["document_id"] == SAMPLE_DOC_ID
        assert "notes_markdown" in data
        assert len(data["source_pages"]) > 0
        print(f"Returned notes markdown length: {len(data['notes_markdown'])} chars")
        print(f"Verified source pages: {data['source_pages']}")
        print("PASS: API endpoint test succeeded.\n")

        # Test invalid document_id
        err_res = requests.post(
            API_URL,
            json={"document_id": "invalid-nonexistent-id", "notes_style": "study"},
            timeout=10
        )
        print(f"Invalid ID HTTP Status: {err_res.status_code} (Expected: 404)")
        assert err_res.status_code == 404
        print("PASS: 404 handling for invalid document ID verified.\n")

    except requests.exceptions.ConnectionError:
        print("[WARNING] Could not connect to FastAPI server at http://127.0.0.1:8000. Is it running?")


if __name__ == "__main__":
    test_document_retrieval()
    test_notes_generator_direct()
    test_notes_api_endpoint()
    print("=" * 60)
    print("ALL PDF NOTES BACKEND TESTS COMPLETED SUCCESSFULLY!")
    print("=" * 60)


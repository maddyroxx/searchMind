import json
import os
import sys
from dotenv import load_dotenv

# Ensure backend root is on Python path
sys.path.insert(0, "backend")
load_dotenv("backend/.env")

from fastapi.testclient import TestClient
from main import app
from exam import generate_exam_questions

SAMPLE_DOC_ID = "b65a5fc9-6c46-4524-8258-06ced74e2ff1"


def test_exam_engine_mixed():
    print("=" * 60)
    print("TEST 1: DIRECT EXAM ENGINE (MIXED TYPE & DIFFICULTY)")
    print("=" * 60)
    result = generate_exam_questions(
        document_id=SAMPLE_DOC_ID,
        question_type="mixed",
        difficulty="mixed",
        question_count=6,
    )

    assert result["document_id"] == SAMPLE_DOC_ID
    assert result["question_type"] == "mixed"
    assert result["difficulty"] == "mixed"
    assert "total_generated" in result
    assert result["total_generated"] > 0
    assert len(result["questions"]) == result["total_generated"]

    print(f"Generated {result['total_generated']} questions for '{result['filename']}'.")

    # Check that each question has valid structure and source citations
    types_seen = set()
    for q in result["questions"]:
        print(f"\n[Q{q['id']}] ({q['type'].upper()} - {q['difficulty'].upper()}) Page(s): {q['source_pages']}")
        print(f"  Question: {q['question']}")

        types_seen.add(q["type"])
        # Every question must include valid source page numbers
        assert "source_pages" in q, "Question missing source_pages"
        assert isinstance(q["source_pages"], list), "source_pages must be a list"
        assert len(q["source_pages"]) > 0, "source_pages cannot be empty"
        for p in q["source_pages"]:
            assert isinstance(p, int), f"Source page {p} must be integer"
            assert p in [1, 2], f"Source page {p} not in document range [1, 2]"

        if q["type"] == "mcq":
            assert "options" in q, "MCQ missing options"
            assert len(q["options"]) == 4, f"MCQ must have exactly 4 options, got {len(q['options'])}"
            assert "correct_answer" in q, "MCQ missing correct_answer"
            assert "explanation" in q, "MCQ missing explanation"
            print(f"  Options: {q['options']}")
            print(f"  Correct: {q['correct_answer']}")
            print(f"  Explanation: {q['explanation']}")
        elif q["type"] == "short":
            assert "model_answer" in q, "Short answer missing model_answer"
            assert "explanation" in q, "Short answer missing explanation"
            print(f"  Model Answer: {q['model_answer']}")
            print(f"  Explanation: {q['explanation']}")
        elif q["type"] == "long":
            assert "answer_outline" in q, "Long answer missing answer_outline"
            assert "key_points" in q, "Long answer missing key_points"
            assert len(q["answer_outline"]) > 0, "answer_outline cannot be empty"
            assert len(q["key_points"]) > 0, "key_points cannot be empty"
            print(f"  Outline: {q['answer_outline']}")
            print(f"  Key Points: {q['key_points']}")

    print(f"\nMixed question types produced: {types_seen}")
    print("PASS: Direct exam engine mixed test succeeded.\n")


def test_exam_engine_mcq():
    print("=" * 60)
    print("TEST 2: DIRECT EXAM ENGINE (MCQ ONLY, HARD DIFFICULTY)")
    print("=" * 60)
    result = generate_exam_questions(
        document_id=SAMPLE_DOC_ID,
        question_type="mcq",
        difficulty="hard",
        question_count=5,
    )

    assert result["document_id"] == SAMPLE_DOC_ID
    assert result["question_type"] == "mcq"
    assert result["difficulty"] == "hard"
    assert result["total_generated"] >= 4

    for q in result["questions"]:
        assert q["type"] == "mcq", f"Expected mcq type, got {q['type']}"
        assert len(q["options"]) == 4, f"Expected 4 options, got {len(q['options'])}"
        assert q["correct_answer"] in q["options"] or any(q["correct_answer"] in opt for opt in q["options"]), (
            f"Correct answer '{q['correct_answer']}' not found in options {q['options']}"
        )
        assert len(q["source_pages"]) > 0
        for p in q["source_pages"]:
            assert p in [1, 2]

    print(f"Successfully verified {result['total_generated']} MCQ questions with 4 options and source citations.")
    print("PASS: MCQ only test succeeded.\n")


def test_invalid_document_id():
    print("=" * 60)
    print("TEST 3: INVALID DOCUMENT ID HANDLING")
    print("=" * 60)
    try:
        generate_exam_questions(document_id="nonexistent-doc-uuid-12345", question_count=5)
        assert False, "Should have raised ValueError for non-existent document ID"
    except ValueError as val_err:
        print(f"Successfully caught expected ValueError: {val_err}")
        print("PASS: Invalid document ID handling verified.\n")


def test_api_endpoint_via_client():
    print("=" * 60)
    print("TEST 4: POST /api/pdf/exam FASTAPI TESTCLIENT")
    print("=" * 60)
    client = TestClient(app)

    # 1. Valid request
    response = client.post(
        "/api/pdf/exam",
        json={
            "document_id": SAMPLE_DOC_ID,
            "question_type": "mixed",
            "difficulty": "medium",
            "question_count": 5,
        },
    )
    print(f"Valid Request HTTP Status: {response.status_code}")
    assert response.status_code == 200
    data = response.json()
    assert data["document_id"] == SAMPLE_DOC_ID
    assert data["question_type"] == "mixed"
    assert data["difficulty"] == "medium"
    assert "questions" in data
    assert data["total_generated"] == len(data["questions"])
    assert data["total_generated"] >= 3

    # Check question citations
    for q in data["questions"]:
        assert "source_pages" in q
        assert len(q["source_pages"]) > 0
        assert all(isinstance(p, int) for p in q["source_pages"])
    print(f"Returned {data['total_generated']} questions with verified citations.")

    # 2. Non-existent document ID (Should return 404)
    err_res = client.post(
        "/api/pdf/exam",
        json={
            "document_id": "nonexistent-doc-xyz-999",
            "question_type": "mixed",
            "difficulty": "medium",
            "question_count": 5,
        },
    )
    print(f"Non-existent ID HTTP Status: {err_res.status_code} (Expected 404)")
    assert err_res.status_code == 404

    # 3. Invalid question_type (Should return 400)
    bad_type_res = client.post(
        "/api/pdf/exam",
        json={
            "document_id": SAMPLE_DOC_ID,
            "question_type": "essay_unsupported",
            "difficulty": "medium",
            "question_count": 5,
        },
    )
    print(f"Invalid Type HTTP Status: {bad_type_res.status_code} (Expected 400)")
    assert bad_type_res.status_code == 400

    # 4. Invalid question_count < 5 (Should return 422 Pydantic validation error)
    bad_count_res = client.post(
        "/api/pdf/exam",
        json={
            "document_id": SAMPLE_DOC_ID,
            "question_type": "mixed",
            "difficulty": "medium",
            "question_count": 2,  # < 5
        },
    )
    print(f"Invalid Count < 5 HTTP Status: {bad_count_res.status_code} (Expected 422)")
    assert bad_count_res.status_code == 422

    # 5. Invalid question_count > 30 (Should return 422)
    bad_count_max_res = client.post(
        "/api/pdf/exam",
        json={
            "document_id": SAMPLE_DOC_ID,
            "question_type": "mixed",
            "difficulty": "medium",
            "question_count": 50,  # > 30
        },
    )
    print(f"Invalid Count > 30 HTTP Status: {bad_count_max_res.status_code} (Expected 422)")
    assert bad_count_max_res.status_code == 422

    print("PASS: FastAPI endpoint integration tests all passed.\n")


if __name__ == "__main__":
    test_invalid_document_id()
    test_api_endpoint_via_client()
    test_exam_engine_mcq()
    test_exam_engine_mixed()
    print("=" * 60)
    print("ALL EXAM PREPARATION BACKEND TESTS COMPLETED SUCCESSFULLY!")
    print("=" * 60)


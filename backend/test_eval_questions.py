import sys
import json
import logging
from pathlib import Path
from dotenv import load_dotenv

sys.path.insert(0, "backend")
load_dotenv("backend/.env")

from rag import retrieve_relevant_chunks
from llm import generate_rag_answer

doc_id = "b65a5fc9-6c46-4524-8258-06ced74e2ff1"

test_questions = [
    "Which passengers have Waiting tickets? Give names, ticket IDs, and booking IDs.",
    "Which passengers booked the train with the highest fare? Give names, booking IDs, and fare.",
    "Which passengers paid more than the average fare?"
]

def run_tests():
    print("=" * 70)
    print("RUNNING MULTI-TABLE & CALCULATION RAG EVALUATION TESTS")
    print("=" * 70)

    for idx, q in enumerate(test_questions, 1):
        print(f"\n[{idx}] QUESTION: {q}")
        
        # 1. Retrieval
        ret_result = retrieve_relevant_chunks(
            document_id=doc_id,
            question=q,
            top_k=4,
        )
        
        chunks = ret_result["results"]
        pages = sorted(list(set(c["page_number"] for c in chunks)))
        print(f"Retrieved {len(chunks)} chunks across Pages: {pages}")
        for c in chunks:
            print(f"  - Chunk: {c['chunk_id']} | Page: {c['page_number']} | Sim: {c['similarity']}")
            
        # 2. Answer generation
        answer = generate_rag_answer(question=q, context_chunks=chunks)
        print("\nANSWER:\n" + answer)
        print("-" * 70)

if __name__ == "__main__":
    run_tests()


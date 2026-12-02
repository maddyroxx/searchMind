import logging
import os
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional
import chromadb
from chromadb.config import Settings
from sentence_transformers import SentenceTransformer

# Configure logging
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("searchmind.rag")

# Base directory for local ChromaDB persistence
BACKEND_DIR = Path(__file__).resolve().parent
CHROMA_DIR = BACKEND_DIR / "chroma_db"

# Ensure persistence directory exists
os.makedirs(CHROMA_DIR, exist_ok=True)

# Singleton handles for model and ChromaDB client
_model: Optional[SentenceTransformer] = None
_chroma_client: Optional[chromadb.PersistentClient] = None
COLLECTION_NAME = "pdf_knowledge_base"

# Improved chunking thresholds: 200-250 words with 40-50 words overlap
DEFAULT_CHUNK_SIZE = 220
DEFAULT_OVERLAP = 45


def get_embedding_model() -> SentenceTransformer:
    """Loads or returns the cached sentence-transformers embedding model."""
    global _model
    if _model is None:
        _model = SentenceTransformer("all-MiniLM-L6-v2")
    return _model


def get_chroma_collection():
    """Initializes and returns the persistent ChromaDB collection."""
    global _chroma_client
    if _chroma_client is None:
        _chroma_client = chromadb.PersistentClient(
            path=str(CHROMA_DIR),
            settings=Settings(anonymized_telemetry=False),
        )

    collection = _chroma_client.get_or_create_collection(
        name=COLLECTION_NAME,
        metadata={"hnsw:space": "cosine"},
    )
    return collection


def is_multi_table_or_aggregate_query(question: str) -> bool:
    """
    Detects questions involving:
    1. Joins across tables using key IDs
    2. Maximum / minimum values
    3. Averages / means
    4. Comparisons / differences / ratios
    5. Counts / totals / aggregations
    6. Filtering / conditional criteria
    """
    q_lower = question.lower()

    # 1. Joins across tables / foreign keys / relational associations
    join_keywords = [
        "join", "cross", "connect", "match", "foreign key", "relate", "linked",
        "associate", "corresponding", "same train as", "same as", "together with",
        "in common", "which passenger", "which passengers", "who booked", "who has",
        "who paid", "names and", "ticket ids", "booking ids", "names, ticket",
        "names, booking", "waiting tickets", "confirmed tickets", "booked the train",
        "belong to", "associated with", "passenger and", "booking and", "ticket and",
        "table join", "lookup"
    ]
    if any(k in q_lower for k in join_keywords):
        return True

    # 2. Maximum / minimum
    min_max_keywords = [
        "highest", "lowest", "maximum", "minimum", "max", "min", "top", "bottom",
        "greatest", "least", "most expensive", "cheapest", "largest", "smallest",
        "second highest", "second-highest", "second lowest", "second-lowest"
    ]
    if any(k in q_lower for k in min_max_keywords):
        return True

    # 3. Averages
    avg_keywords = [
        "average", "avg", "mean", "median", "per passenger", "per booking",
        "above the average", "below the average", "more than the average", "less than the average"
    ]
    if any(k in q_lower for k in avg_keywords):
        return True

    # 4. Comparisons
    comparison_keywords = [
        "more than", "less than", "greater than", "fewer than", "exceeding",
        "above", "below", "compare", "comparison", "difference", "higher than",
        "lower than", "better than", "worse than", "equal to", "percentage",
        "ratio", "ranking"
    ]
    if any(k in q_lower for k in comparison_keywords):
        return True

    # 5. Counts / totals / aggregations
    count_keywords = [
        "how many", "count", "number of", "total number", "sum", "total",
        "aggregate", "most frequently", "least frequently", "frequency",
        "calculate", "overall"
    ]
    if any(k in q_lower for k in count_keywords):
        return True

    # 6. Filtering / conditional criteria
    filter_keywords = [
        "filter", "where", "only", "whose", "status is", "having", "between",
        "filter by", "condition", "subset", "grouped by", "group by"
    ]
    if any(k in q_lower for k in filter_keywords):
        return True

    # 7. Multi-entity references (e.g. mentions 2 or more entities like passenger, booking, ticket, train)
    entities = [
        "passenger", "ticket", "booking", "train", "coach",
        "seat", "status", "waiting", "confirmed", "fare", "journey",
        "employee", "department", "customer", "order", "product", "student", "course"
    ]
    found_entities = sum(1 for e in entities if e in q_lower)
    if found_entities >= 2:
        return True

    return False


def _is_table_block(block: str) -> bool:
    """Detects if a text block contains a structured table (Markdown format or pipe-delimited)."""
    lines = [line.strip() for line in block.strip().split("\n") if line.strip()]
    if len(lines) < 2:
        return False
    pipe_lines = sum(1 for line in lines if line.count("|") >= 2)
    return pipe_lines >= 2


def _chunk_table(
    table_text: str,
    page_number: int,
    chunk_size: int = DEFAULT_CHUNK_SIZE,
    overlap: int = DEFAULT_OVERLAP,
) -> List[Dict[str, Any]]:
    """
    Chunks large tables while ensuring table headers remain attached to every chunk
    so rows never lose their column context.
    """
    lines = [line.strip() for line in table_text.strip().split("\n") if line.strip()]
    if not lines:
        return []

    # Identify header rows (typically line 0 and optional separator line 1)
    header_lines = []
    data_lines = []

    for i, line in enumerate(lines):
        if i == 0 and "|" in line:
            header_lines.append(line)
        elif i == 1 and ("---" in line or "|" in line):
            header_lines.append(line)
        else:
            data_lines.append(line)

    header_block = "\n".join(header_lines)
    header_words = header_block.split()
    total_words = len(table_text.split())

    # If the entire table fits in chunk_size, keep it intact
    if total_words <= chunk_size or not data_lines:
        return [{
            "text": table_text,
            "page_number": page_number,
            "word_count": total_words,
            "is_table": True,
        }]

    chunks: List[Dict[str, Any]] = []
    current_rows: List[str] = []
    current_count = len(header_words)

    for row in data_lines:
        row_words = len(row.split())
        if current_count + row_words > chunk_size and current_rows:
            chunk_content = header_block + "\n" + "\n".join(current_rows)
            chunks.append({
                "text": chunk_content,
                "page_number": page_number,
                "word_count": len(chunk_content.split()),
                "is_table": True,
            })
            # Preserve 1-2 overlapping rows
            overlap_rows = current_rows[-2:] if len(current_rows) >= 2 else current_rows
            current_rows = list(overlap_rows)
            current_count = len(header_words) + sum(len(r.split()) for r in current_rows)

        current_rows.append(row)
        current_count += row_words

    if current_rows:
        chunk_content = header_block + "\n" + "\n".join(current_rows)
        chunks.append({
            "text": chunk_content,
            "page_number": page_number,
            "word_count": len(chunk_content.split()),
            "is_table": True,
        })

    return chunks


def _chunk_prose(
    prose_text: str,
    page_number: int,
    chunk_size: int = DEFAULT_CHUNK_SIZE,
    overlap: int = DEFAULT_OVERLAP,
) -> List[Dict[str, Any]]:
    """
    Chunks standard prose text into 200-250 word windows with 40-50 words overlap,
    preserving sentence continuity where possible.
    """
    words = prose_text.split()
    if not words:
        return []

    if len(words) <= chunk_size:
        return [{
            "text": " ".join(words),
            "page_number": page_number,
            "word_count": len(words),
            "is_table": False,
        }]

    chunks: List[Dict[str, Any]] = []
    step = max(1, chunk_size - overlap)

    for i in range(0, len(words), step):
        chunk_words = words[i : i + chunk_size]
        # Avoid tiny trailing fragments
        if len(chunk_words) < 20 and len(chunks) > 0 and i > 0:
            break

        chunks.append({
            "text": " ".join(chunk_words),
            "page_number": page_number,
            "word_count": len(chunk_words),
            "is_table": False,
        })

        if i + chunk_size >= len(words):
            break

    return chunks


def chunk_pages_text(
    pages: List[Dict[str, Any]],
    chunk_size: int = DEFAULT_CHUNK_SIZE,
    overlap: int = DEFAULT_OVERLAP,
) -> List[Dict[str, Any]]:
    """
    Splits extracted text from each page into focused, high-relevance chunks:
    - 200-250 words per chunk with 40-50 words overlap.
    - Preserves original PDF page numbers.
    - Detects structured tables and maintains column headers connected to row data.
    """
    all_chunks: List[Dict[str, Any]] = []

    for page_info in pages:
        page_number = page_info.get("page_number", 1)
        raw_text = page_info.get("text", "") or ""
        if not raw_text.strip():
            continue

        # Split page into sections by double newline
        blocks = raw_text.split("\n\n")

        for block in blocks:
            cleaned_block = block.strip()
            if not cleaned_block:
                continue

            if _is_table_block(cleaned_block):
                table_chunks = _chunk_table(
                    table_text=cleaned_block,
                    page_number=page_number,
                    chunk_size=chunk_size,
                    overlap=overlap,
                )
                all_chunks.extend(table_chunks)
            else:
                prose_chunks = _chunk_prose(
                    prose_text=cleaned_block,
                    page_number=page_number,
                    chunk_size=chunk_size,
                    overlap=overlap,
                )
                all_chunks.extend(prose_chunks)

    return all_chunks


def index_pdf_chunks(
    filename: str,
    pages: List[Dict[str, Any]],
    document_id: Optional[str] = None,
    owner_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Chunks page text using the improved 200-250 word strategy with table header preservation,
    generates embeddings, and stores them in ChromaDB under an isolated document_id.
    """
    doc_id = document_id or str(uuid.uuid4())

    chunks = chunk_pages_text(
        pages,
        chunk_size=DEFAULT_CHUNK_SIZE,
        overlap=DEFAULT_OVERLAP,
    )

    if not chunks:
        return {
            "document_id": doc_id,
            "total_chunks": 0,
        }

    texts = [c["text"] for c in chunks]
    ids = [f"{doc_id}_c{idx}" for idx in range(len(chunks))]
    metadatas = []
    for idx, chunk in enumerate(chunks):
        metadata = {
            "document_id": doc_id,
            "filename": filename,
            "page_number": chunk["page_number"],
            "word_count": chunk["word_count"],
            "chunk_index": idx,
            "is_table": chunk.get("is_table", False),
        }
        if owner_id:
            metadata["owner_id"] = owner_id
        metadatas.append(metadata)

    model = get_embedding_model()
    embeddings = model.encode(texts, show_progress_bar=False).tolist()

    collection = get_chroma_collection()
    collection.add(
        ids=ids,
        documents=texts,
        embeddings=embeddings,
        metadatas=metadatas,
    )

    logger.info(f"[RAG Indexing] Document '{filename}' (ID: {doc_id}) indexed with {len(chunks)} chunks.")

    return {
        "document_id": doc_id,
        "total_chunks": len(chunks),
    }


def retrieve_relevant_chunks(
    document_id: str,
    question: str,
    top_k: int = 4,
) -> Dict[str, Any]:
    """
    Retrieves the most relevant chunks strictly isolated to the specified document_id.
    Detects questions requiring joins across tables, aggregations (max, min, average, total),
    counts, comparisons, or filtering, retrieving a broader and entity-connected set of chunks.
    """
    collection = get_chroma_collection()

    existing = collection.get(
        where={"document_id": document_id},
        include=["metadatas"],
    )

    total_doc_chunks = len(existing["ids"]) if existing and "ids" in existing else 0
    if total_doc_chunks == 0:
        raise ValueError(
            f"No indexed document found with document_id '{document_id}'. "
            "Please upload the PDF before querying."
        )

    is_complex = is_multi_table_or_aggregate_query(question)
    mode_str = "Multi-Table / Calculation" if is_complex else "Standard Semantic"
    model = get_embedding_model()

    # 1. Base semantic query: broaden top_k if question requires multi-table synthesis
    base_k = min(total_doc_chunks, max(6, top_k + 2) if is_complex else top_k)
    q_embedding = model.encode([question], show_progress_bar=False).tolist()

    query_results = collection.query(
        query_embeddings=q_embedding,
        n_results=base_k,
        where={"document_id": document_id},
        include=["documents", "metadatas", "distances"],
    )

    chunks_by_id: Dict[str, Dict[str, Any]] = {}

    if query_results and "ids" in query_results and query_results["ids"]:
        ret_ids = query_results["ids"][0]
        ret_docs = query_results["documents"][0]
        ret_metas = query_results["metadatas"][0]
        ret_dists = query_results["distances"][0]

        for idx in range(len(ret_ids)):
            dist = float(ret_dists[idx])
            sim = max(0.0, min(1.0, 1.0 - dist))
            chunks_by_id[ret_ids[idx]] = {
                "chunk_id": ret_ids[idx],
                "text": ret_docs[idx],
                "page_number": ret_metas[idx].get("page_number", 1),
                "distance": round(dist, 4),
                "similarity": round(sim, 4),
            }

    # 2. For multi-table / calculation questions: retrieve complementary entity and table chunks
    if is_complex:
        # If total chunks in the document are small (<= 8), include all chunks to guarantee complete schema coverage
        if total_doc_chunks <= 8:
            all_doc_data = collection.get(
                where={"document_id": document_id},
                include=["documents", "metadatas"],
            )
            if all_doc_data and "ids" in all_doc_data:
                for idx, cid in enumerate(all_doc_data["ids"]):
                    if cid not in chunks_by_id:
                        chunks_by_id[cid] = {
                            "chunk_id": cid,
                            "text": all_doc_data["documents"][idx],
                            "page_number": all_doc_data["metadatas"][idx].get("page_number", 1),
                            "distance": 0.5,
                            "similarity": 0.5,
                        }
        else:
            q_lower = question.lower()
            subqueries: List[str] = [
                "table schema header column primary key foreign key"
            ]

            # Connect passenger information
            if any(w in q_lower for w in ["passenger", "name", "who", "whom"]):
                subqueries.append("Passenger PassengerID PassengerName Age City")
            # Connect booking and fare information
            if any(w in q_lower for w in ["booking", "fare", "booked", "journey", "price", "cost"]):
                subqueries.append("Booking BookingID PassengerID TrainID Fare JourneyDate")
            # Connect ticket and status information
            if any(w in q_lower for w in ["ticket", "waiting", "confirmed", "rac", "coach", "seat", "status"]):
                subqueries.append("Ticket TicketID BookingID Coach SeatNo Status")
            # Connect train information
            if any(w in q_lower for w in ["train", "express", "source", "destination"]):
                subqueries.append("Train TrainID TrainName Source Destination")

            for sq in subqueries:
                sq_emb = model.encode([sq], show_progress_bar=False).tolist()
                sq_results = collection.query(
                    query_embeddings=sq_emb,
                    n_results=min(total_doc_chunks, 3),
                    where={"document_id": document_id},
                    include=["documents", "metadatas", "distances"],
                )
                if sq_results and "ids" in sq_results and sq_results["ids"]:
                    s_ids = sq_results["ids"][0]
                    s_docs = sq_results["documents"][0]
                    s_metas = sq_results["metadatas"][0]
                    s_dists = sq_results["distances"][0]
                    for j in range(len(s_ids)):
                        if s_ids[j] not in chunks_by_id:
                            dist = float(s_dists[j])
                            sim = max(0.0, min(1.0, 1.0 - dist))
                            chunks_by_id[s_ids[j]] = {
                                "chunk_id": s_ids[j],
                                "text": s_docs[j],
                                "page_number": s_metas[j].get("page_number", 1),
                                "distance": round(dist, 4),
                                "similarity": round(sim, 4),
                            }

    # Sort chunks primarily by distance (highest relevance first)
    sorted_chunks = sorted(chunks_by_id.values(), key=lambda c: c["distance"])

    # Limit to top chunks: for simple queries top_k (3-4); for complex queries up to 8 chunks
    max_return_count = min(total_doc_chunks, 8 if is_complex else top_k)
    final_results = sorted_chunks[:max_return_count]

    # Useful backend logging: retrieval mode, document, and selected source pages
    retrieved_pages = sorted(list(set(c["page_number"] for c in final_results)))
    logger.info(
        f"[RAG Retrieval] Mode: '{mode_str}' | Document: {document_id} | "
        f"Question: '{question}' | Retrieved {len(final_results)} chunks across Pages: {retrieved_pages}"
    )
    for c in final_results:
        logger.info(
            f"   -> Chunk: {c['chunk_id']} | Page: {c['page_number']} | "
            f"Similarity: {c['similarity']} | Dist: {c['distance']}"
        )

    return {
        "document_id": document_id,
        "question": question,
        "is_complex": is_complex,
        "mode": mode_str,
        "total_results": len(final_results),
        "results": final_results,
    }

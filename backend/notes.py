import json
import logging
import os
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from llm import complete_prompt
from rag import get_chroma_collection

# Configure logging
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("searchmind.notes")

BACKEND_DIR = Path(__file__).resolve().parent
EXTRACTED_DOCS_DIR = BACKEND_DIR / "extracted_docs"
os.makedirs(EXTRACTED_DOCS_DIR, exist_ok=True)

# Batching thresholds to stay comfortably within LLM context windows
BATCH_MAX_PAGES = 4
BATCH_MAX_WORDS = 2500


def save_extracted_document(
    document_id: str,
    filename: str,
    pages: List[Dict[str, Any]],
    owner_id: Optional[str] = None,
) -> None:
    """
    Persists full extracted text page-by-page to disk for complete document processing
    (such as full PDF notes generation), avoiding loss of context from chunking.
    """
    if not document_id:
        return

    doc_path = EXTRACTED_DOCS_DIR / f"{document_id}.json"
    doc_data = {
        "document_id": document_id,
        "filename": filename,
        "total_pages": len(pages),
        "pages": pages,
    }
    if owner_id:
        doc_data["owner_id"] = owner_id
    try:
        with open(doc_path, "w", encoding="utf-8") as f:
            json.dump(doc_data, f, ensure_ascii=False, indent=2)
        logger.info(f"[Notes Storage] Persisted full document text for '{filename}' ({document_id}).")
    except Exception as exc:
        logger.warning(f"[Notes Storage] Failed to persist document JSON for {document_id}: {exc}")


def get_document_full_pages(document_id: str) -> Dict[str, Any]:
    """
    Retrieves full extracted text for a document, organized by page.
    1. Checks local extracted_docs storage.
    2. Falls back to ChromaDB chunk reassembly for previously uploaded documents.
    """
    doc_path = EXTRACTED_DOCS_DIR / f"{document_id}.json"

    # 1. Primary: load from extracted_docs JSON
    if doc_path.exists():
        try:
            with open(doc_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            return data
        except Exception as exc:
            logger.warning(f"[Notes Storage] Failed to read {doc_path}: {exc}. Falling back to ChromaDB.")

    # 2. Fallback: reconstruct pages from ChromaDB chunks
    collection = get_chroma_collection()
    res = collection.get(
        where={"document_id": document_id},
        include=["documents", "metadatas"],
    )

    if not res or not res.get("ids"):
        raise ValueError(
            f"No indexed document found with document_id '{document_id}'. "
            "Please upload the PDF before generating notes."
        )

    docs = res["documents"]
    metas = res["metadatas"]
    filename = metas[0].get("filename", "Uploaded Document") if metas else "Uploaded Document"

    # Group chunk text by page_number
    pages_map: Dict[int, List[str]] = {}
    for text, meta in zip(docs, metas):
        page_num = meta.get("page_number", 1)
        if page_num not in pages_map:
            pages_map[page_num] = []
        pages_map[page_num].append(text)

    reconstructed_pages = []
    for page_num in sorted(pages_map.keys()):
        # Join chunks cleanly separated by newlines
        combined_page_text = "\n\n".join(pages_map[page_num])
        reconstructed_pages.append({
            "page_number": page_num,
            "text": combined_page_text,
        })

    result_data = {
        "document_id": document_id,
        "filename": filename,
        "total_pages": len(reconstructed_pages),
        "pages": reconstructed_pages,
    }

    # Cache to disk for faster future access
    try:
        with open(doc_path, "w", encoding="utf-8") as f:
            json.dump(result_data, f, ensure_ascii=False, indent=2)
    except Exception:
        pass

    return result_data


def build_single_pass_notes_prompt(
    filename: str,
    pages: List[Dict[str, Any]],
    notes_style: str = "study",
) -> str:
    """Builds a comprehensive notes generation prompt for documents that fit in one context window."""
    formatted_pages = []
    for p in pages:
        p_num = p.get("page_number", 1)
        p_text = (p.get("text") or "").strip()
        if p_text:
            formatted_pages.append(f"=== PAGE {p_num} ===\n{p_text}")
        else:
            formatted_pages.append(f"=== PAGE {p_num} ===\n[No extractable text found on this page]")

    full_document_text = "\n\n".join(formatted_pages)

    style_instructions = {
        "study": "Generate comprehensive, structured study notes ideal for learning, exam prep, and long-term retention.",
        "summary": "Generate a concise executive summary focusing on high-level takeaways, core arguments, and critical data points.",
        "detailed": "Generate deeply detailed, exhaustive reference notes capturing every definition, table row, rule, and formula.",
    }.get(notes_style.lower(), "Generate comprehensive study notes.")

    prompt = f"""You are SearchMind AI, an expert academic and technical study notes synthesizer.
Your task is to analyze the entire PDF document below and generate high-yield, structured Markdown study notes.

DOCUMENT DETAILS:
- File: {filename}
- Style: {notes_style.upper()} ({style_instructions})

CRITICAL GROUNDING & ACCURACY INSTRUCTIONS:
1. Rely ONLY on the provided document text. Do NOT use outside knowledge, assumptions, or external facts.
2. Preserve all terminology, definitions, codes, variable names, entity IDs, table values, and formulas verbatim.
3. If a section or page has unreadable, scanned, or empty text, explicitly state:
   "> [!NOTE] Notice for Page X: Insufficient or unextractable text on this page."
4. Include explicit page citations in square brackets (e.g. [Page 1], [Page 2]) for every section, main concept, formula, and table summary.
5. If tables are present, summarize them accurately using clean Markdown tables (| Col 1 | Col 2 |) with exact column headers and key rows preserved.

REQUIRED NOTES STRUCTURE (Format in clean GitHub-Flavored Markdown):
# [Document Title based on content]

## 1. Executive Overview & Main Topics
- High-level synopsis of the document and its primary objectives [Page X].
- Key themes and curriculum/domain focus.

## 2. Core Concepts & Definitions
- Group by topic or table entity.
- Detailed explanations with key terms in **bold** and [Page X] citations.

## 3. Key Facts, Formulas & Examples
- Exact formulas, quantitative rules, or logical queries with step-by-step examples [Page X].
- Relational connections between IDs or entities if present.

## 4. Structured Data & Table Summaries
- Accurate Markdown tables reproducing or summarizing schemas and key data rows with [Page X] citations.

## 5. Key Takeaways & Study Checklist
- Bulleted list of the most critical takeaways for quick review [Page X].

DOCUMENT CONTENT:
{full_document_text}

MARKDOWN STUDY NOTES:"""

    return prompt


def build_batch_notes_prompt(
    filename: str,
    batch_pages: List[Dict[str, Any]],
    batch_num: int,
    total_batches: int,
    notes_style: str = "study",
) -> str:
    """Builds a notes prompt for an individual batch of pages from a long document."""
    page_numbers = [p.get("page_number", 1) for p in batch_pages]
    page_range_str = f"Pages {min(page_numbers)} to {max(page_numbers)}"

    formatted_pages = []
    for p in batch_pages:
        p_num = p.get("page_number", 1)
        p_text = (p.get("text") or "").strip()
        if p_text:
            formatted_pages.append(f"=== PAGE {p_num} ===\n{p_text}")
        else:
            formatted_pages.append(f"=== PAGE {p_num} ===\n[No extractable text found on this page]")

    batch_text = "\n\n".join(formatted_pages)

    prompt = f"""You are SearchMind AI. You are processing Batch {batch_num} of {total_batches} ({page_range_str}) for the document "{filename}".
Your task is to generate comprehensive, highly organized Markdown notes covering strictly these pages.

CRITICAL INSTRUCTIONS:
1. Rely ONLY on the provided page text below. Do NOT hallucinate or extrapolate.
2. Preserve all terms, table values, IDs, definitions, and equations verbatim.
3. If any page is blank or image-only, note: "> [!NOTE] Notice for Page X: No extractable text."
4. Include [Page X] citations for every concept, rule, and table.
5. Accurately represent any tables found in Markdown format.

PAGES CONTENT ({page_range_str}):
{batch_text}

BATCH {batch_num} MARKDOWN NOTES ({page_range_str}):"""

    return prompt


def build_synthesis_prompt(
    filename: str,
    batch_notes_list: List[str],
    total_pages: int,
    notes_style: str = "study",
) -> str:
    """Synthesizes multiple batch notes into a unified, coherent final set of Markdown notes."""
    all_batch_notes = "\n\n---\n\n".join(batch_notes_list)

    prompt = f"""You are SearchMind AI. You are synthesizing section notes from across all {total_pages} pages of the document "{filename}" into a unified, master set of study notes.

CRITICAL INSTRUCTIONS:
1. Unify and merge the batch notes into a single cohesive, beautifully organized Markdown document.
2. Eliminate redundant cross-batch introductions, but preserve ALL specific details, definitions, tables, formulas, rules, and [Page X] citations.
3. Organize into a clear logical hierarchy:
   - # Title
   - ## 1. Overview & Major Themes
   - ## 2. Core Concepts & Terminology
   - ## 3. Technical Details, Formulas & Examples
   - ## 4. Structured Data & Table Summaries
   - ## 5. Key Review Takeaways
4. Preserve all original terminology, numbers, and Markdown tables (| Col | Col |) with [Page X] citations.
5. If any unreadable/scanned page notices exist in the batch notes, retain them in a clean alert box.

INPUT BATCH SECTION NOTES:
{all_batch_notes}

FINAL SYNTHESIZED MASTER MARKDOWN NOTES:"""

    return prompt


def generate_document_notes(
    document_id: str,
    notes_style: str = "study",
) -> Dict[str, Any]:
    """
    Retrieves full extracted text organized by page for the given document_id,
    processes pages in manageable batches if necessary to avoid model context limits,
    and returns comprehensive, grounded Markdown study notes.
    """
    t0 = time.time()
    doc_data = get_document_full_pages(document_id)
    filename = doc_data.get("filename", "Document.pdf")
    pages = doc_data.get("pages", [])

    if not pages:
        raise ValueError(f"Document '{document_id}' contains no pages.")

    total_pages = len(pages)
    source_pages = [p["page_number"] for p in pages]

    # Check if document has extractable text
    total_words = sum(len((p.get("text") or "").split()) for p in pages)
    logger.info(
        f"[Notes Generator] Starting notes for '{filename}' ({document_id}) | "
        f"Pages: {total_pages} | Words: {total_words} | Style: {notes_style}"
    )

    if total_words < 10:
        notes_md = (
            f"# {filename} - Document Notes\n\n"
            f"> [!WARNING] Insufficient Extractable Text\n"
            f"> The document **{filename}** ({total_pages} pages) does not contain sufficient extractable text. "
            f"It may consist of scanned images or handwritten pages. Optical Character Recognition (OCR) is not yet supported."
        )
        return {
            "document_id": document_id,
            "filename": filename,
            "notes_markdown": notes_md,
            "source_pages": source_pages,
            "total_pages": total_pages,
            "notes_style": notes_style,
        }

    # Decide processing strategy based on size: Single-pass vs Batch Map-Reduce
    if total_pages <= BATCH_MAX_PAGES and total_words <= BATCH_MAX_WORDS:
        logger.info(f"[Notes Generator] Single-pass generation for {total_pages} pages ({total_words} words).")
        prompt = build_single_pass_notes_prompt(
            filename=filename,
            pages=pages,
            notes_style=notes_style,
        )
        final_notes = complete_prompt(prompt, temperature=0.2)

    else:
        # Multi-batch processing for long PDFs
        batches: List[List[Dict[str, Any]]] = []
        current_batch: List[Dict[str, Any]] = []
        current_words = 0

        for page in pages:
            page_words = len((page.get("text") or "").split())
            if len(current_batch) >= BATCH_MAX_PAGES or (current_words + page_words > BATCH_MAX_WORDS and current_batch):
                batches.append(current_batch)
                current_batch = [page]
                current_words = page_words
            else:
                current_batch.append(page)
                current_words += page_words

        if current_batch:
            batches.append(current_batch)

        logger.info(f"[Notes Generator] Processing {total_pages} pages in {len(batches)} batches.")

        batch_notes_list: List[str] = []
        for b_idx, batch in enumerate(batches, 1):
            logger.info(f"[Notes Generator] Generating batch {b_idx}/{len(batches)} (pages: {[p['page_number'] for p in batch]})...")
            batch_prompt = build_batch_notes_prompt(
                filename=filename,
                batch_pages=batch,
                batch_num=b_idx,
                total_batches=len(batches),
                notes_style=notes_style,
            )
            batch_res = complete_prompt(batch_prompt, temperature=0.2)
            batch_notes_list.append(batch_res)

        logger.info(f"[Notes Generator] Synthesizing {len(batch_notes_list)} batches into master notes...")
        synthesis_prompt = build_synthesis_prompt(
            filename=filename,
            batch_notes_list=batch_notes_list,
            total_pages=total_pages,
            notes_style=notes_style,
        )
        final_notes = complete_prompt(synthesis_prompt, temperature=0.2)

    elapsed = round(time.time() - t0, 2)
    logger.info(f"[Notes Generator] Completed notes generation for '{filename}' in {elapsed}s.")

    return {
        "document_id": document_id,
        "filename": filename,
        "notes_markdown": final_notes,
        "source_pages": source_pages,
        "total_pages": total_pages,
        "notes_style": notes_style,
    }

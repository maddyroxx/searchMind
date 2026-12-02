import json
import logging
import re
import time
from typing import Any, Dict, List, Optional, Set

from llm import complete_prompt
from notes import get_document_full_pages

# Configure logger
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("searchmind.exam")

# Batching thresholds to stay comfortably within LLM context windows
BATCH_MAX_PAGES = 5
BATCH_MAX_WORDS = 2800

VALID_QUESTION_TYPES = {"mcq", "short", "long", "mixed"}
VALID_DIFFICULTIES = {"easy", "medium", "hard", "mixed"}


def build_exam_generation_prompt(
    filename: str,
    pages: List[Dict[str, Any]],
    question_type: str = "mixed",
    difficulty: str = "mixed",
    target_count: int = 10,
    is_batch: bool = False,
    batch_index: int = 1,
    total_batches: int = 1,
) -> str:
    """
    Constructs an explicit, grounded prompt instructing the LLM to generate
    high-quality exam questions strictly from the provided PDF page text.
    """
    formatted_pages = []
    valid_page_numbers = []
    for p in pages:
        p_num = p.get("page_number", 1)
        valid_page_numbers.append(p_num)
        p_text = (p.get("text") or "").strip()
        if p_text:
            formatted_pages.append(f"=== PAGE {p_num} ===\n{p_text}")
        else:
            formatted_pages.append(f"=== PAGE {p_num} ===\n[No extractable text on this page]")

    full_context = "\n\n".join(formatted_pages)
    valid_pages_str = ", ".join(str(n) for n in valid_page_numbers)

    type_instructions = {
        "mcq": "Generate ONLY Multiple Choice Questions (MCQs). Each MCQ must have exactly 4 plausible options (A, B, C, D), exactly one unambiguously correct answer, and an explanation citing source page(s).",
        "short": "Generate ONLY Short-Answer Questions. Each must test key definitions, relationships, table lookups, or calculations, and include a clear, concise model answer and explanation citing source page(s).",
        "long": "Generate ONLY Long-Answer / Comprehensive Analysis Questions. Each must require multi-step reasoning, table joins, comparisons, or deep conceptual breakdown, with a structured answer outline, key expected points, and explanation citing source page(s).",
        "mixed": f"Generate a balanced MIX of question types: roughly 40-50% Multiple Choice (MCQ), 30-40% Short-Answer, and 20% Long-Answer questions across the target total of {target_count}.",
    }.get(question_type.lower(), "Generate a balanced mix of questions.")

    difficulty_instructions = {
        "easy": "Focus on direct recall, clear definitions, straightforward factual lookups, and explicit table rows.",
        "medium": "Focus on conceptual comprehension, comparisons, relational lookups across entities, and single-step calculations.",
        "hard": "Focus on multi-step reasoning, calculations, aggregations (max/min/avg), cross-table joins (e.g. PassengerID to BookingID to TrainID), and complex analytical deductions.",
        "mixed": "Provide a natural difficulty distribution: ~30% Easy, ~50% Medium, and ~20% Hard questions.",
    }.get(difficulty.lower(), "Provide a natural difficulty progression.")

    batch_context_note = (
        f"Batch {batch_index} of {total_batches} (Focusing on Pages {valid_pages_str})"
        if is_batch
        else f"Full Document (Pages {valid_pages_str})"
    )

    prompt = f"""You are SearchMind AI, an expert exam creator and academic assessment designer.
Your task is to generate {target_count} high-quality, rigorous exam questions strictly grounded in the uploaded PDF document "{filename}".

ASSESSMENT SPECIFICATIONS:
- Document: {filename}
- Scope: {batch_context_note}
- Allowed Source Pages: [{valid_pages_str}]
- Question Type Requested: {question_type.upper()} ({type_instructions})
- Difficulty Requested: {difficulty.upper()} ({difficulty_instructions})
- Target Question Count: {target_count}

CRITICAL GROUNDING & ACCURACY RULES:
1. Rely ONLY on the information explicitly stated in the document text below. Do NOT use outside knowledge, unverified assumptions, or external facts.
2. If tables are present (e.g., Passenger, Train, Booking, Ticket), use exact entity IDs (e.g. P101, T101, B101, TK101), values, fares, and dates verbatim.
3. Every question MUST include a "source_pages" array containing ONLY the actual page number(s) (integers from [{valid_pages_str}]) where the answer is found.
4. Avoid duplicate or near-duplicate questions. Every question must test a distinct concept, calculation, or fact.
5. If the document has limited content or text and cannot support {target_count} unique questions without hallucinating, generate ONLY as many high-quality questions as the text can strictly support, and provide an explanatory "limitation_note".

REQUIRED JSON OUTPUT FORMAT:
You must respond with ONLY valid JSON (no markdown formatting outside the JSON, no commentary).
Use the exact schema below:

{{
  "limitation_note": null,
  "questions": [
    {{
      "type": "mcq",
      "difficulty": "easy",
      "question": "Clear question text?",
      "options": [
        "A) Option 1",
        "B) Option 2",
        "C) Option 3",
        "D) Option 4"
      ],
      "correct_answer": "A) Option 1",
      "explanation": "Brief explanation referencing the source data [Page X].",
      "source_pages": [1]
    }},
    {{
      "type": "short",
      "difficulty": "medium",
      "question": "Clear short-answer question?",
      "model_answer": "Concise, complete model answer with facts and numbers.",
      "explanation": "Why this answer is correct based on the text [Page X].",
      "source_pages": [1]
    }},
    {{
      "type": "long",
      "difficulty": "hard",
      "question": "Comprehensive analysis question requiring structured answer?",
      "answer_outline": [
        "1. Identify the relevant entities...",
        "2. Step-by-step calculation or comparison...",
        "3. Final conclusion and synthesis..."
      ],
      "key_points": [
        "Specific expected point 1 with IDs/values",
        "Specific expected point 2",
        "Specific expected point 3"
      ],
      "explanation": "Comprehensive reasoning connecting facts from the document [Page X, Page Y].",
      "source_pages": [1, 2]
    }}
  ]
}}

DOCUMENT TEXT:
{full_context}

OUTPUT JSON:"""

    return prompt


def extract_json_from_llm_response(raw_text: str) -> Dict[str, Any]:
    """
    Robustly extracts and parses a JSON object from LLM response text,
    stripping markdown fences (```json ... ```) or leading/trailing commentary.
    """
    text = raw_text.strip()

    # 1. Strip markdown code fences if present
    fence_pattern = r"^```(?:json)?\s*([\s\S]*?)\s*```$"
    fence_match = re.search(fence_pattern, text, re.IGNORECASE)
    if fence_match:
        text = fence_match.group(1).strip()

    # 2. Try direct json.loads
    try:
        return json.loads(text)
    except Exception:
        pass

    # 3. Find outermost curly braces { ... }
    first_brace = text.find("{")
    last_brace = text.rfind("}")
    if first_brace != -1 and last_brace != -1 and last_brace > first_brace:
        snippet = text[first_brace : last_brace + 1]
        try:
            return json.loads(snippet)
        except Exception:
            # Try cleaning common trailing comma issues
            cleaned = re.sub(r",\s*([\]}])", r"\1", snippet)
            try:
                return json.loads(cleaned)
            except Exception as e:
                logger.warning(f"[Exam JSON] Failed to parse extracted bracket snippet: {e}")

    raise ValueError(f"Could not parse valid JSON from LLM response. Raw text snippet: {raw_text[:300]}...")


def normalize_and_validate_questions(
    raw_questions: List[Dict[str, Any]],
    valid_pages: Set[int],
    fallback_type: str = "mixed",
    fallback_difficulty: str = "mixed",
) -> List[Dict[str, Any]]:
    """
    Sanitizes, validates, and deduplicates generated question items.
    Ensures MCQs have exactly 4 options, valid source pages, and all required fields.
    """
    normalized: List[Dict[str, Any]] = []
    seen_questions: Set[str] = set()

    for item in raw_questions:
        if not isinstance(item, dict):
            continue

        q_text = (item.get("question") or "").strip()
        if not q_text or len(q_text) < 5:
            continue

        # Deduplication based on normalized question string
        clean_key = re.sub(r"[^a-z0-9]", "", q_text.lower())
        if clean_key in seen_questions:
            continue
        seen_questions.add(clean_key)

        q_type = str(item.get("type", "")).strip().lower()
        if q_type not in {"mcq", "short", "long"}:
            q_type = "short" if fallback_type == "short" else ("mcq" if fallback_type == "mcq" else "long" if fallback_type == "long" else "short")

        q_diff = str(item.get("difficulty", "")).strip().lower()
        if q_diff not in {"easy", "medium", "hard"}:
            q_diff = "medium" if fallback_difficulty == "mixed" else fallback_difficulty

        # Validate source pages
        raw_pages = item.get("source_pages", [])
        clean_pages: List[int] = []
        if isinstance(raw_pages, list):
            for sp in raw_pages:
                try:
                    p_int = int(sp)
                    if not valid_pages or p_int in valid_pages:
                        clean_pages.append(p_int)
                except (ValueError, TypeError):
                    continue
        elif isinstance(raw_pages, (int, str)):
            try:
                p_int = int(raw_pages)
                if not valid_pages or p_int in valid_pages:
                    clean_pages.append(p_int)
            except (ValueError, TypeError):
                pass

        if not clean_pages and valid_pages:
            clean_pages = [min(valid_pages)]

        question_dict: Dict[str, Any] = {
            "id": len(normalized) + 1,
            "type": q_type,
            "difficulty": q_diff,
            "question": q_text,
            "source_pages": sorted(list(set(clean_pages))),
            "explanation": (item.get("explanation") or "").strip(),
        }

        # Specific formatting per question type
        if q_type == "mcq":
            raw_options = item.get("options", [])
            options_list: List[str] = []
            if isinstance(raw_options, list):
                options_list = [str(opt).strip() for opt in raw_options if str(opt).strip()]

            # Ensure exactly 4 options
            if len(options_list) < 4:
                # Pad if LLM produced fewer than 4
                prefixes = ["A) ", "B) ", "C) ", "D) "]
                while len(options_list) < 4:
                    options_list.append(f"{prefixes[len(options_list)]}None of the above")
            elif len(options_list) > 4:
                options_list = options_list[:4]

            # Normalize option labels (A), B), C), D))
            clean_options = []
            option_letters = ["A", "B", "C", "D"]
            for idx, opt in enumerate(options_list):
                opt_text = re.sub(r"^[A-Da-d][\).\s-]+\s*", "", opt)
                clean_options.append(f"{option_letters[idx]}) {opt_text}")

            question_dict["options"] = clean_options
            correct_ans = str(item.get("correct_answer") or clean_options[0]).strip()
            # If model returned just the letter or value, match to clean option
            matched_option = next((opt for opt in clean_options if correct_ans.lower() in opt.lower()), clean_options[0])
            question_dict["correct_answer"] = matched_option

        elif q_type == "short":
            model_ans = (item.get("model_answer") or "").strip()
            if not model_ans:
                model_ans = (item.get("explanation") or "See document context for details.").strip()
            question_dict["model_answer"] = model_ans

        elif q_type == "long":
            outline = item.get("answer_outline", [])
            if isinstance(outline, list):
                outline_list = [str(step).strip() for step in outline if str(step).strip()]
            elif isinstance(outline, str) and outline.strip():
                outline_list = [line.strip() for line in outline.split("\n") if line.strip()]
            else:
                outline_list = [
                    "1. Introduction and problem statement based on source material.",
                    "2. Detailed step-by-step analysis and evidence extraction.",
                    "3. Conclusion and summary of findings.",
                ]

            key_pts = item.get("key_points", [])
            if isinstance(key_pts, list):
                key_pts_list = [str(pt).strip() for pt in key_pts if str(pt).strip()]
            elif isinstance(key_pts, str) and key_pts.strip():
                key_pts_list = [line.strip() for line in key_pts.split("\n") if line.strip()]
            else:
                key_pts_list = ["Accurate entity identification", "Correct cross-referencing", "Precise numerical computation"]

            question_dict["answer_outline"] = outline_list
            question_dict["key_points"] = key_pts_list

        normalized.append(question_dict)

    return normalized


def generate_exam_questions(
    document_id: str,
    question_type: str = "mixed",
    difficulty: str = "mixed",
    question_count: int = 10,
) -> Dict[str, Any]:
    """
    Main backend engine for Exam Preparation Mode.
    Retrieves full-document text by page, analyzes content, generates strictly grounded
    questions in batches if necessary, and returns structured JSON assessment data.
    """
    t0 = time.time()

    # Validate parameters
    q_type = (question_type or "mixed").strip().lower()
    if q_type not in VALID_QUESTION_TYPES:
        raise ValueError(f"Invalid question_type '{question_type}'. Must be one of: {sorted(list(VALID_QUESTION_TYPES))}")

    diff = (difficulty or "mixed").strip().lower()
    if diff not in VALID_DIFFICULTIES:
        raise ValueError(f"Invalid difficulty '{difficulty}'. Must be one of: {sorted(list(VALID_DIFFICULTIES))}")

    if not isinstance(question_count, int) or question_count < 5 or question_count > 30:
        raise ValueError(f"Invalid question_count '{question_count}'. Must be an integer between 5 and 30.")

    # Retrieve full document pages
    doc_data = get_document_full_pages(document_id)
    filename = doc_data.get("filename", "Uploaded Document.pdf")
    pages = doc_data.get("pages", [])

    if not pages:
        raise ValueError(f"Document '{document_id}' contains no pages.")

    total_pages = len(pages)
    valid_page_set = set(p.get("page_number", 1) for p in pages)
    total_words = sum(len((p.get("text") or "").split()) for p in pages)

    logger.info(
        f"[Exam Generator] Doc: '{filename}' ({document_id}) | Pages: {total_pages} | "
        f"Words: {total_words} | Type: {q_type} | Diff: {diff} | Target: {question_count}"
    )

    # Check for empty or scanned-image-only PDFs
    if total_words < 15:
        logger.warning(f"[Exam Generator] Document {document_id} has insufficient extractable text ({total_words} words).")
        return {
            "document_id": document_id,
            "filename": filename,
            "question_type": q_type,
            "difficulty": diff,
            "total_generated": 0,
            "questions": [],
            "limitation_note": (
                f"The document '{filename}' contains insufficient extractable text to generate grounded exam questions. "
                "It may consist of scanned images or empty pages. Optical Character Recognition (OCR) is not yet supported."
            ),
        }

    # Decide single-pass vs batched generation
    # Single-pass when document fits comfortably within typical context limits
    all_questions_raw: List[Dict[str, Any]] = []
    limitation_notes: List[str] = []

    if total_pages <= BATCH_MAX_PAGES and total_words <= BATCH_MAX_WORDS:
        prompt = build_exam_generation_prompt(
            filename=filename,
            pages=pages,
            question_type=q_type,
            difficulty=diff,
            target_count=question_count,
            is_batch=False,
        )

        raw_llm_output = complete_prompt(prompt, temperature=0.2)
        parsed_data = extract_json_from_llm_response(raw_llm_output)

        if parsed_data.get("limitation_note"):
            limitation_notes.append(parsed_data["limitation_note"])

        batch_q = parsed_data.get("questions", [])
        if isinstance(batch_q, list):
            all_questions_raw.extend(batch_q)

    else:
        # Long document: partition pages into manageable batches
        batches = []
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

        total_batches = len(batches)
        logger.info(f"[Exam Generator] Partitioned {total_pages} pages into {total_batches} batches.")

        # Distribute target question count proportionally across batches
        base_count = max(2, question_count // total_batches)
        remaining = question_count

        for b_idx, batch_pages in enumerate(batches, 1):
            if remaining <= 0:
                break
            batch_target = min(remaining, base_count)
            if b_idx == total_batches:
                batch_target = remaining

            logger.info(f"[Exam Generator] Processing Batch {b_idx}/{total_batches} for {batch_target} questions...")
            b_prompt = build_exam_generation_prompt(
                filename=filename,
                pages=batch_pages,
                question_type=q_type,
                difficulty=diff,
                target_count=batch_target,
                is_batch=True,
                batch_index=b_idx,
                total_batches=total_batches,
            )

            try:
                b_output = complete_prompt(b_prompt, temperature=0.2)
                b_data = extract_json_from_llm_response(b_output)

                if b_data.get("limitation_note"):
                    limitation_notes.append(f"Batch {b_idx}: {b_data['limitation_note']}")

                b_q = b_data.get("questions", [])
                if isinstance(b_q, list):
                    all_questions_raw.extend(b_q)
                    remaining -= len(b_q)
            except Exception as batch_err:
                logger.warning(f"[Exam Generator] Error generating questions for Batch {b_idx}: {batch_err}")

    # Validate, clean, and deduplicate questions
    cleaned_questions = normalize_and_validate_questions(
        raw_questions=all_questions_raw,
        valid_pages=valid_page_set,
        fallback_type=q_type,
        fallback_difficulty=diff,
    )

    # Trim to requested question_count if LLM produced more
    if len(cleaned_questions) > question_count:
        cleaned_questions = cleaned_questions[:question_count]

    # Re-index IDs 1..N
    for idx, q in enumerate(cleaned_questions, 1):
        q["id"] = idx

    total_generated = len(cleaned_questions)
    elapsed = time.time() - t0

    # Consolidate limitation note if fewer questions were generated
    final_limitation_note = None
    if total_generated < question_count:
        explanation = " ".join(limitation_notes) if limitation_notes else (
            f"The document content supported {total_generated} strictly grounded questions without repetition or extrapolation."
        )
        final_limitation_note = (
            f"Generated {total_generated} of {question_count} requested questions. {explanation}"
        )

    logger.info(
        f"[Exam Generator] Finished '{filename}' | Generated {total_generated}/{question_count} questions "
        f"in {elapsed:.2f}s | Type: {q_type} | Diff: {diff}"
    )

    return {
        "document_id": document_id,
        "filename": filename,
        "question_type": q_type,
        "difficulty": diff,
        "total_generated": total_generated,
        "questions": cleaned_questions,
        "limitation_note": final_limitation_note,
    }


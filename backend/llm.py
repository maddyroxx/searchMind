import os
import socket
import time
from pathlib import Path
from typing import Any, Dict, List, Optional
from dotenv import load_dotenv

# Ensure socket lookups prioritize IPv4 to prevent Windows dual-stack IPv6 connection timeouts
try:
    _orig_getaddrinfo = socket.getaddrinfo
    def _getaddrinfo_ipv4_first(*args, **kwargs):
        res = _orig_getaddrinfo(*args, **kwargs)
        v4 = [r for r in res if r[0] == socket.AF_INET]
        return v4 if v4 else res
    socket.getaddrinfo = _getaddrinfo_ipv4_first
except Exception:
    pass

from google import genai

# Load environment variables from backend/.env if present
BACKEND_DIR = Path(__file__).resolve().parent
ENV_PATH = BACKEND_DIR / ".env"
load_dotenv(dotenv_path=ENV_PATH)


def get_llm_provider_info() -> Dict[str, Optional[str]]:
    """Detects which LLM provider has an API key configured."""
    # Reload .env dynamically so newly added/modified keys are detected immediately
    if ENV_PATH.exists():
        load_dotenv(dotenv_path=ENV_PATH, override=True)

    gemini_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
    groq_key = os.getenv("GROQ_API_KEY")
    openai_key = os.getenv("OPENAI_API_KEY")
    override_model = os.getenv("LLM_MODEL")

    if gemini_key:
        return {
            "provider": "gemini",
            "api_key": gemini_key,
            "model": override_model or "gemini-3.5-flash",
        }
    elif groq_key:
        return {
            "provider": "groq",
            "api_key": groq_key,
            "model": override_model or "llama-3.1-8b-instant",
        }
    elif openai_key:
        return {
            "provider": "openai",
            "api_key": openai_key,
            "model": override_model or "gpt-4o-mini",
        }
    else:
        return {
            "provider": None,
            "api_key": None,
            "model": None,
        }


def build_rag_prompt(
    question: str,
    context_chunks: List[Dict[str, Any]],
    context_snippet: Optional[str] = None,
    conversation_history: Optional[List[Dict[str, str]]] = None,
) -> str:
    """
    Builds a strict, hallucination-resistant RAG prompt with explicit instructions
    for relational table joins, calculations, aggregations, and page citations.
    Supports contextual doubt resolution and multi-turn study conversations.
    """
    formatted_context_parts = []
    for idx, chunk in enumerate(context_chunks, 1):
        page_num = chunk.get("page_number", 1)
        text = chunk.get("text", "").strip()
        formatted_context_parts.append(
            f"--- Context Excerpt {idx} [Page {page_num}] ---\n{text}"
        )

    full_context = "\n\n".join(formatted_context_parts)

    active_context_block = ""
    if context_snippet and context_snippet.strip():
        active_context_block = f"""
ACTIVE STUDY CONTEXT (Current Note Section / Exam Question / Selected Text):
{context_snippet.strip()}

SPECIAL DOUBT ASSISTANT INSTRUCTIONS:
- The student is actively reading or solving the material in the active study context above. Address their doubt directly in relation to this context and the retrieved excerpts below.
- Do NOT reveal the direct answer or correct option to an MCQ/exam question merely because the student asks a conceptual doubt or clarification about it. Explain the underlying concept, rule, or method to help them understand, unless the student explicitly asks to reveal or explain the answer.
"""

    history_block = ""
    if conversation_history:
        # Take up to last 6 messages
        recent_history = conversation_history[-6:]
        lines = []
        for msg in recent_history:
            role = "Student" if msg.get("role") in ("user", "student") else "Assistant"
            content = (msg.get("content") or "").strip()
            if content:
                lines.append(f"{role}: {content}")
        if lines:
            history_block = "\nRECENT CONVERSATION HISTORY:\n" + "\n".join(lines) + "\n"

    prompt = f"""You are SearchMind AI, an intelligent PDF study and doubt assistant.
Your task is to answer the user's question or resolve their doubt accurately and strictly based on the provided PDF context excerpts below.
{active_context_block}
CRITICAL INSTRUCTIONS:
1. Rely ONLY on the information explicitly stated in the context excerpts below. Do NOT use outside knowledge, assumptions, or external facts.
2. For questions involving tables, relational lookups, or calculations:
   - Identify the relevant tables and columns needed (e.g., Passenger, Train, Booking, Ticket).
   - Carefully connect/join rows across tables using matching key identifiers (e.g. BookingID links Ticket and Booking; PassengerID links Booking and Passenger; TrainID links Booking and Train).
   - Perform simple calculations, aggregations, or comparisons (such as finding maximum/minimum values, calculating averages, comparing values, and filtering) directly from the provided table values. Show the step-by-step reasoning or calculation where helpful.
3. If and ONLY if the required rows, columns, or values are genuinely absent from all provided excerpts, state clearly: "The provided PDF document does not contain enough information to answer this question."
4. You MUST include page citations in square brackets for every fact, value, or row used (e.g. [Page 1], [Page 2]).
5. Maintain a clear, objective, and well-structured answer.
{history_block}
DOCUMENT CONTEXT:
{full_context}

STUDENT DOUBT / QUESTION:
{question}

ANSWER (With step-by-step table joins/calculations if applicable, and [Page X] citations):"""

    return prompt


def complete_prompt(prompt: str, temperature: float = 0.2) -> str:
    """
    Executes a prompt against the configured LLM provider (Gemini, Groq, or OpenAI)
    with automatic model fallback handling, temperature control, and provider error reporting.
    """
    provider_info = get_llm_provider_info()
    provider = provider_info["provider"]
    api_key = provider_info["api_key"]
    model_name = provider_info["model"]

    if not provider or not api_key:
        raise ValueError(
            "No LLM API key configured. Please set GEMINI_API_KEY (or GROQ_API_KEY / OPENAI_API_KEY) "
            "in your backend/.env file. Refer to backend/.env.example for instructions."
        )

    try:
        # 1. Google Gemini via official google-genai SDK
        if provider == "gemini":
            client = genai.Client(api_key=api_key)
            models_to_try = [model_name]
            for candidate in ["gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3-flash-preview"]:
                if candidate not in models_to_try:
                    models_to_try.append(candidate)

            last_exc = None
            response = None

            # Attempt across candidate models with backoff if a 503 high-demand spike occurs
            for attempt in range(2):
                for m in models_to_try:
                    try:
                        response = client.models.generate_content(
                            model=m,
                            contents=prompt,
                        )
                        if response and response.text:
                            break
                    except Exception as exc:
                        last_exc = exc
                        err_str = str(exc).lower()
                        if "503" in err_str or "unavailable" in err_str or "high demand" in err_str:
                            time.sleep(1.5)
                        continue

                if response and response.text:
                    break

            if not response or not response.text:
                if last_exc:
                    raise last_exc
                raise RuntimeError("Empty response received from Gemini API.")

            answer_text = response.text or ""
            return answer_text.strip()

        # 2. Groq via groq
        elif provider == "groq":
            from groq import Groq
            client = Groq(api_key=api_key)
            chat_completion = client.chat.completions.create(
                model=model_name,
                messages=[
                    {"role": "user", "content": prompt}
                ],
                temperature=temperature,
            )
            answer_text = chat_completion.choices[0].message.content or ""
            return answer_text.strip()

        # 3. OpenAI via openai
        elif provider == "openai":
            from openai import OpenAI
            client = OpenAI(api_key=api_key)
            chat_completion = client.chat.completions.create(
                model=model_name,
                messages=[
                    {"role": "user", "content": prompt}
                ],
                temperature=temperature,
            )
            answer_text = chat_completion.choices[0].message.content or ""
            return answer_text.strip()

        else:
            raise ValueError(f"Unsupported LLM provider: {provider}")

    except Exception as exc:
        raise RuntimeError(f"Error communicating with {provider} LLM API: {str(exc)}")


def generate_rag_answer(
    question: str,
    context_chunks: List[Dict[str, Any]],
    context_snippet: Optional[str] = None,
    conversation_history: Optional[List[Dict[str, str]]] = None,
) -> str:
    """
    Calls the configured LLM provider to synthesize an answer based strictly
    on the retrieved chunks using the official Google Gen AI Python SDK (google-genai).
    Supports optional active context snippets and follow-up conversation history.
    """
    if not context_chunks:
        return "The provided PDF document does not contain enough information to answer this question."

    prompt = build_rag_prompt(
        question=question,
        context_chunks=context_chunks,
        context_snippet=context_snippet,
        conversation_history=conversation_history,
    )
    return complete_prompt(prompt, temperature=0.1)

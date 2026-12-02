# SearchMind AI

> An intelligent, minimal AI study assistant for deep document comprehension — combining table-aware PDF RAG Q&A, full-document Study Notes with PDF export, Exam Preparation quizzes, a persistent Side-by-Side Doubt Assistant, a Saved Study Library, and Supabase-backed user ownership & private PDF storage.

---

## Table of Contents

1. [What Has Been Built](#what-has-been-built)
2. [Tech Stack](#tech-stack)
3. [Project Structure](#project-structure)
4. [API Reference](#api-reference)
5. [Local Setup & Environment Variables](#local-setup--environment-variables)
6. [Database & Migration Notes](#database--migration-notes)
7. [Running Tests & Builds](#running-tests--builds)

---

## What Has Been Built

SearchMind AI was built incrementally through the following major milestones:

### 1. Table-Aware PDF Ingestion & Multi-Table RAG Pipeline (`backend/rag.py`, `backend/llm.py`)
- **PDF Parsing with Table Preservation**: Uses **PyMuPDF** (`pymupdf` / `fitz`) and `page.find_tables()` to extract text page-by-page while converting detected tables into Markdown tables so column headers remain attached to data rows.
- **Smart Chunking**: Splits prose (~220 words with ~45-word overlap) and table blocks while preserving page numbers and table headers across chunks.
- **Complexity-Aware Retrieval**: `is_multi_table_or_aggregate_query()` detects relational joins, aggregations (`max`, `min`, `avg`), comparisons, counts, and filtering queries to expand retrieval (up to 8 chunks with targeted sub-queries) while keeping standard factual lookups fast (`top_k=4`).
- **Document & User Isolation**: Indexed with local `SentenceTransformer("all-MiniLM-L6-v2")` embeddings in **ChromaDB** (`pdf_knowledge_base`, cosine distance) and filtered by `document_id` (plus server-side ownership checks).
- **Grounded LLM Dispatch**: Uses the official `google-genai` SDK (with model fallback and retry handling, plus optional Groq / OpenAI provider support in `backend/llm.py`) with strict instructions to rely solely on retrieved PDF content and cite `[Page X]` sources.

### 2. Interactive "Ask Anything" PDF Assistant (`frontend/src/components/PdfChatArea.jsx`)
- Multi-turn Q&A interface scoped to the active `document_id`.
- Renders Markdown answers and clickable page-number badges that navigate directly to the referenced page in the **Pages** viewer.
- Handles loading, empty-input validation, and API errors cleanly within the white and sage-green UI.

### 3. Full-Document Study Notes Generator & PDF Export (`backend/notes.py`, `frontend/src/components/PdfNotesViewer.jsx`)
- **Complete Document Coverage**: Reads full extracted pages from `extracted_docs/` (falling back to ChromaDB chunk reassembly when needed) rather than only top-k RAG chunks.
- **Batch Map-Reduce for Long PDFs**: Automatically processes multi-page documents in context-safe batches (`BATCH_MAX_PAGES = 4`, `BATCH_MAX_WORDS = 2500`) and synthesizes them into unified notes.
- **Structured Output**: Generates GitHub-Flavored Markdown with document overview, definitions, formulas/examples, summarized Markdown tables, checklists, `[Page X]` citations, and warnings for unreadable/scanned pages.
- **Client-Side PDF Download**: Dynamically loads `html2pdf.js` to export the styled preview cleanly to PDF without calling the LLM again or sending notes to third-party servers.

### 4. Exam Preparation Mode (`backend/exam.py`, `frontend/src/components/PdfExamViewer.jsx`)
- **Configurable Exam Builder**: Choose Question Type (`mcq`, `short`, `long`, `mixed`), Difficulty (`easy`, `medium`, `hard`, `mixed`), and Question Count (`5–30`, default `10`).
- **Grounded Generation**: Uses full-document batching and duplicate detection to generate questions strictly from PDF content with page citations.
- **Interactive Exam & Review Experience**:
  - One-question-at-a-time navigation with progress tracking.
  - MCQs with 4 options, automatic grading, and explanations.
  - Short-answer and long-answer questions with model answers, structured outlines, and key points for self-review.
  - Filterable post-exam review screen (`all`, `mcq`, `self-review`).

### 5. Persistent Side-by-Side Doubt Assistant (`frontend/src/components/PdfDoubtPanel.jsx`)
- **Split-Screen Workspace**: Displays Study Notes or Exam Prep alongside a sticky Doubt Assistant panel (~68% reading / ~32% chat on desktop; slide-over drawer on mobile) so reading scroll position and active MCQ state never reset.
- **Contextual Actions**:
  - Highlight any passage in Study Notes → click **"Ask doubt about selection"**.
  - Click **"Ask about section"** on any `H2` section header in Study Notes.
  - Click **"Ask about this question"** inside an active or reviewed exam question.
- **Exam Answer Protection**: Prompts instruct the assistant to explain underlying concepts and methods without spoiling MCQ answers unless explicitly requested.
- **Persistent Conversation**: Multi-turn history (`conversation_history`) stays intact when switching between **Study Notes** and **Exam Prep**.

### 6. Saved PDF Library & Persistent Study Progress (`backend/library.py`, `frontend/src/components/PdfLibrary.jsx`, `frontend/src/components/SearchArea.jsx`)
- **SQLite Persistence (`backend/library.db`)**: Stores document metadata (`documents` table) and workspace state (`study_progress` table) in WAL mode with foreign-key cascading deletes.
- **Library Workspace**:
  - Cards displaying title, original filename, page count, notes/exam/doubt status pills, upload time, and last-studied time.
  - Search by title/filename and sort by `Recently Studied`, `Recently Uploaded`, or `Title (A–Z)`.
  - Inline/modal **Rename** and confirmed **Delete** (safely removes SQLite records, cloud storage object, `extracted_docs/` JSON, and ChromaDB chunks).
- **Automatic Session Restoration**: Debounced `PUT /api/pdf/library/{document_id}/progress` saves active tab, last viewed page, generated notes, exam state/answers/review status, and doubt history per document.

### 7. Cloud Authentication, Ownership Enforcement & Private PDF Storage (`backend/auth.py`, `backend/storage.py`, `frontend/src/auth.js`, `frontend/src/api.js`, `frontend/src/components/AuthScreen.jsx`)
- **Supabase Auth**: Email/password signup & login plus Google OAuth support in `AuthScreen.jsx`, with automatic token refresh and logout cleanup in `App.jsx`.
- **Shared Authenticated Fetch (`frontend/src/api.js`)**: Attaches `Authorization: Bearer <token>`, refreshes expired tokens once on `401`, and signs out gracefully on invalid sessions.
- **Backend Ownership Validation**: `get_current_user` verifies bearer tokens against Supabase `/auth/v1/user`. Every PDF, Library, Progress, Notes, Exam, Retrieval, and Ask endpoint enforces `owner_id == current_user["id"]`.
- **Private Cloud PDF Storage (`backend/storage.py`)**: Stores uploaded PDF bytes in a private Supabase Storage bucket (`user-pdfs`) under `{user_id}/{document_id}/{filename}` using the backend-only `SUPABASE_SERVICE_ROLE_KEY`, and streams files through authenticated `GET /api/pdf/library/{document_id}/file` without exposing public URLs or service-role keys.
- **Non-Destructive Migration**: Legacy documents retain `owner_id = NULL` on disk without being exposed to unauthorized users (see [`backend/AUTH_MIGRATION.md`](backend/AUTH_MIGRATION.md)).

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, Vite 8, Tailwind CSS v4, Lucide React, `react-markdown`, `remark-gfm`, `html2pdf.js` |
| **Frontend Auth & Tests** | `@supabase/supabase-js`, Vitest, React Testing Library, jsdom, ESLint |
| **Backend API** | Python, FastAPI, Uvicorn, Pydantic v2, `python-multipart`, `python-dotenv` |
| **PDF & Vector Search** | PyMuPDF (`pymupdf`), `sentence-transformers` (`all-MiniLM-L6-v2`), ChromaDB |
| **LLM Providers** | Google Gemini (`google-genai` SDK), plus optional Groq & OpenAI support |
| **Database & Storage** | SQLite (`library.db`), Supabase Auth, Supabase Storage (`user-pdfs`) |

---

## Project Structure

```text
searchmmind/
├── backend/
│   ├── main.py                  # FastAPI app, routes, PDF upload & ownership enforcement
│   ├── auth.py                  # Supabase Bearer JWT verification dependency
│   ├── storage.py               # Private Supabase Storage bucket (user-pdfs) helper
│   ├── library.py               # SQLite metadata & study_progress persistence
│   ├── rag.py                   # Table-aware chunking, ChromaDB indexing & retrieval
│   ├── llm.py                   # Multi-provider LLM dispatch & grounded RAG prompts
│   ├── notes.py                 # Full-document notes generator (single-pass & batched)
│   ├── exam.py                  # Exam question generator (MCQ / Short / Long / Mixed)
│   ├── requirements.txt         # Python dependencies
│   ├── .env.example             # Backend environment variable template
│   ├── AUTH_MIGRATION.md        # Supabase setup, private storage & migration guide
│   └── test_*.py                # Backend unit & integration tests
├── frontend/
│   ├── src/
│   │   ├── App.jsx              # Root shell, auth session lifecycle & workspace routing
│   │   ├── api.js               # Authenticated fetch wrapper with 401 token refresh
│   │   ├── auth.js              # Supabase browser client setup
│   │   ├── config.js            # API_BASE_URL configuration
│   │   └── components/
│   │       ├── AuthScreen.jsx         # Email/password & Google OAuth login/signup UI
│   │       ├── Navbar.jsx             # Navigation bar, Saved Library link & logout
│   │       ├── SearchArea.jsx         # Web / PDF / Library modes & progress autosave
│   │       ├── PdfLibrary.jsx         # Saved PDF cards, search, sort, rename, delete
│   │       ├── PdfNotesViewer.jsx     # Study Notes preview, citations & PDF download
│   │       ├── PdfExamViewer.jsx      # Exam setup, question-taking & review scoring
│   │       ├── PdfDoubtPanel.jsx      # Persistent side-by-side / mobile doubt chat
│   │       ├── PdfChatArea.jsx        # Ask Anything Q&A tab
│   │       ├── PdfExtractedViewer.jsx # Page-by-page extracted text viewer
│   │       ├── SuggestedPrompts.jsx   # Web search prompt suggestions
│   │       └── Footer.jsx             # Footer section
│   ├── package.json
│   └── .env.example             # Frontend environment variable template
└── .gitignore
```

---

## API Reference

All `/api/*` routes require a valid `Authorization: Bearer <supabase_access_token>` header and enforce per-user document ownership.

| Method & Path | Description |
| :--- | :--- |
| `GET /` | Backend health check |
| `GET /api/auth/me` | Return authenticated user identity (`id`, `email`) |
| `POST /api/pdf/upload` | Upload PDF, store private copy in Supabase Storage, extract pages, index chunks in ChromaDB, and register in SQLite |
| `GET /api/pdf/library` | List authenticated user's saved PDFs (`search`, `sort_by`) |
| `GET /api/pdf/library/{document_id}` | Fetch document metadata, extracted pages, and restored study progress |
| `GET /api/pdf/library/{document_id}/file` | Stream original PDF securely after ownership validation |
| `PATCH /api/pdf/library/{document_id}/rename` | Rename saved document title |
| `DELETE /api/pdf/library/{document_id}` | Delete document metadata, cloud object, extracted text, and ChromaDB chunks |
| `POST /api/pdf/library/{document_id}/study` | Touch `last_studied_at` timestamp |
| `GET /api/pdf/library/{document_id}/progress` | Get persisted study progress for a document |
| `PUT /api/pdf/library/{document_id}/progress` | Save/update study progress (page, notes, exam state, doubts, active tab) |
| `POST /api/pdf/retrieve` | Retrieve top relevant ChromaDB chunks for a document |
| `POST /api/pdf/ask` | Grounded RAG Q&A (supports `context_snippet` and `conversation_history`) |
| `POST /api/pdf/notes` | Generate Markdown study notes across the full PDF |
| `POST /api/pdf/exam` | Generate MCQ / Short / Long / Mixed exam questions from full PDF text |

---

## Local Setup & Environment Variables

> **Security Notice**: Never commit real `.env` files, API keys, or `SUPABASE_SERVICE_ROLE_KEY`. Only `.env.example` templates are tracked in this repository.

### 1. Backend Setup

```bash
cd backend
python -m venv venv
# Windows PowerShell:
.\venv\Scripts\Activate.ps1
# macOS/Linux:
# source venv/bin/activate

pip install -r requirements.txt
cp .env.example .env
```

Edit `backend/.env` with your keys:

```dotenv
GEMINI_API_KEY=your_gemini_api_key_here
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your_supabase_publishable_or_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
```

Start the FastAPI backend:

```bash
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

### 2. Frontend Setup

```bash
cd frontend
npm install
cp .env.example .env.local
```

Edit `frontend/.env.local` (never put `SUPABASE_SERVICE_ROLE_KEY` in any `VITE_*` variable):

```dotenv
VITE_API_BASE_URL=http://127.0.0.1:8000
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your_supabase_publishable_or_anon_key
```

Start the Vite dev server:

```bash
npm run dev
```

Open **`http://localhost:5173`** in your browser.

---

## Database & Migration Notes

- Detailed instructions for Supabase Email/Password + Google OAuth setup, private bucket configuration (`user-pdfs`), and optional administrator reassignment for legacy `owner_id IS NULL` rows are documented in [`backend/AUTH_MIGRATION.md`](backend/AUTH_MIGRATION.md).

---

## Running Tests & Builds

### Backend Tests
```powershell
.\backend\venv\Scripts\python.exe -m pytest backend\test_auth_ownership.py -q
```

### Frontend Tests, Linting & Production Build
```powershell
cd frontend
npm test
npm run lint
npm run build
```

# 🤖 SiteChat AI – Full-Stack Website RAG Platform

[![Live Demo](https://img.shields.io/badge/LIVE%20DEMO-%F0%9F%9A%80-F97316?style=for-the-badge)](https://site-chat-ai-khaki.vercel.app)

![Python](https://img.shields.io/badge/PYTHON-3.11%2B-3776AB?style=for-the-badge&logo=python&logoColor=white)

![FastAPI](https://img.shields.io/badge/FASTAPI-0.115-009688?style=for-the-badge&logo=fastapi&logoColor=white)

![MongoDB Atlas](https://img.shields.io/badge/MONGODB-ATLAS%20VECTOR-47A248?style=for-the-badge&logo=mongodb&logoColor=white)

![Google Gemini](https://img.shields.io/badge/GEMINI-3.5%20FLASH%20LITE-FF2E3B?style=for-the-badge&logo=googlegemini&logoColor=white)

![React](https://img.shields.io/badge/REACT-19%20%2B%20TS-61DAFB?style=for-the-badge&logo=react&logoColor=0B0B0F)

![Playwright](https://img.shields.io/badge/PLAYWRIGHT-SCRAPER-2EAD33?style=for-the-badge&logo=playwright&logoColor=white)

![Tailwind CSS](https://img.shields.io/badge/TAILWIND-GLASSMORPHISM-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)

**SiteChat AI** is a production-ready, full-stack Retrieval-Augmented Generation (RAG) platform that scrapes any website, splits its content into smart semantic chunks, generates vector embeddings, stores them in **MongoDB Atlas Vector Search**, and lets users chat with the website using real-time streaming responses and clickable inline citations.

---

## Key Features

- **Multi-Mode Web Scraper & Crawler:**
  - Single Page Scrape or Full Site Crawl (`max_pages`, `max_depth`, same-domain BFS).
  - Handles static HTML (`httpx` + `BeautifulSoup4`) **and** JavaScript-rendered SPAs (`Playwright` headless Chromium fallback/upgrade).
  - Strips navbars, footers, ads, scripts, hidden elements, and cookie consent banners.
  - Respects `robots.txt` and deduplicates URLs & SHA-256 content hashes.
  - Real-time indexing progress via Server-Sent Events (SSE).
- **Smart Chunking & Embedding Pipeline:**
  - Recursive semantic/Markdown text splitting (`chunk_size=800`, `chunk_overlap=150`) preserving headings, paragraphs, sentences, and token counts (`tiktoken`).
  - Batched embeddings with exponential backoff retry and rate-limit handling.
  - Safe re-indexing (only replaces existing chunks after the new index completes).
- **Hybrid RAG Q&A Engine:**
  - MongoDB Atlas `$vectorSearch` filtered by `site_id` with cosine similarity + lexical keyword reranking.
  - Score threshold guard prevents hallucinations when content is missing from the site.
  - Multi-turn conversational memory with automatic follow-up query rewriting.
  - Token-by-token streaming responses via SSE with inline clickable citations (`[[1]](url)`) and expandable source cards.
- **Full Chat & Workspace UI:**
  - Modern React + TypeScript + Tailwind CSS dashboard with dark/light mode.
  - Site status badges, live progress bars, Re-index, cascading Delete (site + chunks + conversations).
  - Auto-generated starter questions per indexed website.
  - Multiple conversation threads, thread deletion, copy individual answers, and Export to Markdown.
- **Security & Provider Flexibility:**
  - Built-in **SSRF protection** blocking `localhost`, private/link-local/reserved IP ranges, and unsafe redirects.
  - Default **Google Gemini API** (`gemini-3.5-flash-lite` + `gemini-embedding-001` 768-dim) with zero-code `.env` switching to **OpenAI** or **Ollama**.

---

## Project Structure

```text
WebpageChatbot/
├── .env.example                 # Environment variables template
├── .gitignore
├── README.md
├── backend/
│   ├── requirements.txt         # Pinned Python dependencies
│   ├── setup_mongo_index.py     # MongoDB collections & Atlas Vector Search index setup
│   └── app/
│       ├── main.py              # FastAPI app, CORS, request logging, lifespan
│       ├── config.py            # Pydantic settings loader
│       ├── db/
│       │   ├── mongo.py         # Async Motor connection & standard indexes
│       │   └── vector_search.py # Atlas $vectorSearch + hybrid lexical reranker
│       ├── models/
│       │   └── schemas.py       # Pydantic v2 API schemas
│       ├── routes/
│       │   ├── health.py        # GET /api/health
│       │   ├── sites.py         # Site CRUD, re-index, SSE progress
│       │   └── chat.py          # SSE RAG chat, threads, Markdown export
│       ├── services/
│       │   ├── llm_provider.py  # Gemini / OpenAI / Ollama abstraction
│       │   ├── scraper.py       # Playwright + BeautifulSoup4 crawler
│       │   ├── chunker.py       # Recursive Markdown chunker + tiktoken
│       │   ├── indexer.py       # Background pipeline + SSE broadcaster
│       │   └── rag.py           # Query rewriting + grounded streaming RAG
│       └── utils/
│           ├── logging.py       # Structured logging config
│           ├── security.py      # SSRF validation
│           └── text_hash.py     # URL normalization & content hashing
└── frontend/
    ├── package.json
    ├── vite.config.ts
    ├── tailwind.config.js
    └── src/
        ├── api/client.ts        # Typed REST + SSE client
        ├── types/index.ts       # Shared TypeScript interfaces
        ├── hooks/               # Theme & live progress SSE hooks
        ├── components/          # Navbar, AddSiteModal, SiteCard, ChatView, etc.
        ├── pages/Dashboard.tsx  # Site Library dashboard
        └── App.tsx
```

---

## Prerequisites

- **Python 3.11+** (tested with Python 3.13)
- **Node.js 18+** and `npm`
- **MongoDB Atlas** cluster (M0 free tier or higher supports Atlas Vector Search)
- **Google Gemini API Key** (free tier available from Google AI Studio) — or OpenAI / Ollama

---

## Step-by-Step Setup

### 1. Configure Environment Variables

Copy `.env.example` to `.env` in the project root:

```bash
cp .env.example .env
```

Edit `.env` and fill in your credentials:

```env
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority
MONGODB_DB_NAME=sitechat_ai
VECTOR_INDEX_NAME=vector_index
EMBEDDING_DIMENSIONS=768

LLM_PROVIDER=gemini
EMBEDDING_PROVIDER=gemini
GEMINI_API_KEY=your_actual_gemini_api_key
GEMINI_CHAT_MODEL=gemini-3.5-flash-lite
GEMINI_EMBEDDING_MODEL=gemini-embedding-001
```

> **Note:** Make sure your current IP address is allowlisted in **MongoDB Atlas -> Network Access**.

### 2. Backend Setup (FastAPI)

```bash
cd backend

# Create and activate a virtual environment
python -m venv .venv
# Windows (PowerShell):
.\.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

# Install pinned dependencies
pip install -r requirements.txt

# Install Playwright Chromium (for JavaScript-rendered SPAs)
playwright install chromium
```

### 3. Create MongoDB Atlas Vector Search Index

Run the setup script from `backend/`:

```bash
python setup_mongo_index.py
```

This creates the `sites`, `chunks`, and `conversations` collections, sets up standard indexes, and creates the `vector_index` Atlas Vector Search index. If your cluster tier requires creating search indexes in the Atlas UI, the script prints the exact JSON below to paste into **Atlas Search -> Create Search Index -> Atlas Vector Search -> JSON Editor**:

```json
{
  "fields": [
    {
      "type": "vector",
      "path": "embedding",
      "numDimensions": 768,
      "similarity": "cosine"
    },
    {
      "type": "filter",
      "path": "site_id"
    }
  ]
}
```

### 4. Start the Backend Server

```bash
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Verify the API is running:
- Interactive docs: `http://localhost:8000/docs`
- Health check: `http://localhost:8000/api/health`

### 5. Frontend Setup (React + Vite + Tailwind CSS)

In a new terminal window:

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser.

---

## Switching LLM / Embedding Providers

### OpenAI
```env
LLM_PROVIDER=openai
EMBEDDING_PROVIDER=openai
OPENAI_API_KEY=sk-...
OPENAI_CHAT_MODEL=gpt-4o-mini
OPENAI_EMBEDDING_MODEL=text-embedding-3-small
EMBEDDING_DIMENSIONS=1536
```
*(Update `numDimensions` in your Atlas Vector Search index to `1536`.)*

### Ollama (Local)
```env
LLM_PROVIDER=ollama
EMBEDDING_PROVIDER=ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_CHAT_MODEL=llama3.2
OLLAMA_EMBEDDING_MODEL=nomic-embed-text
EMBEDDING_DIMENSIONS=768
```

---

## API Reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/health` | Check MongoDB, Vector Index, and API key status |
| `POST` | `/api/sites` | Validate URL (SSRF check) & start background indexing |
| `GET` | `/api/sites` | List all indexed websites |
| `GET` | `/api/sites/{site_id}` | Get website details & starter questions |
| `GET` | `/api/sites/{site_id}/progress` | SSE stream of live indexing progress |
| `POST` | `/api/sites/{site_id}/reindex` | Re-scrape and re-embed a website |
| `DELETE` | `/api/sites/{site_id}` | Cascading delete of site, chunks, and conversations |
| `POST` | `/api/chat/stream` | SSE streaming RAG chat endpoint |
| `GET` | `/api/sites/{site_id}/conversations` | List conversation threads for a site |
| `GET` | `/api/conversations/{session_id}` | Load full message history |
| `DELETE` | `/api/conversations/{session_id}` | Delete a conversation thread |
| `GET` | `/api/conversations/{session_id}/export` | Export conversation as Markdown download |

---

## Troubleshooting

- **"Atlas Vector Search index not found":** Ensure `vector_index` is created on database `sitechat_ai`, collection `chunks`, and shows status `Ready` in Atlas. Re-run `python backend/setup_mongo_index.py`.
- **Playwright launch errors:** Run `playwright install chromium`. If Chromium cannot be installed, SiteChat AI automatically falls back to `httpx` + `BeautifulSoup4` for static HTML sites (or set `SCRAPER_USE_PLAYWRIGHT=false` in `.env`).
- **Gemini 429 / Quota errors:** Indexing automatically retries with exponential backoff. For very large sites, lower `max_pages` or reduce `EMBEDDING_BATCH_SIZE` in `.env`.
- **CORS issues:** Ensure `CORS_ORIGINS` in `.env` includes your frontend URL (default `http://localhost:5173,http://127.0.0.1:5173`).
- **Testing local websites:** By default SSRF protection blocks `localhost` and private IPs. Only set `SSRF_ALLOW_LOCAL=true` in trusted local development environments.

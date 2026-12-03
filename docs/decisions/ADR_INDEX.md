# Architecture Decision Records (ADR Index)

- **ADR-001 (Frontend):** React 19 + TypeScript + Vite + Tailwind CSS v4 SPA (`frontend/`).
- **ADR-002 (Backend & Auth):** FastAPI + Pydantic with server-side RBAC policy middleware (`services/api/core/`).
- **ADR-003 (Database):** SQLite (`compliance_pulse.db`) for Day 05 local baseline; PostgreSQL + `pgvector` planned for Day 06.
- **ADR-004 (RAG Indexing):** Pre-filtered tenant-scoped policy store with atomic `ACTIVE` / `SUPERSEDED` version switching.
- **ADR-005 (Checkpointer):** `SqliteSaver` (`checkpoints.db`) for durable `interrupt()` / `Command(resume=...)` across restarts; `PostgresSaver` in Day 06.
- **ADR-006 (Model Adapter):** Google Gemini REST API (`gemini-3.5-flash-lite`) with deterministic HTTP 429 fallback (`services/api/llm.py`).
- **ADR-007 (Approval & Idempotency):** Canonical SHA-256 `args_digest` + `BR-07` Separation of Duties + single-use export receipts.

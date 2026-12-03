# AGENTS.md — CompliancePulse Engineering Governance

## 1. Project Identity & Scope
- **Project Name:** CompliancePulse (Enterprise B2B Security Compliance & RFP Assurance)
- **Environment:** Local Windows development (`C:\Users\vamsi\compliance-pulse`) using Google Antigravity IDE.
- **Current Verified Baseline:** Day 05 Complete (`commit 7e0ac43`, 14/14 pytest tests passing).

## 2. Locked Technology Stack
- **Frontend:** React 19 + TypeScript + Vite + Tailwind CSS v4 (`frontend/`, 17 screens `SCR-001` to `SCR-017`).
- **Backend:** Python 3.14 + FastAPI + Pydantic (`services/api/`).
- **Persistence & Checkpointer:** SQLite (`compliance_pulse.db`, `checkpoints.db` via `SqliteSaver`) for Day 05; PostgreSQL + `pgvector` + `PostgresSaver` planned for Day 06.
- **Model Provider:** Google Gemini REST API (`gemini-3.5-flash-lite`) via `services/api/llm.py` with HTTP 429 deterministic fallback.

## 3. Non-Negotiable Security & Business Invariants
1. **BR-06 (Pre-Retrieval Tenant Isolation):** Every RAG and database query MUST filter `WHERE tenant_id = actor_tenant` BEFORE ranking or returning rows. Never derive `tenant_id` from untrusted request bodies.
2. **BR-07 (Separation of Duties):** `reviewer_id != initiator_id` and `reviewer_role == "COMPLIANCE_LEAD"` must be enforced server-side before resuming any `G-08` human approval gate.
3. **Immutable Frozen Proposals:** Canonical SHA-256 `args_digest` cannot change after `PENDING_REVIEW`; any mismatch invalidates the proposal (`HTTP 409`).
4. **Citation & Abstention Rule:** Answers must only cite retrieved `ACTIVE` chunks (`[Source: DOC-ID, vX.Y, p.N]`). If evidence is absent, return `ABSTAINED`.
5. **Zero Secrets in Code/Logs:** Keep all API keys in `.env` / `.env.local` (git-ignored).

## 4. Mandatory Preflight & Stop Conditions for Coding Agent
- **Before writing or editing code:** Read `AGENTS.md`, `docs/prd/COMPLIANCEPULSE_FULL_PRD.md`, and `docs/decisions/ADR_INDEX.md`. Propose exact files, commands, and tests first, and wait for user approval.
- **STOP immediately if:**
  - A requested change bypasses tenant isolation (`BR-06`) or human approval (`G-08` / `BR-07`).
  - A paid API tier or real customer data is introduced.
  - Existing 14 `pytest` tests regress.

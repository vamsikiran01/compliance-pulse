# CompliancePulse — Enterprise AI Security & RFP Assurance

**Live Public Demo:** https://compliance-pulse-brown.vercel.app

CompliancePulse is a multi-tenant B2B AI Security Compliance and RFP Assurance platform built with FastAPI, LangGraph (`SqliteSaver`), SQLite, Google Gemini API (`gemini-3.5-flash-lite`), and React 19 + TypeScript + Vite.

## Core Capabilities & Guardrails
* **Enterprise Auth & Multi-Format Ingestion (FR-001):** Bearer session validation (`401`/`403` enforcement) and policy ingestion for `.pdf` (`pypdf`), `.docx` (`python-docx`), `.txt`, `.md`, and `.csv` with MD5/SHA-256 deduplication.
* **Tenant-Isolated Versioned Policy RAG (FR-002, BR-06):** Enforces server-bound session `tenant_id` isolation, excludes superseded policy revisions (`v1.0` vs. active `v2.0`), uses Hybrid Semantic TF-IDF Cosine + synonym retrieval, emits grounded inline citations, flags conflicting clauses (`CONFLICT_REVIEW`), and abstains on out-of-scope queries.
* **Stateful LangGraph HITL & Separation of Duties (FR-003, BR-07):** 4-node stateful workflow (`classify_and_route -> rag_draft -> human_approval -> execute_export`) that blocks unsafe/exfiltration prompts, pauses RFP exports at gate `G-08` via `SqliteSaver` checkpoints, blocks analyst/initiator self-approval (`403 Forbidden`), verifies SHA-256 proposal digests, and issues idempotent `SBX-EXP-*` export certificates.
* **5-Page SaaS Command Center + Landing & SSO:** React + TypeScript UI connected to the FastAPI backend (`Overview`, `Policy Library`, `RFP Assistant` with bulk RFP import, `Approval Queue`, and `Audit Trail`).
* **Automated CI Quality Gate:** GitHub Actions workflow (`.github/workflows/ci-quality-gate.yml`) running **21/21 Pytest** integration/security tests and **12 golden evaluation cases** (`evals/day06/cases.jsonl`).

## Quick Start (Local)
1. **Backend + Built Frontend (`http://127.0.0.1:8001`):**
   ```powershell
   $env:PYTHONPATH = "."; .\.venv\Scripts\python.exe -m uvicorn services.api.main:app --reload --port 8001
   ```
2. **Frontend Dev Server (`http://localhost:5173`):**
   ```powershell
   cd frontend; npm install; npm run dev
   ```
3. **Automated Tests (`21/21`):**
   ```powershell
   $env:PYTHONPATH = "."; .\.venv\Scripts\python.exe -m pytest -v
   ```

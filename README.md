# CompliancePulse — Enterprise AI Compliance & RFP Assurance Workbench

CompliancePulse is a multi-tenant B2B AI Compliance and RFP Assurance platform built with FastAPI, LangGraph (SqliteSaver), SQLite, Google Gemini API (gemini-3.5-flash-lite), and React 19 + TypeScript + Vite.

## Core Capabilities & Guardrails
* Enterprise Auth & Document Ingestion (FR-001): Bearer session validation (401/403 enforcement) and policy/RFP ingestion with MD5 deduplication.
* Tenant-Isolated Versioned Policy RAG (FR-002, BR-06): Enforces server-bound session tenant_id isolation, excludes superseded policy revisions (v1.0 vs. active v2.0), emits grounded inline citations, flags conflicting clauses (CONFLICT_REVIEW), and abstains on out-of-scope queries.
* 12-Node LangGraph HITL & Separation of Duties (FR-003, BR-07): Pauses high-consequence RFP exports at gate G-08 via SqliteSaver checkpoints, blocks analyst self-approval (403 Forbidden), verifies SHA-256 proposal digests, and issues single idempotent SBX-EXP-* receipts.
* 17-Screen Command Center (SCR-001 to SCR-017): Responsive (360px mobile-ready) and WCAG AA accessible (100/100 Lighthouse Accessibility) React/TypeScript workbench.
* Automated CI Quality Gate: GitHub Actions workflow (.github/workflows/ci-quality-gate.yml) running 14/14 Pytest integration/security tests and 12/12 golden evaluation cases (evals/day06/cases.jsonl).

## Quick Start (Local Staging)
1. Backend API (http://127.0.0.1:8000):
   $env:PYTHONPATH = "."; .\.venv\Scripts\python.exe -m uvicorn services.api.main:app --reload --port 8000
2. Frontend Workbench (http://localhost:5173):
   cd frontend; npm install; npm run dev
3. Automated Tests & QA Verification:
   $env:PYTHONPATH = "."; .\.venv\Scripts\python.exe -m pytest -v

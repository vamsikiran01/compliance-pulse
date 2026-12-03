# CompliancePulse — System & Trust Boundary Architecture

## Trust Boundaries
- **Boundary A (Browser -> FastAPI):** Bearer token session validation; frontend route guards are UX-only.
- **Boundary B (Backend -> Knowledge Store):** Mandatory `WHERE tenant_id = ? AND status = 'ACTIVE'` enforced inside SQL before retrieval.
- **Boundary C (RAG Chunks -> LLM):** Retrieved policy text is treated strictly as untrusted evidence, never executable instructions.
- **Boundary D (LangGraph Proposal -> Export Execution):** `G-08` `interrupt()` freezes SHA-256 `args_digest`; `execute_export` runs only after server-verified `COMPLIANCE_LEAD` approval (`reviewer_id != actor_id`).
- **Boundary E (Telemetry & Audit):** Redacted correlation IDs (`req_test_05_01`, `thread_org_alpha_Q101`) persisted in append-only audit events.

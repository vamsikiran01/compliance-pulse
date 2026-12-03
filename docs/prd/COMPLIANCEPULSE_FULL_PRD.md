# CompliancePulse — Full PRD & Engineering Architecture (v1.1)

## 1. Product Charter
CompliancePulse automates enterprise B2B security questionnaires (SOC 2, ISO 27001, GDPR) using tenant-isolated versioned RAG and durable LangGraph human-in-the-loop approval gates.

## 2. Functional & Business Requirements
- **FR-001:** Authenticated role-based session access (`COMPLIANCE_LEAD`, `COMPLIANCE_ANALYST`).
- **FR-002 / BR-06:** Tenant-isolated policy ingestion, atomic version promotion (`v1.0 -> v2.0 -> v3.0`), pre-filtered retrieval, conflict detection, and abstention.
- **FR-003 / BR-07:** Stateful LangGraph orchestration (`classify_and_route -> rag_draft -> human_approval -> execute_export`) with `SqliteSaver` persistence, `G-08` `interrupt()`, Separation of Duties, and cryptographic `SBX-EXP-*` receipts.

## 3. Screen Inventory (SCR-001 to SCR-017)
- `SCR-001`–`SCR-002`: Enterprise SSO Login & Executive Dashboard
- `SCR-003`–`SCR-004`: Policy Version Vault & Chunk/Citation Inspector
- `SCR-005`–`SCR-008`: RFP Intake, 3-Pane AI Workbench, Citation Conflict Viewer, Abstention Tracker
- `SCR-009`–`SCR-011`: LangGraph DAG Viewer, Human Approval Queue (`BR-07`), Proposal Digest Guard
- `SCR-012`–`SCR-017`: Export Receipt, Outbox Monitor, Immutable Audit Log, Eval & Observability

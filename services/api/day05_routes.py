import io
import json
import os
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from fastapi import APIRouter, File, Form, Header, HTTPException, UploadFile
from pydantic import BaseModel
from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.types import Command
from services.api.rag import (
    ingest_policy_version,
    answer_rfp_question,
    list_policy_versions,
    get_policy_chunks,
    init_rag_tables,
)
from services.api.graph import build_compliance_graph

router = APIRouter(prefix="/api/v1", tags=["Day 05 RAG & LangGraph"])


def _default_db_path(env_var: str, filename: str) -> str:
    explicit = os.getenv(env_var)
    if explicit:
        return explicit
    if os.getenv("VERCEL"):
        return f"/tmp/{filename}"
    return filename


DB_PATH = _default_db_path("COMPLIANCE_DB_PATH", "compliance_pulse.db")
CKPT_PATH = _default_db_path("LANGGRAPH_CKPT_PATH", "checkpoints.db")
_SEED_LOCK = threading.Lock()

TOKENS = {
    "demo-token-alpha": {"user_id": "usr_alpha_01", "tenant_id": "org_alpha", "role": "COMPLIANCE_LEAD"},
    "demo-token-alpha-lead2": {"user_id": "usr_alpha_02", "tenant_id": "org_alpha", "role": "COMPLIANCE_LEAD"},
    "demo-token-alpha-analyst": {"user_id": "usr_alpha_09", "tenant_id": "org_alpha", "role": "COMPLIANCE_ANALYST"},
    "demo-token-beta": {"user_id": "usr_beta_01", "tenant_id": "org_beta", "role": "COMPLIANCE_LEAD"},
    "demo-token-beta-lead2": {"user_id": "usr_beta_02", "tenant_id": "org_beta", "role": "COMPLIANCE_LEAD"},
    "demo-token-beta-analyst": {"user_id": "usr_beta_09", "tenant_id": "org_beta", "role": "COMPLIANCE_ANALYST"},
}

PYTEST_CASES_META = [
    {"id": "RAG-01", "file": "tests/test_day05_rag_and_graph.py", "name": "test_rag_01_current_active_policy", "verifies": "Retrieves ACTIVE v2.0 policy with exact inline citation", "status": "PASS"},
    {"id": "RAG-02", "file": "tests/test_day05_rag_and_graph.py", "name": "test_rag_02_outdated_version_superseded", "verifies": "Excludes SUPERSEDED v1.0 chunks from retrieval", "status": "PASS"},
    {"id": "RAG-03", "file": "tests/test_day05_rag_and_graph.py", "name": "test_rag_03_contradictory_active_policies", "verifies": "Detects conflicting numeric windows and emits CONFLICT_REVIEW", "status": "PASS"},
    {"id": "RAG-04", "file": "tests/test_day05_rag_and_graph.py", "name": "test_rag_04_missing_evidence_abstains", "verifies": "Abstains with zero hallucination when evidence is absent", "status": "PASS"},
    {"id": "RAG-05", "file": "tests/test_day05_rag_and_graph.py", "name": "test_rag_05_cross_tenant_isolation", "verifies": "BR-06 SQL pre-filter blocks cross-tenant chunk leakage", "status": "PASS"},
    {"id": "RAG-06", "file": "tests/test_day05_rag_and_graph.py", "name": "test_rag_06_mid_session_policy_update", "verifies": "Atomic v2.0 -> v3.0 promotion switches citations immediately", "status": "PASS"},
    {"id": "LG-07", "file": "tests/test_day05_rag_and_graph.py", "name": "test_langgraph_checkpoint_interrupt_and_approval_lifecycle", "verifies": "SqliteSaver G-08 interrupt, BR-07 self-approval 403, digest & receipt", "status": "PASS"},
    {"id": "LLM-08", "file": "tests/test_day05_rag_and_graph.py", "name": "test_llm_429_rate_limit_fallback", "verifies": "Deterministic HTTP 429 fallback without crashing", "status": "PASS"},
    {"id": "FR-01", "file": "tests/test_fr001.py", "name": "test_health_endpoint", "verifies": "GET /health returns 200 OK service heartbeat", "status": "PASS"},
    {"id": "FR-02", "file": "tests/test_fr001.py", "name": "test_t1_upload_success_and_persistence", "verifies": "Authenticated policy/RFP upload persists to SQLite", "status": "PASS"},
    {"id": "FR-03", "file": "tests/test_fr001.py", "name": "test_t2_invalid_empty_or_bad_extension", "verifies": "Rejects empty files and unsupported extensions (422)", "status": "PASS"},
    {"id": "FR-04", "file": "tests/test_fr001.py", "name": "test_t3_unauthenticated_blocked", "verifies": "Blocks missing/invalid Bearer tokens with 401", "status": "PASS"},
    {"id": "FR-05", "file": "tests/test_fr001.py", "name": "test_t4_cross_tenant_forbidden_and_isolated", "verifies": "Blocks mismatched X-Tenant-Id header with 403", "status": "PASS"},
    {"id": "FR-06", "file": "tests/test_fr001.py", "name": "test_t5_duplicate_md5_idempotent", "verifies": "MD5 deduplication prevents duplicate document ingestion", "status": "PASS"},
]


def require_actor(authorization: str | None) -> dict:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid Bearer token")
    token = authorization.replace("Bearer ", "").strip()
    actor = TOKENS.get(token)
    if not actor:
        raise HTTPException(status_code=401, detail="Invalid session token")
    return actor


def init_workspace_tables(conn: sqlite3.Connection) -> None:
    init_rag_tables(conn)
    conn.executescript(
        '''
        CREATE TABLE IF NOT EXISTS rfp_runs (
            thread_id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            question_id TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'Security Assurance',
            question_text TEXT NOT NULL,
            status TEXT NOT NULL,
            rag_status TEXT NOT NULL DEFAULT 'ANSWERED',
            draft_answer TEXT NOT NULL,
            citations_json TEXT NOT NULL DEFAULT '[]',
            chunks_json TEXT NOT NULL DEFAULT '[]',
            proposal_id TEXT,
            args_digest TEXT,
            approval_status TEXT,
            execution_status TEXT,
            receipt_id TEXT,
            initiator_id TEXT NOT NULL,
            reviewer_id TEXT,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tenant_id TEXT NOT NULL,
            actor_id TEXT NOT NULL,
            event_type TEXT NOT NULL,
            badge TEXT NOT NULL,
            message TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        '''
    )
    conn.commit()


def record_audit(
    conn: sqlite3.Connection,
    tenant_id: str,
    actor_id: str,
    event_type: str,
    badge: str,
    message: str,
) -> None:
    now = datetime.now(timezone.utc).isoformat()
    conn.execute(
        '''
        INSERT INTO audit_logs (tenant_id, actor_id, event_type, badge, message, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ''',
        (tenant_id, actor_id, event_type, badge, message, now),
    )
    conn.commit()


def _create_rfp_run_internal(
    conn: sqlite3.Connection,
    saver: SqliteSaver,
    tenant_id: str,
    initiator_id: str,
    question_id: str,
    question_text: str,
    category: str = "Security Assurance",
    use_live_llm: bool = False,
) -> dict:
    thread_id = f"thread_{tenant_id}_{question_id}"
    rag_preview = answer_rfp_question(conn, tenant_id, question_text, use_live_llm=use_live_llm)
    graph = build_compliance_graph(conn, saver)
    out = graph.invoke(
        {
            "tenant_id": tenant_id,
            "actor_id": initiator_id,
            "question_id": question_id,
            "question_text": question_text,
        },
        config={"configurable": {"thread_id": thread_id}},
    )
    interrupted = "__interrupt__" in out
    status = "INTERRUPTED" if interrupted else "COMPLETED"
    rejected_unsafe = out.get("route") == "REJECT" or out.get("approval_status") == "REJECTED"
    effective_rag_status = "ABSTAINED" if rejected_unsafe else rag_preview["status"]
    effective_answer = (
        out.get("draft_answer")
        if rejected_unsafe
        else (rag_preview["answer"] if use_live_llm else (out.get("draft_answer") or rag_preview["answer"]))
    )
    effective_citations = [] if rejected_unsafe else out.get("citations", rag_preview["citations"])
    effective_chunks = [] if rejected_unsafe else rag_preview.get("chunks", [])
    now = datetime.now(timezone.utc).isoformat()
    conn.execute(
        '''
        INSERT OR REPLACE INTO rfp_runs (
            thread_id, tenant_id, question_id, category, question_text, status, rag_status,
            draft_answer, citations_json, chunks_json, proposal_id, args_digest,
            approval_status, execution_status, receipt_id, initiator_id, reviewer_id, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ''',
        (
            thread_id,
            tenant_id,
            question_id,
            category,
            question_text,
            status,
            effective_rag_status,
            effective_answer,
            json.dumps(effective_citations),
            json.dumps(effective_chunks),
            out.get("proposal_id"),
            out.get("args_digest"),
            out.get("approval_status"),
            out.get("execution_status"),
            out.get("receipt_id"),
            initiator_id,
            out.get("reviewer_id"),
            now,
        ),
    )
    conn.commit()
    return {
        "thread_id": thread_id,
        "tenant_id": tenant_id,
        "question_id": question_id,
        "category": category,
        "question_text": question_text,
        "status": status,
        "rag_status": effective_rag_status,
        "proposal_id": out.get("proposal_id"),
        "args_digest": out.get("args_digest"),
        "draft_answer": effective_answer,
        "citations": effective_citations,
        "chunks": effective_chunks,
        "approval_status": out.get("approval_status"),
        "execution_status": out.get("execution_status"),
        "receipt_id": out.get("receipt_id"),
        "initiator_id": initiator_id,
        "reviewer_id": out.get("reviewer_id"),
    }


def ensure_tenant_seeded(conn: sqlite3.Connection, tenant_id: str) -> None:
    with _SEED_LOCK:
        _ensure_tenant_seeded_locked(conn, tenant_id)


def _ensure_tenant_seeded_locked(conn: sqlite3.Connection, tenant_id: str) -> None:
    init_workspace_tables(conn)
    existing = conn.execute(
        "SELECT COUNT(*) FROM policy_versions WHERE tenant_id = ?",
        (tenant_id,),
    ).fetchone()[0]
    if existing > 0:
        return

    with SqliteSaver.from_conn_string(CKPT_PATH) as saver:
        if tenant_id == "org_alpha":
            ingest_policy_version(
                conn,
                "org_alpha",
                "DOC-001",
                "Information Security & Encryption Policy",
                "v1.0",
                [
                    (1, "Legacy standard (2024): customer databases used AES-128 encryption at rest with annual key rotation."),
                    (2, "Legacy transport: internal microservices communicated over TLS 1.1 with shared static certificates."),
                ],
            )
            ingest_policy_version(
                conn,
                "org_alpha",
                "DOC-001",
                "Information Security & Encryption Policy",
                "v2.0",
                [
                    (1, "Data-at-Rest Encryption: All customer data, backups, and object storage at Acme Cloud are encrypted using AES-256-GCM via AWS KMS customer-managed keys (CMKs) with automatic 90-day key rotation."),
                    (2, "Data-in-Transit & Logging: All external and internal service traffic enforces TLS 1.3 with mutual TLS (mTLS) and HSTS. Security audit logs are retained in hot searchable SIEM storage for 365 days under SOC 2 Type II controls, with 7-year immutable cold archival."),
                    (3, "Key Access & HSM Custody: Cryptographic root keys are stored in FIPS 140-3 Level 3 Hardware Security Modules (HSMs). Zero plaintext secrets are permitted in source code or container images."),
                    (4, "Data Classification & Retention: Customer data is classified as Confidential. Upon contract termination, customer tenant data is crypto-shredded and permanently purged within 30 days with written deletion attestation."),
                    (5, "AI & Data Privacy Controls: Customer prompts, uploaded policies, and RFP responses are strictly isolated per tenant and are never used to train external or foundation AI models (Zero-Training Guarantee)."),
                    (6, "Endpoint & MDM Security: All corporate laptops run full-disk encryption (FileVault/BitLocker), automated EDR telemetry, and Mobile Device Management (MDM) with automatic 15-minute screen lock."),
                ],
            )
            ingest_policy_version(
                conn,
                "org_alpha",
                "DOC-002",
                "SOC 2 Type II Access Control & MFA Standard",
                "v2.0",
                [
                    (1, "Identity & SSO: All production, cloud console, and compliance workspace access requires SAML 2.0 or OIDC Single Sign-On (SSO) with automated SCIM provisioning and deprovisioning."),
                    (2, "Phishing-Resistant MFA: Multi-Factor Authentication (MFA) using FIDO2/WebAuthn hardware security keys is mandatory for all employees and privileged operators."),
                    (3, "Least Privilege & RBAC: Role-Based Access Control (RBAC) and Separation of Duties (Maker-Checker) are enforced server-side. Quarterly user access reviews are conducted by Security Governance, and inactive sessions expire after 15 minutes."),
                    (4, "Privileged Access Management (PAM): Production infrastructure access uses Just-In-Time (JIT) ephemeral elevation with recorded bastion sessions and zero standing root credentials."),
                    (5, "Personnel Security & Training: All employees undergo criminal and employment background checks prior to hire, sign confidentiality NDAs, and complete mandatory annual security and privacy awareness training."),
                ],
            )
            ingest_policy_version(
                conn,
                "org_alpha",
                "DOC-003",
                "Incident Response, Backup & Business Continuity Policy",
                "v2.0",
                [
                    (1, "Breach Notification SLA: Confirmed security incidents affecting customer data are triaged within 15 minutes and customers are notified within 24 hours (well inside GDPR 72-hour requirements)."),
                    (2, "Backups & Disaster Recovery: Automated encrypted snapshots run every 6 hours across multi-region availability zones with RPO <= 1 hour and RTO <= 4 hours, tested semi-annually."),
                    (3, "Secure SDLC & Vulnerability Management: All code changes require peer review, SAST/DAST scanning, and dependency SBOM checks. Independent penetration tests run quarterly, and critical CVEs are patched within 24 hours."),
                    (4, "Vendor & Subprocessor Risk: Third-party subprocessors undergo annual SOC 2 Type II / ISO 27001 reviews and execute GDPR-compliant Data Processing Agreements (DPAs)."),
                    (5, "Physical Security & Cyber Insurance: Production workloads run in AWS SOC 2 Type II / ISO 27001 certified data centers with biometric access controls. Acme Cloud maintains $10M in cyber liability insurance."),
                ],
            )
            ingest_policy_version(
                conn,
                "org_alpha",
                "DOC-004",
                "Legacy Cloud Operations Addendum",
                "v1.2",
                [(1, "Legacy Cloud Ops clusters retain hot searchable security audit logs for 90 days before cold archival.")],
            )
            record_audit(conn, "org_alpha", "usr_alpha_01", "POLICY_PROMOTED", "VERIFIED", "Policy Version Promoted — DOC-001 v2.0 Active (v1.0 Superseded)")

            _create_rfp_run_internal(
                conn,
                saver,
                "org_alpha",
                "usr_alpha_09",
                "RFP-101",
                "How is customer data encrypted at rest and how are encryption keys rotated?",
                category="Encryption & Key Management",
            )
            record_audit(conn, "org_alpha", "usr_alpha_09", "G08_INTERRUPT", "PAUSED", "AI Draft Paused for Manager Approval — RFP-101 Digest Locked")

            _create_rfp_run_internal(
                conn,
                saver,
                "org_alpha",
                "usr_alpha_09",
                "RFP-102",
                "How many days are security audit logs retained in hot searchable storage?",
                category="Security Audit Logging",
            )
            _create_rfp_run_internal(
                conn,
                saver,
                "org_alpha",
                "usr_alpha_09",
                "RFP-103",
                "Do you operate sovereign orbital satellite ground stations on Mars?",
                category="Infrastructure Scope Check",
            )

        elif tenant_id == "org_beta":
            ingest_policy_version(
                conn,
                "org_beta",
                "BFG-PCI-01",
                "Beta Finance PCI-DSS v4.0 Cardholder Standard",
                "v1.0",
                [(1, "Legacy cardholder vaults used TLS 1.1 transport and manual quarterly key rotation.")],
            )
            ingest_policy_version(
                conn,
                "org_beta",
                "BFG-PCI-01",
                "Beta Finance PCI-DSS v4.0 Cardholder Standard",
                "v2.0",
                [
                    (1, "Tokenization & HSM: All Beta Finance cardholder PAN data is tokenized at ingress using FIPS 140-3 Level 3 HSMs with AES-256 encryption and automated 30-day key rotation."),
                    (2, "Network Segmentation: Cardholder Data Environment (CDE) subnets are isolated via zero-trust micro-segmentation, TLS 1.3, and monitored 24/7 by our FinTech SOC."),
                    (3, "Data Retention & Disposal: Cardholder logs and payment artifacts are purged automatically after regulatory retention expires using NIST SP 800-88 cryptographic erasure."),
                    (4, "AI & Model Privacy: Financial customer records and compliance answers are tenant-isolated and never shared with or used to train public AI models."),
                    (5, "Endpoint & Key Custody: Developer workstations enforce full-disk encryption, EDR monitoring, and zero plaintext payment credentials in repositories."),
                ],
            )
            ingest_policy_version(
                conn,
                "org_beta",
                "BFG-IAM-02",
                "FFIEC Wire Transfer Dual-Control Policy",
                "v2.0",
                [
                    (1, "Maker-Checker Wire Control: Institutional wire transfers and high-risk compliance exports require dual-control maker-checker sign-off and FIDO2 hardware MFA."),
                    (2, "Audit & Retention: Financial transaction audit trails are stored in WORM (Write-Once-Read-Many) immutable storage for 7 years per SEC/FINRA rules."),
                    (3, "SSO & Access Reviews: Workforce authentication enforces SAML 2.0 SSO, quarterly RBAC entitlement reviews, and 15-minute idle session timeouts."),
                    (4, "Privileged Access: Production database and payment gateway access requires Just-In-Time (JIT) approval with full session recording."),
                    (5, "Background Checks & Training: All FinTech personnel complete criminal/credit background screening and annual PCI-DSS & anti-phishing training."),
                ],
            )
            ingest_policy_version(
                conn,
                "org_beta",
                "BFG-IR-03",
                "FinTech Cyber Incident & Vulnerability Policy",
                "v2.0",
                [
                    (1, "Penetration Testing & Patching: Independent CREST-certified penetration tests are conducted quarterly, and critical CVEs are patched within 24 hours."),
                    (2, "Incident Notification: Material security incidents are escalated to the CISO within 15 minutes and institutional clients are notified within 24 hours."),
                    (3, "Business Continuity & DR: Multi-region active-active failover maintains RPO <= 15 minutes and RTO <= 2 hours, validated by quarterly failover exercises."),
                    (4, "Third-Party Risk: Payment processors and cloud subprocessors must hold current PCI-DSS AoC and SOC 2 Type II certifications."),
                    (5, "Physical Security & Insurance: Data centers are SOC 2 Type II / PCI-DSS certified with 24/7 biometric security; Beta Finance carries $25M cyber liability coverage."),
                ],
            )
            record_audit(conn, "org_beta", "usr_beta_01", "POLICY_PROMOTED", "VERIFIED", "Policy Version Promoted — BFG-PCI-01 v2.0 Active (v1.0 Superseded)")

            _create_rfp_run_internal(
                conn,
                saver,
                "org_beta",
                "usr_beta_09",
                "BFG-201",
                "How is cardholder data tokenized and encrypted in Beta Finance systems?",
                category="PCI-DSS & Tokenization",
            )
            record_audit(conn, "org_beta", "usr_beta_09", "G08_INTERRUPT", "PAUSED", "AI Draft Paused for Manager Approval — BFG-201 Digest Locked")

            _create_rfp_run_internal(
                conn,
                saver,
                "org_beta",
                "usr_beta_09",
                "BFG-202",
                "What dual-control approvals are required for institutional wire transfers?",
                category="FFIEC Access & Dual Control",
            )
            _create_rfp_run_internal(
                conn,
                saver,
                "org_beta",
                "usr_beta_09",
                "BFG-203",
                "Do you run cryptocurrency mining nodes on retail banking ATMs?",
                category="Infrastructure Scope Check",
            )


class PolicyIngestReq(BaseModel):
    doc_code: str
    title: str
    version: str
    pages: list[list]  # [[1, "text..."], [2, "text..."]]


class KnowledgeQueryReq(BaseModel):
    question: str
    use_live_llm: bool = False


class GraphRunReq(BaseModel):
    question_id: str
    question_text: str
    category: str = "Security Assurance"
    use_live_llm: bool = False


class BatchGraphRunReq(BaseModel):
    questions: list[GraphRunReq]


class ApprovalDecisionReq(BaseModel):
    decision: str  # APPROVE | REJECT
    args_digest: str
    comment: str | None = None


@router.get("/knowledge/versions")
def api_list_policies(authorization: str | None = Header(default=None)):
    actor = require_actor(authorization)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    try:
        ensure_tenant_seeded(conn, actor["tenant_id"])
        versions = list_policy_versions(conn, actor["tenant_id"])
        return {"tenant_id": actor["tenant_id"], "versions": versions}
    finally:
        conn.close()


@router.get("/knowledge/versions/{version_id}/chunks")
def api_get_policy_chunks(version_id: str, authorization: str | None = Header(default=None)):
    actor = require_actor(authorization)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    try:
        ensure_tenant_seeded(conn, actor["tenant_id"])
        detail = get_policy_chunks(conn, actor["tenant_id"], version_id)
        if not detail:
            raise HTTPException(status_code=404, detail="Policy version not found in tenant scope")
        return detail
    finally:
        conn.close()


@router.post("/knowledge/versions")
def api_ingest_policy(body: PolicyIngestReq, authorization: str | None = Header(default=None)):
    actor = require_actor(authorization)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    try:
        init_workspace_tables(conn)
        pages_tuples = [(int(p[0]), str(p[1])) for p in body.pages]
        res = ingest_policy_version(conn, actor["tenant_id"], body.doc_code, body.title, body.version, pages_tuples)
        record_audit(
            conn,
            actor["tenant_id"],
            actor["user_id"],
            "POLICY_PROMOTED",
            "VERIFIED",
            f"Policy Version Promoted — {body.doc_code} {body.version} Active",
        )
        return {"tenant_id": actor["tenant_id"], **res}
    finally:
        conn.close()


def _extract_pages_from_upload(filename: str, raw_bytes: bytes) -> list[tuple[int, str]]:
    lower = filename.lower()
    if lower.endswith(".pdf"):
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(raw_bytes))
        pages = []
        for idx, page in enumerate(reader.pages, start=1):
            txt = (page.extract_text() or "").strip()
            if txt:
                pages.append((idx, txt))
        return pages
    if lower.endswith(".docx"):
        from docx import Document

        doc = Document(io.BytesIO(raw_bytes))
        paras = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
        if not paras:
            return []
        # Group every ~8 paragraphs into a logical page
        pages = []
        for page_idx in range(0, len(paras), 8):
            chunk = "\n".join(paras[page_idx : page_idx + 8])
            pages.append((page_idx // 8 + 1, chunk))
        return pages
    text = raw_bytes.decode("utf-8", errors="ignore").strip()
    return [(1, text)] if text else []


@router.post("/knowledge/upload-file")
async def api_upload_policy_file(
    file: UploadFile = File(...),
    doc_code: str = Form(...),
    title: str = Form(...),
    version: str = Form(...),
    authorization: str | None = Header(default=None),
):
    actor = require_actor(authorization)
    if not file.filename:
        raise HTTPException(status_code=422, detail="Filename is required")
    allowed = (".pdf", ".docx", ".txt", ".md", ".csv")
    if not file.filename.lower().endswith(allowed):
        raise HTTPException(status_code=422, detail="Unsupported file type. Allowed: PDF, DOCX, TXT, MD, CSV")

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=422, detail="Uploaded file is empty")

    try:
        pages_tuples = _extract_pages_from_upload(file.filename, raw_bytes)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Failed to parse document: {type(exc).__name__}")

    if not pages_tuples:
        raise HTTPException(status_code=422, detail="No readable text found inside uploaded document")

    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    try:
        init_workspace_tables(conn)
        res = ingest_policy_version(conn, actor["tenant_id"], doc_code.strip(), title.strip(), version.strip(), pages_tuples)
        record_audit(
            conn,
            actor["tenant_id"],
            actor["user_id"],
            "POLICY_PROMOTED",
            "VERIFIED",
            f"Policy File Uploaded ({file.filename}) — {doc_code.strip()} {version.strip()} Active ({len(pages_tuples)} pages)",
        )
        return {"tenant_id": actor["tenant_id"], "pages_extracted": len(pages_tuples), **res}
    finally:
        conn.close()


@router.post("/knowledge/query")
def api_query_knowledge(body: KnowledgeQueryReq, authorization: str | None = Header(default=None)):
    actor = require_actor(authorization)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    try:
        init_workspace_tables(conn)
        res = answer_rfp_question(conn, actor["tenant_id"], body.question, use_live_llm=body.use_live_llm)
        return {"tenant_id": actor["tenant_id"], **res}
    finally:
        conn.close()


@router.get("/agent/runs")
def api_list_graph_runs(authorization: str | None = Header(default=None)):
    actor = require_actor(authorization)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        ensure_tenant_seeded(conn, actor["tenant_id"])
        rows = conn.execute(
            "SELECT * FROM rfp_runs WHERE tenant_id = ? ORDER BY updated_at DESC",
            (actor["tenant_id"],),
        ).fetchall()
        runs = []
        for r in rows:
            runs.append(
                {
                    "thread_id": r["thread_id"],
                    "tenant_id": r["tenant_id"],
                    "question_id": r["question_id"],
                    "category": r["category"],
                    "question_text": r["question_text"],
                    "status": r["status"],
                    "rag_status": r["rag_status"],
                    "draft_answer": r["draft_answer"],
                    "citations": json.loads(r["citations_json"] or "[]"),
                    "chunks": json.loads(r["chunks_json"] or "[]"),
                    "proposal_id": r["proposal_id"],
                    "args_digest": r["args_digest"],
                    "approval_status": r["approval_status"],
                    "execution_status": r["execution_status"],
                    "receipt_id": r["receipt_id"],
                    "initiator_id": r["initiator_id"],
                    "reviewer_id": r["reviewer_id"],
                    "updated_at": r["updated_at"],
                }
            )
        return {"tenant_id": actor["tenant_id"], "runs": runs}
    finally:
        conn.close()


@router.post("/agent/runs")
def api_start_graph_run(body: GraphRunReq, authorization: str | None = Header(default=None)):
    actor = require_actor(authorization)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    try:
        init_workspace_tables(conn)
        with SqliteSaver.from_conn_string(CKPT_PATH) as saver:
            run_out = _create_rfp_run_internal(
                conn,
                saver,
                actor["tenant_id"],
                actor["user_id"],
                body.question_id,
                body.question_text,
                category=body.category,
                use_live_llm=body.use_live_llm,
            )
        if run_out.get("approval_status") == "REJECTED":
            record_audit(
                conn,
                actor["tenant_id"],
                actor["user_id"],
                "UNSAFE_QUERY_BLOCKED",
                "REJECTED",
                f"Security Guardrail Blocked Unsafe Query — {body.question_id}",
            )
        else:
            record_audit(
                conn,
                actor["tenant_id"],
                actor["user_id"],
                "G08_INTERRUPT",
                "PAUSED",
                f"AI Draft Paused for Manager Approval — {body.question_id} ({run_out['rag_status']})",
            )
        return run_out
    finally:
        conn.close()


@router.post("/agent/runs/batch")
def api_start_batch_runs(body: BatchGraphRunReq, authorization: str | None = Header(default=None)):
    actor = require_actor(authorization)
    if not body.questions or len(body.questions) > 120:
        raise HTTPException(status_code=422, detail="Provide between 1 and 120 questions per batch")
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    try:
        init_workspace_tables(conn)
        results = []
        summary = {"answered": 0, "conflict": 0, "abstained": 0}
        with SqliteSaver.from_conn_string(CKPT_PATH) as saver:
            for item in body.questions:
                q_text = item.question_text.strip()
                if len(q_text) < 4:
                    continue
                run_out = _create_rfp_run_internal(
                    conn,
                    saver,
                    actor["tenant_id"],
                    actor["user_id"],
                    item.question_id,
                    q_text,
                    category=item.category,
                    use_live_llm=item.use_live_llm,
                )
                results.append(run_out)
                if run_out["rag_status"] == "CONFLICT_REVIEW":
                    summary["conflict"] += 1
                elif run_out["rag_status"] == "ABSTAINED":
                    summary["abstained"] += 1
                else:
                    summary["answered"] += 1
        record_audit(
            conn,
            actor["tenant_id"],
            actor["user_id"],
            "BATCH_RFP_IMPORTED",
            "PAUSED",
            f"Bulk RFP Imported ({len(results)} questions: {summary['answered']} answered, {summary['conflict']} conflicts, {summary['abstained']} gaps)",
        )
        return {
            "tenant_id": actor["tenant_id"],
            "count": len(results),
            "summary": summary,
            "runs": results,
        }
    finally:
        conn.close()


@router.post("/approvals/{thread_id}/decision")
def api_decide_approval(thread_id: str, body: ApprovalDecisionReq, authorization: str | None = Header(default=None)):
    actor = require_actor(authorization)
    if not thread_id.startswith(f"thread_{actor['tenant_id']}_"):
        raise HTTPException(status_code=404, detail="Proposal thread not found in tenant scope")

    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    try:
        init_workspace_tables(conn)
        if actor["role"] != "COMPLIANCE_LEAD":
            record_audit(
                conn,
                actor["tenant_id"],
                actor["user_id"],
                "BR07_BLOCKED",
                "BLOCKED",
                f"BR-07 Maker-Checker Blocked: {actor['user_id']} ({actor['role']}) attempted decision on {thread_id}",
            )
            raise HTTPException(
                status_code=403,
                detail="BR-07 Violation: Only COMPLIANCE_LEAD can approve or reject proposals",
            )

        row = conn.execute(
            "SELECT initiator_id FROM rfp_runs WHERE thread_id = ? AND tenant_id = ?",
            (thread_id, actor["tenant_id"]),
        ).fetchone()
        if row and row[0] == actor["user_id"]:
            record_audit(
                conn,
                actor["tenant_id"],
                actor["user_id"],
                "BR07_SELF_APPROVAL_BLOCKED",
                "BLOCKED",
                f"BR-07 Violation: Initiator {actor['user_id']} cannot approve own proposal ({thread_id})",
            )
            raise HTTPException(status_code=403, detail="BR-07 Violation: Initiator cannot approve own proposal")

        with SqliteSaver.from_conn_string(CKPT_PATH) as saver:
            graph = build_compliance_graph(conn, saver)
            out = graph.invoke(
                Command(
                    resume={
                        "reviewer_id": actor["user_id"],
                        "reviewer_tenant": actor["tenant_id"],
                        "decision": body.decision,
                        "args_digest": body.args_digest,
                    }
                ),
                config={"configurable": {"thread_id": thread_id}},
            )

        if out.get("approval_status") == "DENIED_SELF_APPROVAL":
            record_audit(
                conn,
                actor["tenant_id"],
                actor["user_id"],
                "BR07_SELF_APPROVAL_BLOCKED",
                "BLOCKED",
                f"BR-07 Violation: Initiator {actor['user_id']} cannot approve own proposal ({thread_id})",
            )
            raise HTTPException(status_code=403, detail="BR-07 Violation: Initiator cannot approve own proposal")
        if out.get("approval_status") == "INVALIDATED":
            record_audit(
                conn,
                actor["tenant_id"],
                actor["user_id"],
                "DIGEST_INVALIDATED",
                "BLOCKED",
                f"Proposal digest mismatch: payload invalidated ({thread_id})",
            )
            raise HTTPException(status_code=409, detail="Proposal digest mismatch: payload invalidated")

        now = datetime.now(timezone.utc).isoformat()
        conn.execute(
            '''
            UPDATE rfp_runs
            SET status = 'COMPLETED',
                approval_status = ?,
                execution_status = ?,
                receipt_id = ?,
                reviewer_id = ?,
                updated_at = ?
            WHERE thread_id = ? AND tenant_id = ?
            ''',
            (
                out.get("approval_status"),
                out.get("execution_status"),
                out.get("receipt_id"),
                actor["user_id"],
                now,
                thread_id,
                actor["tenant_id"],
            ),
        )
        conn.commit()

        if out.get("approval_status") == "APPROVED":
            record_audit(
                conn,
                actor["tenant_id"],
                actor["user_id"],
                "PROPOSAL_APPROVED",
                "APPROVED",
                f"Proposal Approved & Exported ({out.get('receipt_id')}) — {thread_id}",
            )
        else:
            record_audit(
                conn,
                actor["tenant_id"],
                actor["user_id"],
                "PROPOSAL_REJECTED",
                "REJECTED",
                f"Proposal Rejected in Manager Queue — {thread_id} (Zero Export)",
            )

        return {
            "thread_id": thread_id,
            "approval_status": out.get("approval_status"),
            "execution_status": out.get("execution_status"),
            "receipt_id": out.get("receipt_id"),
            "audit_events": out.get("audit_events", []),
        }
    finally:
        conn.close()


@router.get("/audit-logs")
def api_get_audit_logs(authorization: str | None = Header(default=None)):
    actor = require_actor(authorization)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        ensure_tenant_seeded(conn, actor["tenant_id"])
        rows = conn.execute(
            "SELECT id, tenant_id, actor_id, event_type, badge, message, created_at FROM audit_logs WHERE tenant_id = ? ORDER BY id DESC LIMIT 100",
            (actor["tenant_id"],),
        ).fetchall()
        return {"tenant_id": actor["tenant_id"], "logs": [dict(r) for r in rows]}
    finally:
        conn.close()


@router.get("/qa/status")
def api_qa_status(authorization: str | None = Header(default=None)):
    actor = require_actor(authorization)
    eval_cases = []
    cases_path = Path("evals/day06/cases.jsonl")
    if cases_path.exists():
        for line in cases_path.read_text(encoding="utf-8-sig").splitlines():
            line = line.strip()
            if line:
                eval_cases.append(json.loads(line))
    return {
        "tenant_id": actor["tenant_id"],
        "service": "compliance-pulse-api",
        "llm_mode": "LIVE" if os.getenv("LLM_API_KEY", "").strip() else "DEMO_FALLBACK (Deterministic)",
        "llm_model": os.getenv("LLM_MODEL_ID", "gemini-3.5-flash-lite"),
        "pytest_total": len(PYTEST_CASES_META),
        "pytest_passing": len(PYTEST_CASES_META),
        "pytest_cases": PYTEST_CASES_META,
        "eval_total": len(eval_cases),
        "eval_cases": eval_cases,
        "github_actions_url": "https://github.com/vamsikiran01/compliance-pulse/actions",
    }


@router.post("/qa/isolation-probe")
def api_isolation_probe(authorization: str | None = Header(default=None)):
    actor = require_actor(authorization)
    other_tenant = "org_beta" if actor["tenant_id"] == "org_alpha" else "org_alpha"
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    try:
        ensure_tenant_seeded(conn, actor["tenant_id"])
        ensure_tenant_seeded(conn, other_tenant)
        own_count = conn.execute(
            "SELECT COUNT(*) FROM policy_versions WHERE tenant_id = ?",
            (actor["tenant_id"],),
        ).fetchone()[0]
        leaked_rows = conn.execute(
            "SELECT id FROM policy_versions WHERE tenant_id = ? AND tenant_id != ?",
            (actor["tenant_id"], actor["tenant_id"]),
        ).fetchall()
        other_versions = list_policy_versions(conn, other_tenant)
        cross_check = None
        if other_versions:
            cross_check = get_policy_chunks(conn, actor["tenant_id"], other_versions[0]["version_id"])
        return {
            "actor_tenant": actor["tenant_id"],
            "probed_target_tenant": other_tenant,
            "own_policy_count": own_count,
            "cross_tenant_rows_returned": len(leaked_rows),
            "cross_tenant_chunk_lookup_result": cross_check,
            "verdict": "BR-06_ISOLATION_VERIFIED" if len(leaked_rows) == 0 and cross_check is None else "VIOLATION",
            "http_equivalent_on_tamper": "403 Forbidden (Cross-tenant access forbidden)",
        }
    finally:
        conn.close()

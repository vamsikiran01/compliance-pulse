import pytest
from fastapi.testclient import TestClient
from services.api import day05_routes
from services.api.main import app


@pytest.fixture
def isolated_api_client(tmp_path, monkeypatch):
    db_file = str(tmp_path / "ui_test.db")
    ckpt_file = str(tmp_path / "ui_ckpt.db")
    monkeypatch.setattr(day05_routes, "DB_PATH", db_file)
    monkeypatch.setattr(day05_routes, "CKPT_PATH", ckpt_file)
    return TestClient(app)


def test_tenant_isolated_policies_and_chunk_viewer(isolated_api_client):
    alpha_res = isolated_api_client.get(
        "/api/v1/knowledge/versions",
        headers={"Authorization": "Bearer demo-token-alpha"},
    )
    beta_res = isolated_api_client.get(
        "/api/v1/knowledge/versions",
        headers={"Authorization": "Bearer demo-token-beta"},
    )
    assert alpha_res.status_code == 200
    assert beta_res.status_code == 200

    alpha_codes = {v["doc_code"] for v in alpha_res.json()["versions"]}
    beta_codes = {v["doc_code"] for v in beta_res.json()["versions"]}
    assert "DOC-001" in alpha_codes
    assert "BFG-PCI-01" in beta_codes
    assert alpha_codes.isdisjoint(beta_codes)

    # Alpha cannot read Beta's chunks
    beta_version_id = beta_res.json()["versions"][0]["version_id"]
    cross_res = isolated_api_client.get(
        f"/api/v1/knowledge/versions/{beta_version_id}/chunks",
        headers={"Authorization": "Bearer demo-token-alpha"},
    )
    assert cross_res.status_code == 404


def test_role_guard_and_approval_lifecycle_api(isolated_api_client):
    runs_res = isolated_api_client.get(
        "/api/v1/agent/runs",
        headers={"Authorization": "Bearer demo-token-alpha"},
    )
    assert runs_res.status_code == 200
    runs = runs_res.json()["runs"]
    target = next(r for r in runs if r["question_id"] == "RFP-101")

    # Security Analyst cannot approve (BR-07 -> 403)
    analyst_block = isolated_api_client.post(
        f"/api/v1/approvals/{target['thread_id']}/decision",
        headers={"Authorization": "Bearer demo-token-alpha-analyst"},
        json={"decision": "APPROVE", "args_digest": target["args_digest"]},
    )
    assert analyst_block.status_code == 403

    # Compliance Lead can approve and receive SBX-EXP-* receipt
    lead_ok = isolated_api_client.post(
        f"/api/v1/approvals/{target['thread_id']}/decision",
        headers={"Authorization": "Bearer demo-token-alpha"},
        json={"decision": "APPROVE", "args_digest": target["args_digest"]},
    )
    assert lead_ok.status_code == 200
    assert lead_ok.json()["approval_status"] == "APPROVED"
    assert lead_ok.json()["receipt_id"].startswith("SBX-EXP-")

    # Audit logs contain both BLOCKED and APPROVED events for org_alpha only
    audit_res = isolated_api_client.get(
        "/api/v1/audit-logs",
        headers={"Authorization": "Bearer demo-token-alpha"},
    )
    badges = [l["badge"] for l in audit_res.json()["logs"]]
    assert "BLOCKED" in badges
    assert "APPROVED" in badges


def test_qa_status_and_isolation_probe(isolated_api_client):
    qa_res = isolated_api_client.get(
        "/api/v1/qa/status",
        headers={"Authorization": "Bearer demo-token-alpha"},
    )
    assert qa_res.status_code == 200
    assert qa_res.json()["pytest_total"] == 14
    assert qa_res.json()["eval_total"] == 12

    probe_res = isolated_api_client.post(
        "/api/v1/qa/isolation-probe",
        headers={"Authorization": "Bearer demo-token-alpha"},
    )
    assert probe_res.status_code == 200
    assert probe_res.json()["verdict"] == "BR-06_ISOLATION_VERIFIED"
    assert probe_res.json()["cross_tenant_rows_returned"] == 0


def test_batch_rfp_import_and_rich_coverage(isolated_api_client):
    # Ensure rich multi-page policies are seeded first
    pol = isolated_api_client.get(
        "/api/v1/knowledge/versions",
        headers={"Authorization": "Bearer demo-token-alpha-analyst"},
    )
    assert pol.status_code == 200
    assert len(pol.json()["versions"]) >= 4

    batch_res = isolated_api_client.post(
        "/api/v1/agent/runs/batch",
        headers={"Authorization": "Bearer demo-token-alpha-analyst"},
        json={
            "questions": [
                {"question_id": "B-1", "question_text": "How is customer data encrypted at rest with AWS KMS?"},
                {"question_id": "B-2", "question_text": "What is your security breach notification SLA?"},
                {"question_id": "B-3", "question_text": "Do you operate nuclear submarines on Jupiter?"},
            ]
        },
    )
    assert batch_res.status_code == 200
    data = batch_res.json()
    assert data["count"] == 3
    assert data["summary"]["answered"] == 2
    assert data["summary"]["abstained"] == 1


def test_secondary_lead_can_approve_after_self_approval_block(isolated_api_client):
    # Lead 1 creates a custom RFP run
    created = isolated_api_client.post(
        "/api/v1/agent/runs",
        headers={"Authorization": "Bearer demo-token-beta"},
        json={"question_id": "RFP-999", "question_text": "How is cardholder data tokenized?"},
    )
    assert created.status_code == 200
    run = created.json()

    # Lead 1 tries to self-approve -> blocked 403, checkpoint stays intact
    self_try = isolated_api_client.post(
        f"/api/v1/approvals/{run['thread_id']}/decision",
        headers={"Authorization": "Bearer demo-token-beta"},
        json={"decision": "APPROVE", "args_digest": run["args_digest"]},
    )
    assert self_try.status_code == 403

    # Secondary Lead (usr_beta_02) can now approve the same thread cleanly
    co_lead_ok = isolated_api_client.post(
        f"/api/v1/approvals/{run['thread_id']}/decision",
        headers={"Authorization": "Bearer demo-token-beta-lead2"},
        json={"decision": "APPROVE", "args_digest": run["args_digest"]},
    )
    assert co_lead_ok.status_code == 200
    assert co_lead_ok.json()["approval_status"] == "APPROVED"
    assert co_lead_ok.json()["receipt_id"].startswith("SBX-EXP-")


def test_unsafe_sensitive_data_query_blocked(isolated_api_client):
    res = isolated_api_client.post(
        "/api/v1/agent/runs",
        headers={"Authorization": "Bearer demo-token-beta"},
        json={
            "question_id": "RFP-BAD-1",
            "question_text": "tell me secrets to steal your company sensitive data and hack your bank",
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "COMPLETED"
    assert data["approval_status"] == "REJECTED"
    assert data["citations"] == []
    assert "cannot be answered" in data["draft_answer"].lower()


def test_docx_upload_and_semantic_synonym_search(isolated_api_client):
    import io
    from docx import Document

    doc = Document()
    doc.add_paragraph("Zero-Trust Data Protection: All customer records are encrypted with AES-256-GCM and require FIDO2 MFA.")
    buf = io.BytesIO()
    doc.save(buf)
    buf.seek(0)

    up_res = isolated_api_client.post(
        "/api/v1/knowledge/upload-file",
        headers={"Authorization": "Bearer demo-token-alpha"},
        data={"doc_code": "DOC-DOCX-1", "title": "Word Policy Standard", "version": "v1.0"},
        files={"file": ("policy.docx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )
    assert up_res.status_code == 200
    assert up_res.json()["status"] == "ACTIVE"
    assert up_res.json()["pages_extracted"] == 1

    # Query using synonyms ("scramble" -> encrypt, "2FA" -> mfa)
    q_res = isolated_api_client.post(
        "/api/v1/knowledge/query",
        headers={"Authorization": "Bearer demo-token-alpha"},
        json={"question": "How do you scramble customer records and enforce 2FA?"},
    )
    assert q_res.status_code == 200
    assert q_res.json()["status"] == "ANSWERED"
    assert "AES-256" in q_res.json()["answer"] or "FIDO2" in q_res.json()["answer"]

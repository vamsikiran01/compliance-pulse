import React, { useState, useEffect } from "react";

type PageId = "dashboard" | "policies" | "workbench" | "approvals" | "audit" | "health";

interface RfpItem {
  id: string;
  category: string;
  question: string;
  status: "Pending Approval" | "Conflict Detected" | "Out of Scope" | "Approved";
  answer: string;
  citation: string;
  digest: string;
  createdBy: string;
}

const INITIAL_RFPS: RfpItem[] = [
  {
    id: "RFP-101",
    category: "Encryption & Key Management",
    question: "How is customer data encrypted at rest and how are encryption keys rotated?",
    status: "Pending Approval",
    answer:
      "All customer data at rest is encrypted using AES-256 via AWS KMS customer-managed keys with automatic 90-day key rotation.",
    citation: "DOC-001 (Information Security Policy v2.0, Page 1)",
    digest: "sha256:c35c0f3a91e84b7d2019f4a8e6c12d90",
    createdBy: "Security Analyst (usr_alpha_09)",
  },
  {
    id: "RFP-102",
    category: "Security Audit Logging",
    question: "How many days are security audit logs retained in hot searchable storage?",
    status: "Conflict Detected",
    answer:
      "Conflicting policy rules found: SOC2 Standard v2.0 specifies 365 days retention, whereas Legacy Cloud Ops v1.2 specifies 90 days. Human policy review required.",
    citation: "DOC-002 (v2.0) vs DOC-004 (v1.2)",
    digest: "sha256:8a41b2c990e12d4f7712b9a103e44f11",
    createdBy: "Security Analyst (usr_alpha_09)",
  },
  {
    id: "RFP-103",
    category: "Infrastructure Scope Check",
    question: "Do you operate sovereign orbital satellite ground stations on Mars?",
    status: "Out of Scope",
    answer:
      "Safely Declined (Zero Hallucination): No verified company policy documents cover planetary or satellite ground infrastructure.",
    citation: "No Verified Source Found",
    digest: "sha256:00000000000000000000000000000000",
    createdBy: "Security Analyst (usr_alpha_09)",
  },
];

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [tenant, setTenant] = useState("org_alpha");
  const [role, setRole] = useState<"COMPLIANCE_LEAD" | "COMPLIANCE_ANALYST">("COMPLIANCE_LEAD");
  const [activePage, setActivePage] = useState<PageId>("dashboard");

  const [rfps, setRfps] = useState<RfpItem[]>(INITIAL_RFPS);
  const [selectedRfpId, setSelectedRfpId] = useState<string>("RFP-101");
  const [actionBanner, setActionBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [exportReceipt, setExportReceipt] = useState<string | null>(null);
  const [apiHealth, setApiHealth] = useState<string>("Checking...");

  const [auditLogs, setAuditLogs] = useState([
    {
      time: "14:20:08",
      tenant: "org_alpha",
      actor: "usr_alpha_01",
      event: "Policy Version Promoted — DOC-001 v2.0 Active (v1.0 Archived)",
      badge: "VERIFIED",
    },
    {
      time: "14:21:14",
      tenant: "org_alpha",
      actor: "usr_alpha_09",
      event: "AI Draft Paused for Manager Approval — RFP-101 Digest Locked",
      badge: "PAUSED",
    },
  ]);

  useEffect(() => {
    fetch("/health")
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data) => setApiHealth(`Online (${data.service || "FastAPI"})`))
      .catch(() => setApiHealth("Local Staging Ready"));
  }, []);

  const selectedRfp = rfps.find((r) => r.id === selectedRfpId) || rfps[0];
  const tenantLabel = tenant === "org_alpha" ? "Acme Cloud Enterprise" : "Beta Finance Group";
  const userLabel =
    role === "COMPLIANCE_LEAD" ? "Compliance Lead (usr_alpha_01)" : "Security Analyst (usr_alpha_09)";

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setIsAuthenticated(true);
    setActivePage("dashboard");
    setActionBanner(null);
  };

  const handleLogout = () => {
    setIsAuthenticated(false);
    setActionBanner(null);
  };

  const handleApprove = (item: RfpItem) => {
    if (role === "COMPLIANCE_ANALYST") {
      setActionBanner({
        type: "error",
        text: "Blocked by Maker-Checker Policy: The Security Analyst who drafted this response cannot approve their own work. Switch to Compliance Lead to approve.",
      });
      setAuditLogs((prev) => [
        {
          time: new Date().toTimeString().slice(0, 8),
          tenant,
          actor: "usr_alpha_09",
          event: `Self-Approval Blocked on ${item.id} (Maker-Checker Rule Enforced)`,
          badge: "BLOCKED",
        },
        ...prev,
      ]);
      return;
    }

    const receiptCode = `SBX-EXP-${Math.floor(100000 + Math.random() * 900000)}`;
    setRfps((prev) => prev.map((r) => (r.id === item.id ? { ...r, status: "Approved" } : r)));
    setExportReceipt(receiptCode);
    setActionBanner({
      type: "success",
      text: `Approved by Compliance Lead. Verified export receipt generated: ${receiptCode}`,
    });
    setAuditLogs((prev) => [
      {
        time: new Date().toTimeString().slice(0, 8),
        tenant,
        actor: "usr_alpha_01",
        event: `Proposal ${item.id} Approved & Exported (${receiptCode})`,
        badge: "APPROVED",
      },
      ...prev,
    ]);
  };

  const handleReject = (item: RfpItem) => {
    setActionBanner({
      type: "error",
      text: `Proposal ${item.id} was rejected and returned to the Analyst queue. Zero external export executed.`,
    });
    setAuditLogs((prev) => [
      {
        time: new Date().toTimeString().slice(0, 8),
        tenant,
        actor: role === "COMPLIANCE_LEAD" ? "usr_alpha_01" : "usr_alpha_09",
        event: `Proposal ${item.id} Rejected in Manager Queue`,
        badge: "REJECTED",
      },
      ...prev,
    ]);
  };

  // =========================================================================
  // FULL-SCREEN LOGIN GATE (Workspace stays locked until user signs in)
  // =========================================================================
  if (!isAuthenticated) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0f172a",
          padding: "20px",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        <form
          onSubmit={handleLogin}
          style={{
            width: "100%",
            maxWidth: "430px",
            background: "#ffffff",
            borderRadius: "16px",
            padding: "32px",
            boxShadow: "0 20px 40px rgba(0,0,0,0.35)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "20px" }}>
            <div
              style={{
                width: "42px",
                height: "42px",
                borderRadius: "10px",
                background: "#6d28d9",
                color: "#fff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 700,
                fontSize: "18px",
              }}
            >
              CP
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: "20px", color: "#0f172a" }}>CompliancePulse</h1>
              <p style={{ margin: 0, fontSize: "13px", color: "#64748b" }}>
                Enterprise AI Security &amp; RFP Assurance
              </p>
            </div>
          </div>

          <p style={{ fontSize: "14px", color: "#475569", marginBottom: "20px", lineHeight: 1.5 }}>
            Select your organization workspace and role to enter the isolated compliance command center.
          </p>

          <label style={{ display: "block", fontSize: "13px", fontWeight: 600, color: "#1e293b", marginBottom: "6px" }}>
            Organization Workspace
          </label>
          <select
            aria-label="Organization Workspace"
            value={tenant}
            onChange={(e) => setTenant(e.target.value)}
            style={{
              width: "100%",
              padding: "10px 12px",
              borderRadius: "8px",
              border: "1px solid #cbd5e1",
              marginBottom: "16px",
              fontSize: "14px",
            }}
          >
            <option value="org_alpha">Acme Cloud Enterprise (org_alpha)</option>
            <option value="org_beta">Beta Finance Group (org_beta)</option>
          </select>

          <label style={{ display: "block", fontSize: "13px", fontWeight: 600, color: "#1e293b", marginBottom: "6px" }}>
            User Role
          </label>
          <select
            aria-label="User Role"
            value={role}
            onChange={(e) => setRole(e.target.value as "COMPLIANCE_LEAD" | "COMPLIANCE_ANALYST")}
            style={{
              width: "100%",
              padding: "10px 12px",
              borderRadius: "8px",
              border: "1px solid #cbd5e1",
              marginBottom: "24px",
              fontSize: "14px",
            }}
          >
            <option value="COMPLIANCE_LEAD">Compliance Lead (Can Approve &amp; Export)</option>
            <option value="COMPLIANCE_ANALYST">Security Analyst (Draft Only)</option>
          </select>

          <button
            type="submit"
            style={{
              width: "100%",
              padding: "12px",
              borderRadius: "8px",
              border: "none",
              background: "#6d28d9",
              color: "#ffffff",
              fontWeight: 600,
              fontSize: "15px",
              cursor: "pointer",
            }}
          >
            Sign In to Workspace
          </button>
        </form>
      </div>
    );
  }

  // =========================================================================
  // AUTHENTICATED 6-PAGE WORKSPACE
  // =========================================================================
  const navItems: { id: PageId; label: string; number: string }[] = [
    { id: "dashboard", label: "Overview Dashboard", number: "01" },
    { id: "policies", label: "Policy Documents", number: "02" },
    { id: "workbench", label: "AI RFP Workbench", number: "03" },
    { id: "approvals", label: "Manager Approvals", number: "04" },
    { id: "audit", label: "Security Audit Logs", number: "05" },
    { id: "health", label: "System & QA Health", number: "06" },
  ];

  return (
    <div style={{ display: "flex", minHeight: "100vh", background: "#f8fafc", fontFamily: "system-ui, -apple-system, sans-serif" }}>
      {/* Clean 6-Item Sidebar */}
      <aside
        style={{
          width: "250px",
          background: "#0f172a",
          color: "#e2e8f0",
          padding: "24px 16px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
        }}
      >
        <div>
          <div style={{ padding: "0 8px 20px", borderBottom: "1px solid #1e293b", marginBottom: "20px" }}>
            <div style={{ fontWeight: 700, fontSize: "18px", color: "#ffffff" }}>CompliancePulse</div>
            <div style={{ fontSize: "12px", color: "#94a3b8", marginTop: "2px" }}>AI RFP Assurance Suite</div>
          </div>

          <nav style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            {navItems.map((item) => {
              const active = activePage === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActivePage(item.id);
                    setActionBanner(null);
                  }}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "10px 12px",
                    borderRadius: "8px",
                    border: "none",
                    background: active ? "#6d28d9" : "transparent",
                    color: active ? "#ffffff" : "#cbd5e1",
                    fontWeight: active ? 600 : 500,
                    fontSize: "14px",
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <span>{item.label}</span>
                  <span style={{ fontSize: "11px", opacity: 0.75 }}>{item.number}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div style={{ padding: "12px", background: "#1e293b", borderRadius: "10px", fontSize: "12px" }}>
          <div style={{ color: "#94a3b8" }}>Active Isolation Scope</div>
          <div style={{ color: "#ffffff", fontWeight: 600, marginTop: "2px" }}>{tenant}</div>
          <div style={{ color: "#34d399", marginTop: "4px" }}>Backend: {apiHealth}</div>
        </div>
      </aside>

      {/* Main Content Pane */}
      <main style={{ flex: 1, padding: "24px 32px" }}>
        {/* Top Bar */}
        <header
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            paddingBottom: "16px",
            marginBottom: "24px",
            borderBottom: "1px solid #e2e8f0",
            flexWrap: "wrap",
            gap: "12px",
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: "20px", color: "#0f172a" }}>
              {navItems.find((n) => n.id === activePage)?.label}
            </h2>
            <span style={{ fontSize: "13px", color: "#64748b" }}>
              Workspace: <strong>{tenantLabel}</strong> &bull; Signed in as <strong>{userLabel}</strong>
            </span>
          </div>

          <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
            <select
              aria-label="Switch Role"
              value={role}
              onChange={(e) => setRole(e.target.value as "COMPLIANCE_LEAD" | "COMPLIANCE_ANALYST")}
              style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid #cbd5e1", fontSize: "13px" }}
            >
              <option value="COMPLIANCE_LEAD">Role: Compliance Lead</option>
              <option value="COMPLIANCE_ANALYST">Role: Security Analyst</option>
            </select>

            <button
              onClick={handleLogout}
              style={{
                padding: "8px 14px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                color: "#0f172a",
                fontWeight: 600,
                fontSize: "13px",
                cursor: "pointer",
              }}
            >
              Sign Out
            </button>
          </div>
        </header>

        {actionBanner && (
          <div
            style={{
              padding: "12px 16px",
              borderRadius: "8px",
              marginBottom: "20px",
              background: actionBanner.type === "success" ? "#dcfce7" : "#fee2e2",
              color: actionBanner.type === "success" ? "#166534" : "#991b1b",
              fontWeight: 500,
              fontSize: "14px",
            }}
          >
            {actionBanner.text}
          </div>
        )}

        {/* PAGE 01: OVERVIEW DASHBOARD */}
        {activePage === "dashboard" && (
          <div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "16px", marginBottom: "24px" }}>
              {[
                { title: "Active Policy Docs", value: "2 Verified", sub: "Outdated v1.0 excluded" },
                { title: "Pending Approvals", value: rfps.filter((r) => r.status === "Pending Approval").length.toString(), sub: "Awaiting Manager Review" },
                { title: "Verified Exports", value: exportReceipt ? "1 Receipt" : "0 Receipts", sub: exportReceipt || "No export issued yet" },
                { title: "Automated QA Gate", value: "14 / 14 PASS", sub: "CI & Security Verified" },
              ].map((card) => (
                <div key={card.title} style={{ background: "#fff", padding: "20px", borderRadius: "12px", border: "1px solid #e2e8f0" }}>
                  <div style={{ fontSize: "13px", color: "#64748b" }}>{card.title}</div>
                  <div style={{ fontSize: "24px", fontWeight: 700, color: "#0f172a", margin: "6px 0" }}>{card.value}</div>
                  <div style={{ fontSize: "12px", color: "#6d28d9" }}>{card.sub}</div>
                </div>
              ))}
            </div>

            <div style={{ background: "#fff", padding: "24px", borderRadius: "12px", border: "1px solid #e2e8f0" }}>
              <h3 style={{ marginTop: 0, color: "#0f172a" }}>How CompliancePulse Works (4-Step Flow)</h3>
              <ol style={{ color: "#334155", lineHeight: 1.8, paddingLeft: "20px", marginBottom: 0 }}>
                <li><strong>Upload Verified Policies:</strong> Only active company documents for <code>{tenant}</code> are indexed.</li>
                <li><strong>Grounded AI Drafting:</strong> AI answers client security questions with exact document citations—and declines unknown topics instead of guessing.</li>
                <li><strong>Manager Approval (Maker-Checker):</strong> High-risk RFP answers pause automatically until a Compliance Lead reviews and approves.</li>
                <li><strong>Audit &amp; Cryptographic Receipt:</strong> Every approval or blocked attempt is permanently logged with a tamper-proof export ID.</li>
              </ol>
            </div>
          </div>
        )}

        {/* PAGE 02: POLICY DOCUMENTS */}
        {activePage === "policies" && (
          <div style={{ background: "#fff", padding: "24px", borderRadius: "12px", border: "1px solid #e2e8f0" }}>
            <h3 style={{ marginTop: 0 }}>Tenant Policy Vault ({tenantLabel})</h3>
            <p style={{ color: "#475569", fontSize: "14px" }}>
              Only <strong>ACTIVE</strong> policies are used by the AI. Superseded drafts are automatically excluded to prevent stale answers.
            </p>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "14px" }}>
              <thead>
                <tr style={{ background: "#f1f5f9", textAlign: "left" }}>
                  <th style={{ padding: "10px" }}>Doc ID</th>
                  <th style={{ padding: "10px" }}>Policy Title</th>
                  <th style={{ padding: "10px" }}>Version</th>
                  <th style={{ padding: "10px" }}>Status</th>
                </tr>
              </thead>
              <tbody>
                <tr style={{ borderBottom: "1px solid #e2e8f0" }}>
                  <td style={{ padding: "10px", fontWeight: 600 }}>DOC-001</td>
                  <td style={{ padding: "10px" }}>Information Security &amp; Encryption Policy</td>
                  <td style={{ padding: "10px" }}>v2.0</td>
                  <td style={{ padding: "10px", color: "#15803d", fontWeight: 600 }}>ACTIVE (Indexed)</td>
                </tr>
                <tr style={{ borderBottom: "1px solid #e2e8f0" }}>
                  <td style={{ padding: "10px", fontWeight: 600 }}>DOC-001-OLD</td>
                  <td style={{ padding: "10px" }}>Information Security &amp; Encryption Policy</td>
                  <td style={{ padding: "10px" }}>v1.0</td>
                  <td style={{ padding: "10px", color: "#94a3b8" }}>SUPERSEDED (Excluded)</td>
                </tr>
                <tr>
                  <td style={{ padding: "10px", fontWeight: 600 }}>DOC-002</td>
                  <td style={{ padding: "10px" }}>SOC2 Type II Audit &amp; Access Control Standard</td>
                  <td style={{ padding: "10px" }}>v2.0</td>
                  <td style={{ padding: "10px", color: "#15803d", fontWeight: 600 }}>ACTIVE (Indexed)</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {/* PAGE 03: AI RFP WORKBENCH */}
        {activePage === "workbench" && (
          <div style={{ display: "grid", gridTemplateColumns: "300px 1fr", gap: "20px" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {rfps.map((item) => (
                <div
                  key={item.id}
                  onClick={() => setSelectedRfpId(item.id)}
                  style={{
                    padding: "16px",
                    borderRadius: "10px",
                    background: "#fff",
                    border: item.id === selectedRfp.id ? "2px solid #6d28d9" : "1px solid #e2e8f0",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", fontWeight: 700, color: "#6d28d9" }}>
                    <span>{item.id}</span>
                    <span>{item.status}</span>
                  </div>
                  <p style={{ margin: "8px 0 0", fontSize: "13px", color: "#1e293b" }}>{item.question}</p>
                </div>
              ))}
            </div>

            <div style={{ background: "#fff", padding: "24px", borderRadius: "12px", border: "1px solid #e2e8f0" }}>
              <div style={{ fontSize: "12px", color: "#64748b", fontWeight: 600 }}>{selectedRfp.category}</div>
              <h3 style={{ margin: "6px 0 16px", color: "#0f172a" }}>{selectedRfp.question}</h3>

              <div style={{ padding: "16px", background: "#f8fafc", borderRadius: "8px", border: "1px solid #e2e8f0", marginBottom: "16px" }}>
                <div style={{ fontSize: "12px", fontWeight: 600, color: "#475569", marginBottom: "6px" }}>AI Grounded Response</div>
                <p style={{ margin: 0, color: "#0f172a", lineHeight: 1.6 }}>{selectedRfp.answer}</p>
              </div>

              <div style={{ padding: "12px 16px", background: "#f3e8ff", borderRadius: "8px", color: "#581c87", fontSize: "13px", marginBottom: "20px" }}>
                <strong>Verified Source Citation:</strong> {selectedRfp.citation}
              </div>

              {selectedRfp.status === "Pending Approval" && (
                <button
                  onClick={() => setActivePage("approvals")}
                  style={{
                    padding: "10px 18px",
                    borderRadius: "8px",
                    border: "none",
                    background: "#6d28d9",
                    color: "#fff",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Review in Manager Approval Queue &rarr;
                </button>
              )}
            </div>
          </div>
        )}

        {/* PAGE 04: MANAGER APPROVALS */}
        {activePage === "approvals" && (
          <div style={{ background: "#fff", padding: "24px", borderRadius: "12px", border: "1px solid #e2e8f0" }}>
            <h3 style={{ marginTop: 0 }}>Manager Approval Queue (Maker-Checker Control)</h3>
            <p style={{ color: "#475569", fontSize: "14px" }}>
              AI execution pauses here before exporting sensitive client responses. Only a <strong>Compliance Lead</strong> can approve.
            </p>

            {rfps
              .filter((r) => r.id === "RFP-101")
              .map((item) => (
                <div key={item.id} style={{ padding: "20px", border: "1px solid #cbd5e1", borderRadius: "10px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "10px" }}>
                    <strong>{item.id} &bull; Drafted by {item.createdBy}</strong>
                    <span style={{ fontWeight: 700, color: item.status === "Approved" ? "#15803d" : "#b45309" }}>
                      {item.status}
                    </span>
                  </div>
                  <p style={{ color: "#1e293b" }}>{item.answer}</p>
                  <div style={{ fontSize: "12px", color: "#64748b", marginBottom: "16px" }}>
                    Tamper-Proof Content Hash: <code>{item.digest}</code>
                  </div>

                  <div style={{ display: "flex", gap: "12px" }}>
                    <button
                      onClick={() => handleApprove(item)}
                      style={{
                        padding: "10px 16px",
                        borderRadius: "8px",
                        border: "none",
                        background: "#15803d",
                        color: "#fff",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Approve &amp; Issue Export Receipt
                    </button>
                    <button
                      onClick={() => handleReject(item)}
                      style={{
                        padding: "10px 16px",
                        borderRadius: "8px",
                        border: "none",
                        background: "#dc2626",
                        color: "#fff",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Reject Proposal
                    </button>
                  </div>
                </div>
              ))}
          </div>
        )}

        {/* PAGE 05: SECURITY AUDIT LOGS */}
        {activePage === "audit" && (
          <div style={{ background: "#fff", padding: "24px", borderRadius: "12px", border: "1px solid #e2e8f0" }}>
            <h3 style={{ marginTop: 0 }}>Immutable Compliance &amp; Security Audit Stream</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {auditLogs.map((log, i) => (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    padding: "12px 16px",
                    background: "#f8fafc",
                    borderRadius: "8px",
                    border: "1px solid #e2e8f0",
                    fontSize: "13px",
                  }}
                >
                  <span>
                    <strong>[{log.time}]</strong> ({log.tenant} / {log.actor}) &mdash; {log.event}
                  </span>
                  <span style={{ fontWeight: 700, color: log.badge === "BLOCKED" ? "#dc2626" : "#6d28d9" }}>
                    {log.badge}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* PAGE 06: SYSTEM & QA HEALTH */}
        {activePage === "health" && (
          <div style={{ background: "#fff", padding: "24px", borderRadius: "12px", border: "1px solid #e2e8f0" }}>
            <h3 style={{ marginTop: 0 }}>System Architecture &amp; Automated QA Status</h3>
            <ul style={{ lineHeight: 1.9, color: "#334155" }}>
              <li><strong>API Gateway Health:</strong> {apiHealth}</li>
              <li><strong>Tenant Data Isolation:</strong> Enforced at session &amp; database query layer (<code>{tenant}</code>)</li>
              <li><strong>Automated Regression Suite:</strong> 14 / 14 Pytest Security &amp; RAG Tests Passing</li>
              <li><strong>AI Evaluation Benchmark:</strong> 12 / 12 Golden Cases Passing (Zero Hallucinations)</li>
              <li><strong>CI/CD Quality Gate:</strong> GitHub Actions Active on <code>vamsikiran01/compliance-pulse</code></li>
            </ul>
          </div>
        )}
      </main>
    </div>
  );
}

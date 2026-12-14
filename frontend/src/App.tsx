import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  Lock,
  FileText,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Sparkles,
  UserCheck,
  Activity,
  Eye,
  Plus,
  Download,
  X,
  LogOut,
  ArrowRight,
  RefreshCw,
  Send,
  Search,
  Upload,
  Check,
  Award,
  Copy,
  Printer,
} from 'lucide-react';
import { Role, TenantId } from './types';
import {
  ApiAuditLog,
  ApiPolicyDetail,
  ApiPolicyVersion,
  ApiRetrievedChunk,
  ApiRfpRun,
  apiDecideApproval,
  apiGetAuditLogs,
  apiGetPolicyChunks,
  apiIngestPolicy,
  apiListAgentRuns,
  apiListPolicies,
  apiPingHealth,
  apiStartBatchRuns,
  apiStartGraphRun,
  apiUploadPolicyFile,
} from './api';

type ViewMode = 'landing' | 'login' | 'app';
type PageId = 'overview' | 'policies' | 'assistant' | 'approvals' | 'audit';

interface DemoAccount {
  email: string;
  name: string;
  title: string;
  tenant: TenantId;
  role: Role;
  orgName: string;
}

const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    email: 'lead@acmecloud.com',
    name: 'Acme Cloud Lead',
    title: 'Compliance Lead',
    tenant: 'org_alpha',
    role: 'COMPLIANCE_LEAD',
    orgName: 'Acme Cloud Enterprise',
  },
  {
    email: 'analyst@acmecloud.com',
    name: 'Acme Cloud Analyst',
    title: 'Security Analyst',
    tenant: 'org_alpha',
    role: 'COMPLIANCE_ANALYST',
    orgName: 'Acme Cloud Enterprise',
  },
  {
    email: 'lead@betafinance.com',
    name: 'Beta Finance Lead',
    title: 'Compliance Lead',
    tenant: 'org_beta',
    role: 'COMPLIANCE_LEAD',
    orgName: 'Beta Finance Group',
  },
  {
    email: 'analyst@betafinance.com',
    name: 'Beta Finance Analyst',
    title: 'Security Analyst',
    tenant: 'org_beta',
    role: 'COMPLIANCE_ANALYST',
    orgName: 'Beta Finance Group',
  },
];

const TENANT_INFO: Record<TenantId, { name: string; subtitle: string; code: string }> = {
  org_alpha: {
    name: 'Acme Cloud Enterprise',
    subtitle: 'SOC 2 Type II · ISO 27001',
    code: 'ACME',
  },
  org_beta: {
    name: 'Beta Finance Group',
    subtitle: 'PCI-DSS v4.0 · FFIEC',
    code: 'BETA',
  },
};

function formatStatusLabel(ragStatus: string, approvalStatus?: string) {
  if (approvalStatus === 'APPROVED') return 'Approved';
  if (approvalStatus === 'REJECTED') return 'Rejected';
  if (ragStatus === 'CONFLICT_REVIEW') return 'Policy Conflict';
  if (ragStatus === 'ABSTAINED') return 'Insufficient Policy Data';
  return 'Ready for Review';
}

function formatAuditBadge(badge: string) {
  if (badge === 'VERIFIED') return 'PUBLISHED';
  if (badge === 'PAUSED') return 'QUEUED';
  return badge;
}

function formatLocalTimestamp(ts: string) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export default function App() {
  const [viewMode, setViewMode] = useState<ViewMode>('landing');
  const [activePage, setActivePage] = useState<PageId>('overview');

  // Active persona state (password-less Enterprise SSO)
  const [currentUser, setCurrentUser] = useState<DemoAccount>(DEMO_ACCOUNTS[0]);

  const tenant = currentUser.tenant;
  const role = currentUser.role;

  // Live workspace data
  const [policies, setPolicies] = useState<ApiPolicyVersion[]>([]);
  const [runs, setRuns] = useState<ApiRfpRun[]>([]);
  const [auditLogs, setAuditLogs] = useState<ApiAuditLog[]>([]);
  const [selectedRfpId, setSelectedRfpId] = useState<string>('');
  const [loadingData, setLoadingData] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [serviceOnline, setServiceOnline] = useState(true);

  // Feedback, drawers & modals
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [policyDrawer, setPolicyDrawer] = useState<ApiPolicyDetail | null>(null);
  const [evidenceDrawer, setEvidenceDrawer] = useState<{ citation: string; chunks: ApiRetrievedChunk[] } | null>(null);
  const [receiptModalRun, setReceiptModalRun] = useState<ApiRfpRun | null>(null);

  // Page 2: Policy Library filters & upload
  const [policySearch, setPolicySearch] = useState('');
  const [policyStatusFilter, setPolicyStatusFilter] = useState<'ALL' | 'ACTIVE' | 'SUPERSEDED'>('ALL');
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [newDocCode, setNewDocCode] = useState('DOC-001');
  const [newDocTitle, setNewDocTitle] = useState('Information Security & Encryption Policy');
  const [newDocVersion, setNewDocVersion] = useState('v3.0');
  const [newDocText, setNewDocText] = useState('');
  const [selectedPolicyFile, setSelectedPolicyFile] = useState<File | null>(null);

  // Page 3: RFP Assistant custom question
  const [customQuestion, setCustomQuestion] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Page 4: Approval Queue tab
  const [approvalTab, setApprovalTab] = useState<'pending' | 'completed'>('pending');

  // Page 5: Audit Trail search & filter
  const [auditSearch, setAuditSearch] = useState('');
  const [auditFilter, setAuditFilter] = useState('ALL');

  useEffect(() => {
    apiPingHealth()
      .then(() => setServiceOnline(true))
      .catch(() => setServiceOnline(false));
  }, []);

  const loadWorkspaceData = useCallback(async (targetTenant: TenantId, targetRole: Role) => {
    setLoadingData(true);
    try {
      const [polRes, runRes, auditRes] = await Promise.all([
        apiListPolicies(targetTenant, targetRole),
        apiListAgentRuns(targetTenant, targetRole),
        apiGetAuditLogs(targetTenant, targetRole),
      ]);
      setPolicies(polRes.versions);
      setRuns(runRes.runs);
      setAuditLogs(auditRes.logs);
      if (runRes.runs.length > 0) {
        setSelectedRfpId((prev) =>
          runRes.runs.some((r) => r.question_id === prev) ? prev : runRes.runs[0].question_id
        );
      } else {
        setSelectedRfpId('');
      }
      if (targetTenant === 'org_beta') {
        setNewDocCode('BFG-PCI-01');
        setNewDocTitle('Beta Finance PCI-DSS v4.0 Cardholder Standard');
      } else {
        setNewDocCode('DOC-001');
        setNewDocTitle('Information Security & Encryption Policy');
      }
    } catch (err) {
      setBanner({
        type: 'error',
        text: `Unable to load workspace data: ${err instanceof Error ? err.message : 'Connection error'}`,
      });
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (viewMode === 'app') {
      loadWorkspaceData(tenant, role);
    }
  }, [viewMode, tenant, role, loadWorkspaceData]);

  const signInAsAccount = (account: DemoAccount) => {
    setCurrentUser(account);
    setBanner(null);
    setPolicyDrawer(null);
    setEvidenceDrawer(null);
    setReceiptModalRun(null);
    setActivePage('overview');
    setViewMode('app');
  };

  const handleSignOut = () => {
    setBanner(null);
    setPolicyDrawer(null);
    setEvidenceDrawer(null);
    setReceiptModalRun(null);
    setViewMode('landing');
  };

  const handleOpenPolicyDetail = async (versionId: string) => {
    setBusyAction(true);
    try {
      const detail = await apiGetPolicyChunks(tenant, role, versionId);
      setPolicyDrawer(detail);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Unable to open policy document' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedPolicyFile(file);
    if (!newDocTitle.trim()) {
      setNewDocTitle(file.name.replace(/\.[^/.]+$/, ''));
    }
    if (file.name.toLowerCase().endsWith('.txt') || file.name.toLowerCase().endsWith('.md') || file.name.toLowerCase().endsWith('.csv')) {
      const reader = new FileReader();
      reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        setNewDocText(text.slice(0, 6000));
      };
      reader.readAsText(file);
    } else {
      setNewDocText(`[Selected binary document: ${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB) — will be parsed page-by-page on server]`);
    }
  };

  const handleIngestPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDocCode.trim() || !newDocTitle.trim() || !newDocVersion.trim()) return;
    if (!selectedPolicyFile && !newDocText.trim()) return;
    setBusyAction(true);
    try {
      const res = selectedPolicyFile
        ? await apiUploadPolicyFile(tenant, role, selectedPolicyFile, newDocCode.trim(), newDocTitle.trim(), newDocVersion.trim())
        : await apiIngestPolicy(tenant, role, newDocCode.trim(), newDocTitle.trim(), newDocVersion.trim(), newDocText.trim());
      setBanner({
        type: 'success',
        text: `${res.doc_code} (${res.version}) published as Active Policy (${res.chunk_count} sections indexed). Previous revisions archived.`,
      });
      setShowUploadForm(false);
      setNewDocText('');
      setSelectedPolicyFile(null);
      await loadWorkspaceData(tenant, role);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Policy upload failed' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleRunCustomQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (customQuestion.trim().length < 4) return;
    setBusyAction(true);
    try {
      const qId = `RFP-${Math.floor(300 + Math.random() * 699)}`;
      const created = await apiStartGraphRun(tenant, role, qId, customQuestion.trim(), 'Security Questionnaire', false);
      setCustomQuestion('');
      setBanner({
        type: 'info',
        text: `Draft generated for ${created.question_id} and routed to the Approval Queue for sign-off.`,
      });
      await loadWorkspaceData(tenant, role);
      setSelectedRfpId(created.question_id);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Unable to process question' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleBulkQuestions = async (rawLines: string[]) => {
    const cleaned = rawLines
      .map((line) => line.replace(/^["'\d.\-\s]+/, '').trim())
      .filter((line) => line.length >= 6)
      .slice(0, 100);
    if (cleaned.length === 0) {
      setBanner({ type: 'error', text: 'No valid questions found in the uploaded file.' });
      return;
    }
    setBusyAction(true);
    try {
      const base = Math.floor(400 + Math.random() * 500);
      const payload = cleaned.map((qText, idx) => ({
        question_id: `BULK-${base + idx}`,
        question_text: qText,
        category: 'Bulk RFP Questionnaire',
      }));
      const res = await apiStartBatchRuns(tenant, role, payload);
      setBanner({
        type: 'success',
        text: `Processed ${res.count} RFP questions: ${res.summary.answered} answered with citations, ${res.summary.conflict} conflicts flagged, ${res.summary.abstained} insufficient policy data.`,
      });
      await loadWorkspaceData(tenant, role);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Bulk RFP import failed' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleBulkRfpFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const lines = content.split(/\r?\n/).map((l) => l.split(',')[0].trim());
      handleBulkQuestions(lines);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleLoadSampleBulkRfp = () => {
    const sampleQuestions = [
      'How is customer data encrypted at rest and how often are KMS keys rotated?',
      'What TLS version and transport encryption standards are enforced?',
      'Do you require SAML 2.0 SSO and FIDO2 hardware MFA for workspace access?',
      'What is your security breach notification SLA for customers?',
      'What are your automated backup frequency, RPO, and RTO targets?',
      'Do you use customer data or uploaded policies to train public AI models?',
      'How often do you perform independent penetration testing and patch critical CVEs?',
      'Are criminal background checks and annual security training mandatory for employees?',
      'How is customer data deleted or purged upon contract termination?',
      'Do you carry cyber liability insurance and use SOC 2 certified data centers?',
    ];
    handleBulkQuestions(sampleQuestions);
  };

  const handleApproveAllEligible = async () => {
    const eligible = pendingApprovals.filter((r) => r.initiator_id !== actorUserId && r.args_digest);
    if (eligible.length === 0) {
      setBanner({
        type: 'info',
        text: 'No eligible items from other team members. Self-drafted items require Secondary Lead sign-off.',
      });
      return;
    }
    setBusyAction(true);
    try {
      for (const item of eligible) {
        await apiDecideApproval(tenant, role, item.thread_id, 'APPROVE', item.args_digest!);
      }
      setBanner({
        type: 'success',
        text: `Approved ${eligible.length} eligible RFP responses and issued export certificates.`,
      });
      await loadWorkspaceData(tenant, role);
      setApprovalTab('completed');
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Batch approval encountered a policy block' });
      await loadWorkspaceData(tenant, role);
    } finally {
      setBusyAction(false);
    }
  };

  const handleDecision = async (run: ApiRfpRun, decision: 'APPROVE' | 'REJECT', useCoLead = false) => {
    if (!run.args_digest) return;
    setBusyAction(true);
    const overrideToken = useCoLead
      ? tenant === 'org_alpha'
        ? 'demo-token-alpha-lead2'
        : 'demo-token-beta-lead2'
      : undefined;
    try {
      const res = await apiDecideApproval(tenant, role, run.thread_id, decision, run.args_digest, overrideToken);
      if (res.approval_status === 'APPROVED') {
        setBanner({
          type: 'success',
          text: `Response approved and certified. Export Certificate ${res.receipt_id} is ready for download.`,
        });
      } else {
        setBanner({
          type: 'info',
          text: `Response ${run.question_id} was declined and returned from export.`,
        });
      }
      await loadWorkspaceData(tenant, role);
      setApprovalTab('completed');
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Action blocked by Dual-Control Approval Policy.',
      });
      await loadWorkspaceData(tenant, role);
    } finally {
      setBusyAction(false);
    }
  };

  const downloadJson = (filename: string, payload: unknown) => {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyResponse = (run: ApiRfpRun) => {
    const citText = run.citations.length > 0 ? `\n\nSources: ${run.citations.join(', ')}` : '';
    navigator.clipboard?.writeText(`${run.draft_answer}${citText}`);
    setCopiedId(run.question_id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Derived data
  const activePolicies = policies.filter((p) => p.status === 'ACTIVE');
  const filteredPolicies = policies.filter((p) => {
    const matchesStatus = policyStatusFilter === 'ALL' || p.status === policyStatusFilter;
    const q = policySearch.trim().toLowerCase();
    const matchesQuery =
      !q || p.doc_code.toLowerCase().includes(q) || p.title.toLowerCase().includes(q) || p.version.toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });

  const pendingApprovals = runs.filter((r) => r.status === 'INTERRUPTED' || r.approval_status === 'PENDING_REVIEW');
  const completedApprovals = runs.filter((r) => r.approval_status === 'APPROVED' || r.approval_status === 'REJECTED');
  const verifiedExports = runs.filter((r) => r.approval_status === 'APPROVED' && r.receipt_id);
  const selectedRfp = runs.find((r) => r.question_id === selectedRfpId) || runs[0] || null;

  const filteredAudits = auditLogs.filter((l) => {
    const label = formatAuditBadge(l.badge);
    const matchesBadge = auditFilter === 'ALL' || label === auditFilter;
    const q = auditSearch.trim().toLowerCase();
    const matchesQuery =
      !q || l.message.toLowerCase().includes(q) || l.actor_id.toLowerCase().includes(q) || label.toLowerCase().includes(q);
    return matchesBadge && matchesQuery;
  });

  const actorUserId =
    tenant === 'org_alpha'
      ? role === 'COMPLIANCE_LEAD'
        ? 'usr_alpha_01'
        : 'usr_alpha_09'
      : role === 'COMPLIANCE_LEAD'
        ? 'usr_beta_01'
        : 'usr_beta_09';

  // =========================================================================
  // 1. PUBLIC PRODUCT LANDING PAGE
  // =========================================================================
  if (viewMode === 'landing') {
    return (
      <div style={{ minHeight: '100vh', background: '#ffffff', color: '#0f172a' }}>
        {/* Top Navbar */}
        <header
          style={{
            maxWidth: '1180px',
            margin: '0 auto',
            padding: '20px 24px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                background: 'linear-gradient(135deg, #4f46e5 0%, #0ea5e9 100%)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ShieldCheck size={20} />
            </div>
            <span style={{ fontWeight: 700, fontSize: '18px', letterSpacing: '-0.02em' }}>CompliancePulse</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              onClick={() => setViewMode('login')}
              className="btn-interactive"
              style={{
                padding: '9px 16px',
                borderRadius: '9px',
                border: '1px solid #cbd5e1',
                background: '#fff',
                color: '#0f172a',
                fontWeight: 600,
                fontSize: '13.5px',
                cursor: 'pointer',
              }}
            >
              Sign In
            </button>
            <button
              onClick={() => setViewMode('login')}
              className="btn-interactive"
              style={{
                padding: '9px 18px',
                borderRadius: '9px',
                border: 'none',
                background: '#4f46e5',
                color: '#fff',
                fontWeight: 600,
                fontSize: '13.5px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span>Launch Workspace</span>
              <ArrowRight size={15} />
            </button>
          </div>
        </header>

        {/* Hero Section */}
        <section
          className="anim-fade-up"
          style={{
            maxWidth: '1020px',
            margin: '36px auto 0',
            padding: '48px 24px 56px',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '6px 14px',
              borderRadius: '999px',
              background: '#eef2ff',
              color: '#4338ca',
              fontSize: '12.5px',
              fontWeight: 600,
              marginBottom: '20px',
            }}
          >
            <Sparkles size={14} />
            <span>Enterprise AI Security &amp; RFP Assurance Platform</span>
          </div>

          <h1
            style={{
              fontSize: 'clamp(32px, 5vw, 52px)',
              fontWeight: 800,
              lineHeight: 1.12,
              letterSpacing: '-0.03em',
              margin: '0 auto 20px',
              maxWidth: '820px',
              color: '#0f172a',
            }}
          >
            Answer Security Questionnaires with Verified Policy Proof.
          </h1>

          <p
            style={{
              fontSize: '17.5px',
              lineHeight: 1.65,
              color: '#475569',
              maxWidth: '680px',
              margin: '0 auto 32px',
            }}
          >
            CompliancePulse helps security and GRC teams respond to enterprise RFPs in minutes—strictly grounded in
            approved company policies, protected by multi-tenant isolation and dual-control sign-off.
          </p>

          <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <button
              onClick={() => setViewMode('login')}
              className="btn-interactive"
              style={{
                padding: '13px 24px',
                borderRadius: '10px',
                border: 'none',
                background: 'linear-gradient(135deg, #4f46e5 0%, #4338ca 100%)',
                color: '#fff',
                fontWeight: 600,
                fontSize: '15px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                boxShadow: '0 12px 24px -8px rgba(79, 70, 229, 0.5)',
              }}
            >
              <span>Enter Customer Workspace</span>
              <ArrowRight size={17} />
            </button>
          </div>

          {/* Trust Standards Strip */}
          <div
            style={{
              marginTop: '44px',
              display: 'flex',
              justifyContent: 'center',
              gap: '24px',
              flexWrap: 'wrap',
              fontSize: '13px',
              fontWeight: 600,
              color: '#64748b',
            }}
          >
            {['SOC 2 Type II Ready', 'ISO 27001 Aligned', 'PCI-DSS v4.0 Controls', 'GDPR & Audit Traceable'].map(
              (badge) => (
                <span key={badge} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <CheckCircle2 size={15} color="#10b981" />
                  <span>{badge}</span>
                </span>
              )
            )}
          </div>

          {/* Product Preview Mockup Frame */}
          <div
            style={{
              marginTop: '44px',
              borderRadius: '18px',
              border: '1px solid #e2e8f0',
              background: '#0b1120',
              padding: '14px',
              boxShadow: '0 25px 60px -15px rgba(15, 23, 42, 0.25)',
              textAlign: 'left',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', padding: '4px 8px 12px' }}>
              <span style={{ width: '10px', height: '10px', borderRadius: '999px', background: '#ef4444' }} />
              <span style={{ width: '10px', height: '10px', borderRadius: '999px', background: '#f59e0b' }} />
              <span style={{ width: '10px', height: '10px', borderRadius: '999px', background: '#10b981' }} />
              <span style={{ marginLeft: '10px', fontSize: '12px', color: '#94a3b8' }}>app.compliancepulse.io/workspace</span>
            </div>
            <div
              style={{
                background: '#f8fafc',
                borderRadius: '12px',
                padding: '22px',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: '14px',
              }}
            >
              <div style={{ background: '#fff', padding: '16px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#4f46e5', textTransform: 'uppercase' }}>1. Policy Vault</div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a', marginTop: '6px' }}>DOC-001 &bull; InfoSec Policy v2.0</div>
                <div style={{ fontSize: '12.5px', color: '#059669', marginTop: '4px', fontWeight: 600 }}>Active &amp; Indexed (v1.0 Archived)</div>
              </div>
              <div style={{ background: '#fff', padding: '16px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#0ea5e9', textTransform: 'uppercase' }}>2. Grounded Answer</div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a', marginTop: '6px' }}>AES-256-GCM via AWS KMS</div>
                <div style={{ fontSize: '12.5px', color: '#5b21b6', marginTop: '4px', fontWeight: 600 }}>Citation: DOC-001, v2.0, Page 1</div>
              </div>
              <div style={{ background: '#fff', padding: '16px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#10b981', textTransform: 'uppercase' }}>3. Lead Sign-Off</div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a', marginTop: '6px' }}>Dual-Control Verified</div>
                <div style={{ fontSize: '12.5px', color: '#475569', marginTop: '4px', fontWeight: 600 }}>Export Certificate Issued</div>
              </div>
            </div>
          </div>
        </section>

        {/* 3 Core Pillars */}
        <section
          style={{
            maxWidth: '1120px',
            margin: '0 auto',
            padding: '12px 24px 56px',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '20px',
          }}
        >
          {[
            {
              icon: <FileText size={20} color="#4f46e5" />,
              title: 'Version-Controlled Policy Vault',
              desc: 'Only active policy revisions are indexed for AI responses. Superseded drafts are automatically excluded so outdated answers never ship.',
            },
            {
              icon: <Sparkles size={20} color="#0ea5e9" />,
              title: 'Citation-Backed AI Drafting',
              desc: 'Every answer links directly to its source policy page. Conflicting clauses trigger a review flag, and unsupported questions are safely declined.',
            },
            {
              icon: <UserCheck size={20} color="#10b981" />,
              title: 'Dual-Control Approval & Audit',
              desc: 'Analysts draft responses while Compliance Leads review, sign off, and issue tamper-evident export certificates with a complete audit trail.',
            },
          ].map((card) => (
            <div
              key={card.title}
              className="card-interactive"
              style={{
                padding: '26px',
                borderRadius: '16px',
                border: '1px solid #e2e8f0',
                background: '#f8fafc',
              }}
            >
              <div
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '10px',
                  background: '#fff',
                  border: '1px solid #e2e8f0',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: '14px',
                }}
              >
                {card.icon}
              </div>
              <h3 style={{ margin: '0 0 8px', fontSize: '16.5px', color: '#0f172a' }}>{card.title}</h3>
              <p style={{ margin: 0, fontSize: '14px', color: '#475569', lineHeight: 1.6 }}>{card.desc}</p>
            </div>
          ))}
        </section>

        {/* Enterprise Footer */}
        <footer
          style={{
            borderTop: '1px solid #e2e8f0',
            background: '#f8fafc',
            padding: '24px',
          }}
        >
          <div
            style={{
              maxWidth: '1120px',
              margin: '0 auto',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px',
              fontSize: '13px',
              color: '#64748b',
            }}
          >
            <span>&copy; 2026 CompliancePulse Inc. &bull; Enterprise Security &amp; RFP Assurance</span>
            <span>Multi-Tenant Isolation &bull; Dual-Control Governance &bull; Immutable Audit Trail</span>
          </div>
        </footer>
      </div>
    );
  }

  // =========================================================================
  // 2. PASSWORD-LESS ENTERPRISE SSO WORKSPACE SELECTOR
  // =========================================================================
  if (viewMode === 'login') {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'radial-gradient(circle at top right, #1e1b4b 0%, #0b1120 60%, #020617 100%)',
          padding: '24px',
        }}
      >
        <div
          className="anim-modal-pop"
          style={{
            width: '100%',
            maxWidth: '520px',
            background: '#ffffff',
            borderRadius: '18px',
            padding: '34px',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.55)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div
                style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '11px',
                  background: 'linear-gradient(135deg, #4f46e5 0%, #0ea5e9 100%)',
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <ShieldCheck size={22} />
              </div>
              <div>
                <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 700, color: '#0f172a' }}>Enterprise SSO Access</h1>
                <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#64748b' }}>
                  CompliancePulse &bull; Select Workspace &amp; Role
                </p>
              </div>
            </div>
            <button
              onClick={() => setViewMode('landing')}
              style={{ background: 'transparent', border: 'none', color: '#64748b', fontSize: '12.5px', cursor: 'pointer', fontWeight: 600 }}
            >
              ← Back
            </button>
          </div>

          <p style={{ fontSize: '13.5px', color: '#475569', margin: '0 0 18px', lineHeight: 1.55 }}>
            Choose an organization workspace and role to launch an isolated session. No password is required in this demo environment.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {DEMO_ACCOUNTS.map((acc) => {
              const isLead = acc.role === 'COMPLIANCE_LEAD';
              return (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => signInAsAccount(acc)}
                  className="card-interactive"
                  style={{
                    textAlign: 'left',
                    padding: '14px 16px',
                    borderRadius: '12px',
                    border: '1px solid #e2e8f0',
                    background: '#f8fafc',
                    cursor: 'pointer',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '12px',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a' }}>{acc.orgName}</div>
                    <div style={{ fontSize: '12.5px', color: '#475569', marginTop: '2px' }}>
                      <strong>{acc.title}</strong> &bull; {isLead ? 'Can review, approve & export' : 'Can upload policies & draft answers'}
                    </div>
                  </div>
                  <span
                    style={{
                      padding: '6px 12px',
                      borderRadius: '8px',
                      background: isLead ? '#eef2ff' : '#fffbeb',
                      color: isLead ? '#4338ca' : '#92400e',
                      fontSize: '12px',
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    Enter →
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 3. AUTHENTICATED 5-PAGE ENTERPRISE WORKSPACE
  // =========================================================================
  const navItems: { id: PageId; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Overview', icon: <Activity size={16} /> },
    { id: 'policies', label: 'Policy Library', icon: <FileText size={16} /> },
    { id: 'assistant', label: 'RFP Assistant', icon: <Sparkles size={16} /> },
    { id: 'approvals', label: 'Approval Queue', icon: <UserCheck size={16} /> },
    { id: 'audit', label: 'Audit Trail', icon: <Lock size={16} /> },
  ];

  return (
    <div className="cp-shell" style={{ display: 'flex', minHeight: '100vh', background: '#f8fafc' }}>
      {/* SIDEBAR */}
      <aside
        className="cp-sidebar"
        style={{
          width: '256px',
          minWidth: '256px',
          background: '#0b1120',
          color: '#e2e8f0',
          padding: '22px 16px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          borderRight: '1px solid #1e293b',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '11px', padding: '0 8px 20px', borderBottom: '1px solid #1e293b', marginBottom: '20px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                background: 'linear-gradient(135deg, #4f46e5 0%, #0ea5e9 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
                flexShrink: 0,
              }}
            >
              <ShieldCheck size={20} />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: '16px', color: '#ffffff' }}>CompliancePulse</div>
              <div style={{ fontSize: '11.5px', color: '#94a3b8' }}>Security Assurance</div>
            </div>
          </div>

          <nav style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            {navItems.map((item) => {
              const active = activePage === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActivePage(item.id);
                    setBanner(null);
                  }}
                  className="btn-interactive"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '10px 12px',
                    borderRadius: '9px',
                    border: 'none',
                    background: active ? 'linear-gradient(90deg, #4f46e5 0%, #4338ca 100%)' : 'transparent',
                    color: active ? '#ffffff' : '#cbd5e1',
                    fontWeight: active ? 600 : 500,
                    fontSize: '13.5px',
                    cursor: 'pointer',
                    textAlign: 'left',
                    boxShadow: active ? '0 4px 12px rgba(79, 70, 229, 0.35)' : 'none',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'approvals' && pendingApprovals.length > 0 && (
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        padding: '1px 7px',
                        borderRadius: '999px',
                        background: active ? 'rgba(255,255,255,0.22)' : '#1e293b',
                        color: '#fff',
                      }}
                    >
                      {pendingApprovals.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div style={{ padding: '14px', background: '#111827', borderRadius: '12px', border: '1px solid #1e293b', fontSize: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#94a3b8' }}>
            <span>Workspace</span>
            <span style={{ fontSize: '10px', fontWeight: 700, padding: '2px 6px', borderRadius: '4px', background: '#1e293b', color: '#c7d2fe' }}>
              {TENANT_INFO[tenant].code}
            </span>
          </div>
          <div style={{ color: '#fff', fontWeight: 600, marginTop: '4px' }}>{TENANT_INFO[tenant].name}</div>
          <div style={{ color: '#94a3b8', fontSize: '11px', marginTop: '2px' }}>{TENANT_INFO[tenant].subtitle}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px', color: '#34d399', marginTop: '10px', fontWeight: 500 }}>
            <span
              className="anim-pulse-dot"
              style={{ width: '8px', height: '8px', borderRadius: '999px', background: serviceOnline ? '#10b981' : '#f59e0b', display: 'inline-block' }}
            />
            <span>{serviceOnline ? 'All Systems Operational' : 'Reconnecting...'}</span>
          </div>
        </div>
      </aside>

      {/* MAIN CONTENT */}
      <main style={{ flex: 1, padding: '24px 32px', maxWidth: '1260px', width: '100%' }}>
        {/* TOP HEADER */}
        <header
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingBottom: '16px',
            marginBottom: '22px',
            borderBottom: '1px solid #e2e8f0',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <h2 style={{ margin: 0, fontSize: '21px', fontWeight: 700, color: '#0f172a', letterSpacing: '-0.02em' }}>
                {navItems.find((n) => n.id === activePage)?.label}
              </h2>
              {loadingData && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', color: '#4f46e5', fontWeight: 600 }}>
                  <RefreshCw size={13} className="animate-spin" /> Syncing
                </span>
              )}
            </div>
            <span style={{ fontSize: '13px', color: '#64748b' }}>
              {TENANT_INFO[tenant].name} &bull; {TENANT_INFO[tenant].subtitle}
            </span>
          </div>

          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '6px 12px',
                borderRadius: '10px',
                background: '#fff',
                border: '1px solid #e2e8f0',
              }}
            >
              <div
                style={{
                  width: '28px',
                  height: '28px',
                  borderRadius: '999px',
                  background: '#eef2ff',
                  color: '#4f46e5',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  fontSize: '12px',
                }}
              >
                {currentUser.name.split(' ').map((n) => n[0]).join('')}
              </div>
              <div style={{ fontSize: '12.5px', lineHeight: 1.25 }}>
                <div style={{ fontWeight: 700, color: '#0f172a' }}>{currentUser.name}</div>
                <div style={{ color: '#64748b', fontSize: '11.5px' }}>{currentUser.title}</div>
              </div>
            </div>

            <button
              onClick={() => setViewMode('login')}
              className="btn-interactive"
              style={{
                padding: '8px 13px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                background: '#fff',
                color: '#0f172a',
                fontWeight: 600,
                fontSize: '12.5px',
                cursor: 'pointer',
              }}
            >
              Switch Account
            </button>

            <button
              onClick={handleSignOut}
              className="btn-interactive"
              style={{
                padding: '8px 13px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                background: '#fff',
                color: '#0f172a',
                fontWeight: 600,
                fontSize: '12.5px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              <LogOut size={14} />
              <span>Sign Out</span>
            </button>
          </div>
        </header>

        {banner && (
          <div
            className="anim-fade-up"
            style={{
              padding: '13px 16px',
              borderRadius: '10px',
              marginBottom: '20px',
              background: banner.type === 'success' ? '#ecfdf5' : banner.type === 'info' ? '#eff6ff' : '#fef2f2',
              border: `1px solid ${banner.type === 'success' ? '#a7f3d0' : banner.type === 'info' ? '#bfdbfe' : '#fecaca'}`,
              color: banner.type === 'success' ? '#065f46' : banner.type === 'info' ? '#1e40af' : '#991b1b',
              fontWeight: 500,
              fontSize: '13.5px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <span>{banner.text}</span>
            <button onClick={() => setBanner(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'inherit' }}>
              <X size={16} />
            </button>
          </div>
        )}

        {/* ================================================================= */}
        {/* PAGE 1: OVERVIEW                                                  */}
        {/* ================================================================= */}
        {activePage === 'overview' && (
          <div className="anim-fade-up">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', marginBottom: '24px' }}>
              <button
                onClick={() => setActivePage('policies')}
                className="card-interactive"
                style={{ textAlign: 'left', background: '#fff', padding: '20px', borderRadius: '14px', border: '1px solid #e2e8f0', cursor: 'pointer' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b', fontSize: '13px', fontWeight: 500 }}>
                  <span>Active Policy Standards</span>
                  <FileText size={16} color="#4f46e5" />
                </div>
                <div style={{ fontSize: '26px', fontWeight: 700, color: '#0f172a', margin: '8px 0 4px' }}>
                  {activePolicies.length} Active
                </div>
                <div style={{ fontSize: '12.5px', color: '#4f46e5', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <span>Open Policy Library</span>
                  <ArrowRight size={13} />
                </div>
              </button>

              <button
                onClick={() => {
                  setApprovalTab('pending');
                  setActivePage('approvals');
                }}
                className="card-interactive"
                style={{ textAlign: 'left', background: '#fff', padding: '20px', borderRadius: '14px', border: '1px solid #e2e8f0', cursor: 'pointer' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b', fontSize: '13px', fontWeight: 500 }}>
                  <span>Pending Reviews</span>
                  <AlertTriangle size={16} color="#d97706" />
                </div>
                <div style={{ fontSize: '26px', fontWeight: 700, color: '#0f172a', margin: '8px 0 4px' }}>
                  {pendingApprovals.length} Awaiting Sign-Off
                </div>
                <div style={{ fontSize: '12.5px', color: '#d97706', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <span>Review Approval Queue</span>
                  <ArrowRight size={13} />
                </div>
              </button>

              <button
                onClick={() => {
                  if (verifiedExports.length > 0) {
                    setReceiptModalRun(verifiedExports[0]);
                  } else {
                    setApprovalTab('completed');
                    setActivePage('approvals');
                  }
                }}
                className="card-interactive"
                style={{ textAlign: 'left', background: '#fff', padding: '20px', borderRadius: '14px', border: '1px solid #e2e8f0', cursor: 'pointer' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b', fontSize: '13px', fontWeight: 500 }}>
                  <span>Certified Exports</span>
                  <Award size={16} color="#059669" />
                </div>
                <div style={{ fontSize: '26px', fontWeight: 700, color: '#0f172a', margin: '8px 0 4px' }}>
                  {verifiedExports.length} {verifiedExports.length === 1 ? 'Certificate' : 'Certificates'}
                </div>
                <div style={{ fontSize: '12.5px', color: '#059669', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <span>{verifiedExports.length > 0 ? 'View Export Certificate' : 'View History'}</span>
                  <ArrowRight size={13} />
                </div>
              </button>

              <button
                onClick={() => setActivePage('assistant')}
                className="card-interactive"
                style={{ textAlign: 'left', background: '#fff', padding: '20px', borderRadius: '14px', border: '1px solid #e2e8f0', cursor: 'pointer' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b', fontSize: '13px', fontWeight: 500 }}>
                  <span>Citation Coverage</span>
                  <CheckCircle2 size={16} color="#0ea5e9" />
                </div>
                <div style={{ fontSize: '26px', fontWeight: 700, color: '#0f172a', margin: '8px 0 4px' }}>
                  100% Grounded
                </div>
                <div style={{ fontSize: '12.5px', color: '#0284c7', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <span>Open RFP Assistant</span>
                  <ArrowRight size={13} />
                </div>
              </button>
            </div>

            {/* Compliance Readiness Progress Bar */}
            {runs.length > 0 && (
              <div style={{ background: '#fff', padding: '18px 22px', borderRadius: '14px', border: '1px solid #e2e8f0', marginBottom: '20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                  <strong style={{ fontSize: '14px', color: '#0f172a' }}>Questionnaire Readiness ({TENANT_INFO[tenant].name})</strong>
                  <span style={{ fontSize: '12.5px', color: '#475569' }}>
                    <strong>{verifiedExports.length}</strong> Certified &bull; <strong>{pendingApprovals.length}</strong> Pending &bull; <strong>{runs.length}</strong> Total
                  </span>
                </div>
                <div style={{ height: '10px', borderRadius: '999px', background: '#f1f5f9', overflow: 'hidden', display: 'flex' }}>
                  <div
                    style={{
                      width: `${Math.round((verifiedExports.length / Math.max(1, runs.length)) * 100)}%`,
                      background: '#10b981',
                      transition: 'width 0.4s ease',
                    }}
                  />
                  <div
                    style={{
                      width: `${Math.round((pendingApprovals.length / Math.max(1, runs.length)) * 100)}%`,
                      background: '#4f46e5',
                      transition: 'width 0.4s ease',
                    }}
                  />
                </div>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '20px' }}>
              <div style={{ background: '#fff', padding: '24px', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
                <h3 style={{ marginTop: 0, color: '#0f172a', fontSize: '16px' }}>Compliance Assurance Workflow</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginTop: '14px' }}>
                  {[
                    { step: '1', title: 'Publish Approved Policies', desc: 'Upload current security standards. Older versions are automatically archived.' },
                    { step: '2', title: 'Draft Verified RFP Responses', desc: 'AI answers client questionnaires strictly from active policies with page citations.' },
                    { step: '3', title: 'Dual-Control Manager Sign-Off', desc: 'Compliance Leads review drafts before any external certificate is issued.' },
                    { step: '4', title: 'Complete Audit Traceability', desc: 'Every policy update, approval, and blocked action is logged for external auditors.' },
                  ].map((s) => (
                    <div key={s.step} style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                      <div
                        style={{
                          width: '26px',
                          height: '26px',
                          borderRadius: '999px',
                          background: '#eef2ff',
                          color: '#4f46e5',
                          fontWeight: 700,
                          fontSize: '12.5px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {s.step}
                      </div>
                      <div>
                        <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a' }}>{s.title}</div>
                        <div style={{ fontSize: '13px', color: '#475569', marginTop: '2px', lineHeight: 1.5 }}>{s.desc}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ background: '#fff', padding: '24px', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                  <h3 style={{ margin: 0, color: '#0f172a', fontSize: '16px' }}>Recent Questionnaire Activity</h3>
                  <button
                    onClick={() => setActivePage('assistant')}
                    style={{ background: 'transparent', border: 'none', color: '#4f46e5', fontWeight: 600, fontSize: '13px', cursor: 'pointer' }}
                  >
                    View All →
                  </button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {runs.slice(0, 3).map((r) => (
                    <div
                      key={r.thread_id}
                      onClick={() => {
                        setSelectedRfpId(r.question_id);
                        setActivePage('assistant');
                      }}
                      className="card-interactive"
                      style={{
                        padding: '13px 15px',
                        borderRadius: '10px',
                        border: '1px solid #e2e8f0',
                        background: '#f8fafc',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 700 }}>
                        <span style={{ color: '#4f46e5' }}>{r.question_id} &bull; {r.category}</span>
                        <span style={{ color: r.approval_status === 'APPROVED' ? '#059669' : r.rag_status === 'CONFLICT_REVIEW' ? '#d97706' : '#475569' }}>
                          {formatStatusLabel(r.rag_status, r.approval_status)}
                        </span>
                      </div>
                      <div style={{ fontSize: '13px', color: '#1e293b', marginTop: '4px' }}>{r.question_text}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* PAGE 2: POLICY LIBRARY                                            */}
        {/* ================================================================= */}
        {activePage === 'policies' && (
          <div className="anim-fade-up" style={{ background: '#fff', padding: '24px', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '18px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '17px', color: '#0f172a' }}>
                  {TENANT_INFO[tenant].name} — Policy Library
                </h3>
                <p style={{ margin: '4px 0 0', color: '#475569', fontSize: '13.5px' }}>
                  Active standards are used to answer client questionnaires. Archived revisions are retained for history only.
                </p>
              </div>
              <button
                onClick={() => setShowUploadForm((v) => !v)}
                className="btn-interactive"
                style={{
                  padding: '9px 15px',
                  borderRadius: '9px',
                  border: 'none',
                  background: '#4f46e5',
                  color: '#fff',
                  fontWeight: 600,
                  fontSize: '13px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Plus size={15} />
                <span>{showUploadForm ? 'Close Form' : 'Upload Policy'}</span>
              </button>
            </div>

            {showUploadForm && (
              <form
                onSubmit={handleIngestPolicy}
                className="anim-fade-up"
                style={{ padding: '18px', borderRadius: '12px', background: '#f8fafc', border: '1px solid #c7d2fe', marginBottom: '20px' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
                  <strong style={{ fontSize: '14px', color: '#3730a3' }}>Publish New Policy Version</strong>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '6px 11px',
                      borderRadius: '7px',
                      border: '1px solid #cbd5e1',
                      background: '#fff',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      color: '#334155',
                      cursor: 'pointer',
                    }}
                  >
                    <Upload size={13} />
                    <span>Import .PDF / .DOCX / .TXT</span>
                    <input type="file" accept=".pdf,.docx,.txt,.md,.csv" onChange={handleFileUpload} style={{ display: 'none' }} />
                  </label>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '12px' }}>
                  <input
                    value={newDocCode}
                    onChange={(e) => setNewDocCode(e.target.value)}
                    placeholder="Document Code (e.g. DOC-001)"
                    style={{ padding: '9px 11px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff' }}
                  />
                  <input
                    value={newDocTitle}
                    onChange={(e) => setNewDocTitle(e.target.value)}
                    placeholder="Policy Title"
                    style={{ padding: '9px 11px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff' }}
                  />
                  <input
                    value={newDocVersion}
                    onChange={(e) => setNewDocVersion(e.target.value)}
                    placeholder="Version (e.g. v3.0)"
                    style={{ padding: '9px 11px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff' }}
                  />
                </div>
                <textarea
                  rows={4}
                  value={newDocText}
                  onChange={(e) => setNewDocText(e.target.value)}
                  placeholder="Paste policy controls or import a .txt / .md file above..."
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', marginBottom: '12px', background: '#fff', boxSizing: 'border-box' }}
                />
                <button
                  type="submit"
                  disabled={busyAction || !newDocText.trim()}
                  className="btn-interactive"
                  style={{ padding: '9px 16px', borderRadius: '8px', border: 'none', background: '#059669', color: '#fff', fontWeight: 600, fontSize: '13px', cursor: 'pointer' }}
                >
                  {busyAction ? 'Publishing...' : 'Publish & Activate Policy'}
                </button>
              </form>
            )}

            {/* Search + Status Filter */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
              <div style={{ position: 'relative', flex: 1, minWidth: '220px', maxWidth: '340px' }}>
                <Search size={15} color="#64748b" style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  value={policySearch}
                  onChange={(e) => setPolicySearch(e.target.value)}
                  placeholder="Search policies by ID or title..."
                  style={{ width: '100%', padding: '8px 12px 8px 34px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box' }}
                />
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                {(['ALL', 'ACTIVE', 'SUPERSEDED'] as const).map((st) => (
                  <button
                    key={st}
                    onClick={() => setPolicyStatusFilter(st)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '999px',
                      border: '1px solid #cbd5e1',
                      background: policyStatusFilter === st ? '#0f172a' : '#fff',
                      color: policyStatusFilter === st ? '#fff' : '#475569',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {st === 'ALL' ? 'All' : st === 'ACTIVE' ? 'Active' : 'Archived'}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px' }}>
                <thead>
                  <tr style={{ background: '#f1f5f9', textAlign: 'left', color: '#334155' }}>
                    <th style={{ padding: '11px 12px' }}>Document ID</th>
                    <th style={{ padding: '11px 12px' }}>Policy Title</th>
                    <th style={{ padding: '11px 12px' }}>Revision</th>
                    <th style={{ padding: '11px 12px' }}>Status</th>
                    <th style={{ padding: '11px 12px' }}>Sections</th>
                    <th style={{ padding: '11px 12px', textAlign: 'right' }}>Document</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPolicies.map((p) => (
                    <tr key={p.version_id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                      <td style={{ padding: '12px', fontWeight: 700, color: '#0f172a' }}>{p.doc_code}</td>
                      <td style={{ padding: '12px', color: '#1e293b' }}>{p.title}</td>
                      <td style={{ padding: '12px', fontWeight: 600, color: '#475569' }}>{p.version}</td>
                      <td style={{ padding: '12px' }}>
                        <span
                          style={{
                            padding: '3px 10px',
                            borderRadius: '999px',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            background: p.status === 'ACTIVE' ? '#dcfce7' : '#f1f5f9',
                            color: p.status === 'ACTIVE' ? '#166534' : '#64748b',
                          }}
                        >
                          {p.status === 'ACTIVE' ? 'Active' : 'Archived'}
                        </span>
                      </td>
                      <td style={{ padding: '12px', color: '#475569' }}>{p.chunk_count}</td>
                      <td style={{ padding: '12px', textAlign: 'right' }}>
                        <button
                          onClick={() => handleOpenPolicyDetail(p.version_id)}
                          className="btn-interactive"
                          style={{
                            padding: '6px 12px',
                            borderRadius: '7px',
                            border: '1px solid #cbd5e1',
                            background: '#fff',
                            color: '#4f46e5',
                            fontWeight: 600,
                            fontSize: '12.5px',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                          }}
                        >
                          <Eye size={14} />
                          <span>Read Policy</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* PAGE 3: RFP ASSISTANT                                             */}
        {/* ================================================================= */}
        {activePage === 'assistant' && (
          <div className="anim-fade-up">
            <div
              style={{
                background: '#fff',
                padding: '16px 20px',
                borderRadius: '14px',
                border: '1px solid #e2e8f0',
                marginBottom: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <form
                onSubmit={handleRunCustomQuestion}
                style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}
              >
                <input
                  value={customQuestion}
                  onChange={(e) => setCustomQuestion(e.target.value)}
                  placeholder={`Ask a security questionnaire item for ${TENANT_INFO[tenant].name}...`}
                  style={{ flex: 1, minWidth: '240px', padding: '10px 14px', borderRadius: '9px', border: '1px solid #cbd5e1', fontSize: '13.5px' }}
                />
                <button
                  type="submit"
                  disabled={busyAction || customQuestion.trim().length < 4}
                  className="btn-interactive"
                  style={{
                    padding: '10px 18px',
                    borderRadius: '9px',
                    border: 'none',
                    background: '#4f46e5',
                    color: '#fff',
                    fontWeight: 600,
                    fontSize: '13px',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Send size={14} />
                  <span>{busyAction ? 'Drafting...' : 'Draft Verified Response'}</span>
                </button>
              </form>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', paddingTop: '10px', borderTop: '1px solid #f1f5f9' }}>
                <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', fontSize: '12.5px', color: '#475569' }}>
                  <span><strong>{runs.length}</strong> Total Questions</span>
                  <span style={{ color: '#059669' }}><strong>{runs.filter((r) => r.rag_status === 'ANSWERED').length}</strong> Policy-Grounded</span>
                  <span style={{ color: '#d97706' }}><strong>{runs.filter((r) => r.rag_status === 'CONFLICT_REVIEW').length}</strong> Conflicts</span>
                  <span style={{ color: '#64748b' }}><strong>{runs.filter((r) => r.rag_status === 'ABSTAINED').length}</strong> Insufficient Data</span>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={handleLoadSampleBulkRfp}
                    className="btn-interactive"
                    style={{
                      padding: '7px 12px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      background: '#f8fafc',
                      color: '#0f172a',
                      fontWeight: 600,
                      fontSize: '12.5px',
                      cursor: 'pointer',
                    }}
                  >
                    Run Sample 10-Question RFP
                  </button>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '7px 12px',
                      borderRadius: '8px',
                      border: '1px solid #c7d2fe',
                      background: '#eef2ff',
                      color: '#4338ca',
                      fontWeight: 600,
                      fontSize: '12.5px',
                      cursor: 'pointer',
                    }}
                  >
                    <Upload size={13} />
                    <span>Import Bulk RFP (.txt / .csv)</span>
                    <input type="file" accept=".txt,.csv" onChange={handleBulkRfpFile} style={{ display: 'none' }} />
                  </label>
                </div>
              </div>
            </div>

            <div className="cp-workbench-grid" style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: '20px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {runs.map((item) => {
                  const isSelected = selectedRfp?.question_id === item.question_id;
                  const statusLabel = formatStatusLabel(item.rag_status, item.approval_status);
                  return (
                    <div
                      key={item.thread_id}
                      onClick={() => setSelectedRfpId(item.question_id)}
                      className="card-interactive"
                      style={{
                        padding: '15px',
                        borderRadius: '12px',
                        background: '#fff',
                        border: isSelected ? '2px solid #4f46e5' : '1px solid #e2e8f0',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', fontWeight: 700 }}>
                        <span style={{ color: '#4f46e5' }}>{item.question_id}</span>
                        <span style={{ color: item.approval_status === 'APPROVED' ? '#059669' : item.rag_status === 'CONFLICT_REVIEW' ? '#d97706' : '#64748b' }}>
                          {statusLabel}
                        </span>
                      </div>
                      <p style={{ margin: '7px 0 0', fontSize: '13px', color: '#1e293b', lineHeight: 1.45 }}>
                        {item.question_text}
                      </p>
                    </div>
                  );
                })}
              </div>

              {selectedRfp && (
                <div style={{ background: '#fff', padding: '24px', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>
                      {selectedRfp.category}
                    </span>
                    <span
                      style={{
                        fontSize: '11.5px',
                        fontWeight: 700,
                        padding: '3px 10px',
                        borderRadius: '999px',
                        background:
                          selectedRfp.rag_status === 'CONFLICT_REVIEW'
                            ? '#fef3c7'
                            : selectedRfp.rag_status === 'ABSTAINED'
                              ? '#f1f5f9'
                              : '#eef2ff',
                        color:
                          selectedRfp.rag_status === 'CONFLICT_REVIEW'
                            ? '#92400e'
                            : selectedRfp.rag_status === 'ABSTAINED'
                              ? '#475569'
                              : '#3730a3',
                      }}
                    >
                      {formatStatusLabel(selectedRfp.rag_status, selectedRfp.approval_status)}
                    </span>
                  </div>
                  <h3 style={{ margin: '4px 0 16px', color: '#0f172a', fontSize: '18px' }}>{selectedRfp.question_text}</h3>

                  <div style={{ padding: '16px', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '18px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <span style={{ fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                        Policy-Grounded Response
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyResponse(selectedRfp)}
                        className="btn-interactive"
                        style={{
                          padding: '5px 10px',
                          borderRadius: '7px',
                          border: '1px solid #cbd5e1',
                          background: '#fff',
                          color: copiedId === selectedRfp.question_id ? '#059669' : '#334155',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                        }}
                      >
                        {copiedId === selectedRfp.question_id ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copiedId === selectedRfp.question_id ? 'Copied!' : 'Copy Answer'}</span>
                      </button>
                    </div>
                    <p style={{ margin: 0, color: '#0f172a', lineHeight: 1.65, fontSize: '14px' }}>{selectedRfp.draft_answer}</p>
                  </div>

                  <div style={{ marginBottom: '20px' }}>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '8px' }}>
                      Supporting Policy Citations (click to verify exact excerpt):
                    </div>
                    {selectedRfp.citations.length === 0 ? (
                      <div style={{ padding: '11px 14px', background: '#f1f5f9', borderRadius: '8px', color: '#64748b', fontSize: '13px' }}>
                        No supporting policy found — AI declined to answer rather than guessing.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        {selectedRfp.citations.map((cit) => (
                          <button
                            key={cit}
                            onClick={() => setEvidenceDrawer({ citation: cit, chunks: selectedRfp.chunks })}
                            className="btn-interactive"
                            style={{
                              padding: '7px 12px',
                              borderRadius: '8px',
                              border: '1px solid #ddd6fe',
                              background: '#f5f3ff',
                              color: '#5b21b6',
                              fontSize: '12.5px',
                              fontWeight: 600,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                            }}
                          >
                            <Eye size={13} />
                            <span>{cit.replace('[Source: ', '').replace(']', '')}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {(selectedRfp.status === 'INTERRUPTED' || selectedRfp.approval_status === 'PENDING_REVIEW') && (
                    <button
                      onClick={() => {
                        setApprovalTab('pending');
                        setActivePage('approvals');
                      }}
                      className="btn-interactive"
                      style={{
                        padding: '10px 18px',
                        borderRadius: '9px',
                        border: 'none',
                        background: '#4f46e5',
                        color: '#fff',
                        fontWeight: 600,
                        fontSize: '13.5px',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <span>Review in Approval Queue</span>
                      <ArrowRight size={15} />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* PAGE 4: APPROVAL QUEUE                                            */}
        {/* ================================================================= */}
        {activePage === 'approvals' && (
          <div className="anim-fade-up" style={{ background: '#fff', padding: '24px', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '18px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '17px', color: '#0f172a' }}>Dual-Control Approval Queue</h3>
                <p style={{ margin: '4px 0 0', color: '#475569', fontSize: '13.5px' }}>
                  All client-facing responses require independent Compliance Lead sign-off before export.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {role === 'COMPLIANCE_LEAD' && approvalTab === 'pending' && pendingApprovals.some((r) => r.initiator_id !== actorUserId) && (
                  <button
                    disabled={busyAction}
                    onClick={handleApproveAllEligible}
                    className="btn-interactive"
                    style={{
                      padding: '8px 14px',
                      borderRadius: '8px',
                      border: 'none',
                      background: '#059669',
                      color: '#fff',
                      fontWeight: 600,
                      fontSize: '13px',
                      cursor: 'pointer',
                    }}
                  >
                    Approve All Eligible
                  </button>
                )}
                <button
                  onClick={() => setApprovalTab('pending')}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    background: approvalTab === 'pending' ? '#4f46e5' : '#fff',
                    color: approvalTab === 'pending' ? '#fff' : '#334155',
                    fontWeight: 600,
                    fontSize: '13px',
                    cursor: 'pointer',
                  }}
                >
                  Pending Review ({pendingApprovals.length})
                </button>
                <button
                  onClick={() => setApprovalTab('completed')}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    background: approvalTab === 'completed' ? '#4f46e5' : '#fff',
                    color: approvalTab === 'completed' ? '#fff' : '#334155',
                    fontWeight: 600,
                    fontSize: '13px',
                    cursor: 'pointer',
                  }}
                >
                  Completed History ({completedApprovals.length})
                </button>
              </div>
            </div>

            {role === 'COMPLIANCE_ANALYST' && approvalTab === 'pending' && (
              <div
                style={{
                  padding: '12px 16px',
                  borderRadius: '10px',
                  background: '#fffbeb',
                  border: '1px solid #fde68a',
                  color: '#92400e',
                  fontSize: '13px',
                  marginBottom: '18px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <Lock size={16} />
                <span>
                  <strong>View-Only Queue:</strong> You are signed in as a <strong>Security Analyst</strong>. Only a Compliance Lead can approve or reject responses.
                </span>
              </div>
            )}

            {approvalTab === 'pending' ? (
              pendingApprovals.length === 0 ? (
                <div style={{ padding: '32px', textAlign: 'center', color: '#64748b', background: '#f8fafc', borderRadius: '10px' }}>
                  All responses have been reviewed. Check <strong>Completed History</strong> or draft a new question in the RFP Assistant.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {pendingApprovals.map((item) => (
                    <div key={item.thread_id} style={{ padding: '20px', border: '1px solid #cbd5e1', borderRadius: '12px', background: '#f8fafc' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
                        <strong style={{ color: '#0f172a' }}>
                          {item.question_id} &bull; {item.category}
                        </strong>
                        <span style={{ fontWeight: 700, fontSize: '12px', color: '#b45309', background: '#fef3c7', padding: '3px 10px', borderRadius: '999px' }}>
                          Awaiting Lead Sign-Off
                        </span>
                      </div>
                      <div style={{ fontSize: '14px', fontWeight: 600, color: '#1e293b', marginBottom: '6px' }}>{item.question_text}</div>
                      <p style={{ color: '#334155', fontSize: '13.5px', lineHeight: 1.6, margin: '0 0 12px' }}>{item.draft_answer}</p>
                      <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '16px' }}>
                        Prepared by <strong>{item.initiator_id}</strong> &bull; Integrity Fingerprint: <code>{item.args_digest?.slice(0, 18)}...</code>
                      </div>

                      {role === 'COMPLIANCE_LEAD' ? (
                        <div>
                          {item.initiator_id === actorUserId && (
                            <div
                              style={{
                                padding: '10px 14px',
                                borderRadius: '8px',
                                background: '#eff6ff',
                                border: '1px solid #bfdbfe',
                                color: '#1e40af',
                                fontSize: '12.5px',
                                marginBottom: '12px',
                              }}
                            >
                              <strong>Secondary Reviewer Required:</strong> Because you drafted this response, dual-control policy requires an independent Co-Lead to approve it.
                            </div>
                          )}
                          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                            {item.initiator_id === actorUserId ? (
                              <button
                                disabled={busyAction}
                                onClick={() => handleDecision(item, 'APPROVE', true)}
                                className="btn-interactive"
                                style={{
                                  padding: '10px 16px',
                                  borderRadius: '8px',
                                  border: 'none',
                                  background: '#4f46e5',
                                  color: '#fff',
                                  fontWeight: 600,
                                  fontSize: '13px',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                }}
                              >
                                <Check size={15} />
                                <span>Approve as Secondary Lead</span>
                              </button>
                            ) : (
                              <button
                                disabled={busyAction}
                                onClick={() => handleDecision(item, 'APPROVE')}
                                className="btn-interactive"
                                style={{
                                  padding: '10px 16px',
                                  borderRadius: '8px',
                                  border: 'none',
                                  background: '#059669',
                                  color: '#fff',
                                  fontWeight: 600,
                                  fontSize: '13px',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                }}
                              >
                                <CheckCircle2 size={15} />
                                <span>Approve &amp; Issue Certificate</span>
                              </button>
                            )}
                            <button
                              disabled={busyAction}
                              onClick={() => handleDecision(item, 'REJECT')}
                              className="btn-interactive"
                              style={{
                                padding: '10px 16px',
                                borderRadius: '8px',
                                border: 'none',
                                background: '#dc2626',
                                color: '#fff',
                                fontWeight: 600,
                                fontSize: '13px',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                              }}
                            >
                              <XCircle size={15} />
                              <span>Reject Response</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          disabled
                          style={{
                            padding: '10px 16px',
                            borderRadius: '8px',
                            border: '1px solid #cbd5e1',
                            background: '#e2e8f0',
                            color: '#64748b',
                            fontWeight: 600,
                            fontSize: '13px',
                            cursor: 'not-allowed',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          <Lock size={14} />
                          <span>Pending Compliance Lead Sign-Off</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )
            ) : completedApprovals.length === 0 ? (
              <div style={{ padding: '32px', textAlign: 'center', color: '#64748b', background: '#f8fafc', borderRadius: '10px' }}>
                No completed reviews yet.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {completedApprovals.map((item) => (
                  <div key={item.thread_id} style={{ padding: '18px', border: '1px solid #e2e8f0', borderRadius: '12px', background: '#fff' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '6px' }}>
                      <strong>
                        {item.question_id} &bull; Reviewed by {item.reviewer_id || 'Compliance Lead'}
                      </strong>
                      <span
                        style={{
                          fontWeight: 700,
                          fontSize: '12px',
                          padding: '3px 9px',
                          borderRadius: '999px',
                          background: item.approval_status === 'APPROVED' ? '#dcfce7' : '#fee2e2',
                          color: item.approval_status === 'APPROVED' ? '#166534' : '#991b1b',
                        }}
                      >
                        {item.approval_status === 'APPROVED' ? 'Approved' : 'Rejected'}
                      </span>
                    </div>
                    <p style={{ margin: '0 0 10px', fontSize: '13.5px', color: '#334155' }}>{item.question_text}</p>
                    {item.receipt_id && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '12.5px', color: '#059669', fontWeight: 600 }}>
                          Certificate ID: <code>{item.receipt_id}</code>
                        </span>
                        <button
                          onClick={() => setReceiptModalRun(item)}
                          className="btn-interactive"
                          style={{
                            padding: '6px 12px',
                            borderRadius: '7px',
                            border: '1px solid #a7f3d0',
                            background: '#ecfdf5',
                            color: '#065f46',
                            fontWeight: 600,
                            fontSize: '12px',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                          }}
                        >
                          <Download size={13} />
                          <span>View Export Certificate</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* PAGE 5: AUDIT TRAIL                                               */}
        {/* ================================================================= */}
        {activePage === 'audit' && (
          <div className="anim-fade-up" style={{ background: '#fff', padding: '24px', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '17px', color: '#0f172a' }}>
                  Compliance Activity &amp; Audit Trail
                </h3>
                <p style={{ margin: '4px 0 0', color: '#475569', fontSize: '13.5px' }}>
                  Tamper-evident log of policy updates, drafted responses, and approval decisions for {TENANT_INFO[tenant].name}.
                </p>
              </div>
              <button
                onClick={() => downloadJson(`audit-trail-${tenant}.json`, filteredAudits)}
                className="btn-interactive"
                style={{
                  padding: '8px 13px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  background: '#fff',
                  color: '#0f172a',
                  fontWeight: 600,
                  fontSize: '12.5px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Download size={14} />
                <span>Export Report</span>
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
              <div style={{ position: 'relative', flex: 1, minWidth: '220px', maxWidth: '340px' }}>
                <Search size={15} color="#64748b" style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Search events or user..."
                  style={{ width: '100%', padding: '8px 12px 8px 34px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box' }}
                />
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {['ALL', 'PUBLISHED', 'QUEUED', 'BLOCKED', 'APPROVED', 'REJECTED'].map((badge) => (
                  <button
                    key={badge}
                    onClick={() => setAuditFilter(badge)}
                    style={{
                      padding: '5px 11px',
                      borderRadius: '999px',
                      border: '1px solid #cbd5e1',
                      background: auditFilter === badge ? '#0f172a' : '#fff',
                      color: auditFilter === badge ? '#fff' : '#475569',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {badge}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
              {filteredAudits.map((log) => {
                const label = formatAuditBadge(log.badge);
                return (
                  <div
                    key={log.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '12px',
                      padding: '12px 15px',
                      background: '#f8fafc',
                      borderRadius: '9px',
                      border: '1px solid #e2e8f0',
                      fontSize: '13px',
                    }}
                  >
                    <span>
                      <strong>[{formatLocalTimestamp(log.created_at)}]</strong> ({log.actor_id}) &mdash; {log.message}
                    </span>
                    <span
                      style={{
                        fontWeight: 700,
                        fontSize: '11.5px',
                        padding: '3px 9px',
                        borderRadius: '999px',
                        background:
                          label === 'BLOCKED' || label === 'REJECTED'
                            ? '#fee2e2'
                            : label === 'APPROVED' || label === 'PUBLISHED'
                              ? '#dcfce7'
                              : '#eef2ff',
                        color:
                          label === 'BLOCKED' || label === 'REJECTED'
                            ? '#b91c1c'
                            : label === 'APPROVED' || label === 'PUBLISHED'
                              ? '#15803d'
                              : '#4338ca',
                      }}
                    >
                      {label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {/* ================================================================= */}
      {/* DRAWER: POLICY DOCUMENT READER                                    */}
      {/* ================================================================= */}
      {policyDrawer && (
        <div
          onClick={() => setPolicyDrawer(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.5)', backdropFilter: 'blur(3px)', display: 'flex', justifyContent: 'flex-end', zIndex: 50 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="anim-slide-right"
            style={{ width: '100%', maxWidth: '540px', background: '#fff', height: '100%', padding: '28px', overflowY: 'auto', boxShadow: '-10px 0 30px rgba(0,0,0,0.2)' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#4f46e5' }}>
                {policyDrawer.doc_code} &bull; {policyDrawer.version} &bull; {policyDrawer.status === 'ACTIVE' ? 'Active' : 'Archived'}
              </span>
              <button onClick={() => setPolicyDrawer(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>
            <h3 style={{ margin: '0 0 8px', color: '#0f172a' }}>{policyDrawer.title}</h3>
            <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '20px' }}>
              {TENANT_INFO[tenant].name} &bull; Document Hash: <code>{policyDrawer.content_hash.slice(0, 16)}...</code>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {policyDrawer.chunks.map((c) => (
                <div key={c.chunk_id} style={{ padding: '14px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#475569', marginBottom: '6px' }}>
                    Page {c.page_num} &bull; Section {c.chunk_idx + 1}
                  </div>
                  <p style={{ margin: 0, fontSize: '13.5px', color: '#0f172a', lineHeight: 1.65 }}>{c.text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* DRAWER: SUPPORTING CITATION EVIDENCE                              */}
      {/* ================================================================= */}
      {evidenceDrawer && (
        <div
          onClick={() => setEvidenceDrawer(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.5)', backdropFilter: 'blur(3px)', display: 'flex', justifyContent: 'flex-end', zIndex: 50 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="anim-slide-right"
            style={{ width: '100%', maxWidth: '500px', background: '#fff', height: '100%', padding: '28px', overflowY: 'auto' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <strong style={{ color: '#5b21b6', fontSize: '15px' }}>Verified Policy Evidence</strong>
              <button onClick={() => setEvidenceDrawer(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>
            <div style={{ padding: '10px 12px', background: '#f5f3ff', borderRadius: '8px', color: '#4c1d95', fontSize: '13px', fontWeight: 600, marginBottom: '18px' }}>
              {evidenceDrawer.citation.replace('[Source: ', '').replace(']', '')}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {evidenceDrawer.chunks.map((ch) => (
                <div key={ch.chunk_id} style={{ padding: '14px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #ddd6fe' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#4f46e5', marginBottom: '6px' }}>
                    {ch.doc_code} ({ch.version}, Page {ch.page_num})
                  </div>
                  <p style={{ margin: 0, fontSize: '13.5px', color: '#0f172a', lineHeight: 1.65 }}>{ch.text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: OFFICIAL SIGNED COMPLIANCE CERTIFICATE                     */}
      {/* ================================================================= */}
      {receiptModalRun && (
        <div
          onClick={() => setReceiptModalRun(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', zIndex: 60 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="anim-modal-pop"
            style={{ width: '100%', maxWidth: '580px', background: '#fff', borderRadius: '16px', padding: '30px', boxShadow: '0 25px 50px rgba(0,0,0,0.3)', border: '1px solid #e2e8f0' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '14px', borderBottom: '1px solid #e2e8f0', marginBottom: '18px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{ width: '34px', height: '34px', borderRadius: '9px', background: '#ecfdf5', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Award size={18} />
                </div>
                <div>
                  <div style={{ fontWeight: 700, color: '#059669', fontSize: '12px', letterSpacing: '0.04em' }}>CERTIFIED FOR EXTERNAL EXPORT</div>
                  <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '16px' }}>{receiptModalRun.receipt_id}</div>
                </div>
              </div>
              <button onClick={() => setReceiptModalRun(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: '13px', marginBottom: '16px' }}>
              <div style={{ padding: '10px 12px', background: '#f8fafc', borderRadius: '8px' }}>
                <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>ORGANIZATION</div>
                <div style={{ fontWeight: 700, color: '#0f172a', marginTop: '2px' }}>{TENANT_INFO[tenant].name}</div>
              </div>
              <div style={{ padding: '10px 12px', background: '#f8fafc', borderRadius: '8px' }}>
                <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>APPROVED BY</div>
                <div style={{ fontWeight: 700, color: '#0f172a', marginTop: '2px' }}>{receiptModalRun.reviewer_id || 'Compliance Lead'}</div>
              </div>
            </div>

            <div style={{ padding: '14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', marginBottom: '16px' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>{receiptModalRun.question_id} &bull; {receiptModalRun.question_text}</div>
              <p style={{ margin: '6px 0 0', fontSize: '13px', color: '#0f172a', lineHeight: 1.55 }}>{receiptModalRun.draft_answer}</p>
            </div>

            <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '18px' }}>
              <strong>Verified Citations:</strong> {receiptModalRun.citations.join(', ') || 'Policy Grounded'}
            </div>

            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button
                onClick={() => window.print()}
                className="btn-interactive"
                style={{
                  padding: '10px 16px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  background: '#fff',
                  color: '#0f172a',
                  fontWeight: 600,
                  fontSize: '13px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Printer size={14} />
                <span>Print / Save PDF</span>
              </button>
              <button
                onClick={() => downloadJson(`${receiptModalRun.receipt_id}.json`, receiptModalRun)}
                className="btn-interactive"
                style={{
                  padding: '10px 16px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#059669',
                  color: '#fff',
                  fontWeight: 600,
                  fontSize: '13px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Download size={14} />
                <span>Download JSON</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

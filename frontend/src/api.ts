import { Role, TenantId } from './types';

export function getToken(tenant: TenantId, role: Role): string {
  if (tenant === 'org_beta') {
    return role === 'COMPLIANCE_LEAD' ? 'demo-token-beta' : 'demo-token-beta-analyst';
  }
  return role === 'COMPLIANCE_LEAD' ? 'demo-token-alpha' : 'demo-token-alpha-analyst';
}

function authHeaders(tenant: TenantId, role: Role): HeadersInit {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${getToken(tenant, role)}`,
  };
}

export interface ApiPolicyVersion {
  version_id: string;
  tenant_id: string;
  doc_code: string;
  title: string;
  version: string;
  status: 'ACTIVE' | 'SUPERSEDED';
  content_hash: string;
  created_at: string;
  chunk_count: number;
}

export interface ApiPolicyChunk {
  chunk_id: string;
  page_num: number;
  chunk_idx: number;
  text: string;
}

export interface ApiPolicyDetail extends ApiPolicyVersion {
  chunks: ApiPolicyChunk[];
}

export interface ApiRetrievedChunk {
  chunk_id: string;
  doc_code: string;
  title: string;
  version: string;
  page_num: number;
  citation: string;
  text: string;
  score: number;
}

export interface ApiRfpRun {
  thread_id: string;
  tenant_id: string;
  question_id: string;
  category: string;
  question_text: string;
  status: 'INTERRUPTED' | 'COMPLETED';
  rag_status: 'ANSWERED' | 'CONFLICT_REVIEW' | 'ABSTAINED';
  draft_answer: string;
  citations: string[];
  chunks: ApiRetrievedChunk[];
  proposal_id?: string;
  args_digest?: string;
  approval_status?: string;
  execution_status?: string;
  receipt_id?: string;
  initiator_id: string;
  reviewer_id?: string;
  updated_at?: string;
}

export interface ApiAuditLog {
  id: number;
  tenant_id: string;
  actor_id: string;
  event_type: string;
  badge: string;
  message: string;
  created_at: string;
}

export interface ApiQaStatus {
  tenant_id: string;
  service: string;
  llm_mode: string;
  llm_model: string;
  pytest_total: number;
  pytest_passing: number;
  pytest_cases: Array<{
    id: string;
    file: string;
    name: string;
    verifies: string;
    status: string;
  }>;
  eval_total: number;
  eval_cases: Array<Record<string, unknown>>;
  github_actions_url: string;
}

export async function apiPingHealth(): Promise<{ status: string; service: string; slice: string; latency_ms: number }> {
  const t0 = performance.now();
  const res = await fetch('/health');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return { ...data, latency_ms: Math.max(1, Math.round(performance.now() - t0)) };
}

export async function apiListPolicies(tenant: TenantId, role: Role): Promise<{ tenant_id: string; versions: ApiPolicyVersion[] }> {
  const res = await fetch('/api/v1/knowledge/versions', { headers: authHeaders(tenant, role) });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function apiGetPolicyChunks(tenant: TenantId, role: Role, versionId: string): Promise<ApiPolicyDetail> {
  const res = await fetch(`/api/v1/knowledge/versions/${encodeURIComponent(versionId)}/chunks`, {
    headers: authHeaders(tenant, role),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function apiIngestPolicy(
  tenant: TenantId,
  role: Role,
  doc_code: string,
  title: string,
  version: string,
  text: string
) {
  const res = await fetch('/api/v1/knowledge/versions', {
    method: 'POST',
    headers: authHeaders(tenant, role),
    body: JSON.stringify({ doc_code, title, version, pages: [[1, text]] }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function apiUploadPolicyFile(
  tenant: TenantId,
  role: Role,
  file: File,
  doc_code: string,
  title: string,
  version: string
) {
  const form = new FormData();
  form.append('file', file);
  form.append('doc_code', doc_code);
  form.append('title', title);
  form.append('version', version);
  const res = await fetch('/api/v1/knowledge/upload-file', {
    method: 'POST',
    headers: { Authorization: `Bearer ${getToken(tenant, role)}` },
    body: form,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'File upload failed');
  return data;
}

export async function apiListAgentRuns(tenant: TenantId, role: Role): Promise<{ tenant_id: string; runs: ApiRfpRun[] }> {
  const res = await fetch('/api/v1/agent/runs', { headers: authHeaders(tenant, role) });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function apiStartGraphRun(
  tenant: TenantId,
  role: Role,
  question_id: string,
  question_text: string,
  category = 'Custom Security Inquiry',
  use_live_llm = false
): Promise<ApiRfpRun> {
  const res = await fetch('/api/v1/agent/runs', {
    method: 'POST',
    headers: authHeaders(tenant, role),
    body: JSON.stringify({ question_id, question_text, category, use_live_llm }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function apiStartBatchRuns(
  tenant: TenantId,
  role: Role,
  questions: Array<{ question_id: string; question_text: string; category?: string }>
): Promise<{ tenant_id: string; count: number; summary: { answered: number; conflict: number; abstained: number }; runs: ApiRfpRun[] }> {
  const res = await fetch('/api/v1/agent/runs/batch', {
    method: 'POST',
    headers: authHeaders(tenant, role),
    body: JSON.stringify({
      questions: questions.map((q) => ({
        question_id: q.question_id,
        question_text: q.question_text,
        category: q.category || 'Bulk RFP Import',
        use_live_llm: false,
      })),
    }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function apiDecideApproval(
  tenant: TenantId,
  role: Role,
  thread_id: string,
  decision: 'APPROVE' | 'REJECT',
  args_digest: string,
  overrideToken?: string
) {
  const token = overrideToken || getToken(tenant, role);
  const res = await fetch(`/api/v1/approvals/${encodeURIComponent(thread_id)}/decision`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ decision, args_digest, comment: 'Reviewed in CompliancePulse G-08 Gate' }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Approval blocked by policy');
  return data;
}

export async function apiGetAuditLogs(tenant: TenantId, role: Role): Promise<{ tenant_id: string; logs: ApiAuditLog[] }> {
  const res = await fetch('/api/v1/audit-logs', { headers: authHeaders(tenant, role) });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function apiGetQaStatus(tenant: TenantId, role: Role): Promise<ApiQaStatus> {
  const res = await fetch('/api/v1/qa/status', { headers: authHeaders(tenant, role) });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function apiRunIsolationProbe(tenant: TenantId, role: Role): Promise<Record<string, unknown>> {
  const res = await fetch('/api/v1/qa/isolation-probe', {
    method: 'POST',
    headers: authHeaders(tenant, role),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

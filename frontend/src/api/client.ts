import type {
  AuditPrioritizeRequest,
  AuditPrioritizeResponse,
  AuthUser,
  ClaimDetail,
  ClaimsListResponse,
  ClaimUpload,
  CreateClaimPayload,
  GmwFeatureCollection,
  LedgerResponse,
  LoginResponse,
  UploadReviewStatus,
  UserRole,
  ValidationResponse,
  Verdict,
  WriteActionResponse,
} from "../types/tideproof";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";
const TOKEN_STORAGE_KEY = "tideproof_auth_token";

export function getStoredToken(): string | null {
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const authHeader: Record<string, string> = token
    ? { Authorization: `Bearer ${token}` }
    : {};

  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...authHeader,
      ...init?.headers,
    },
    ...init,
  });
  if (!res.ok) {
    const text = await res.text();
    let msg = text || res.statusText;
    try {
      const parsed = JSON.parse(text) as { detail?: string };
      if (parsed.detail) msg = parsed.detail;
    } catch {
      // keep raw text
    }
    throw new Error(`API ${res.status}: ${msg}`);
  }
  return (await res.json()) as T;
}

export async function loginUser(username: string, password: string): Promise<LoginResponse> {
  const res = await requestJson<LoginResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
  setStoredToken(res.access_token);
  return res;
}

export async function registerUser(payload: {
  username: string;
  password: string;
  display_name: string;
  organization: string;
  role: UserRole;
}): Promise<LoginResponse> {
  const res = await requestJson<LoginResponse>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setStoredToken(res.access_token);
  return res;
}

export async function fetchCurrentUser(): Promise<{ user: AuthUser }> {
  return requestJson<{ user: AuthUser }>("/api/auth/me");
}

export function createClaim(
  payload: CreateClaimPayload
): Promise<{ status: string; claim: ClaimDetail; ledger_block: WriteActionResponse["ledger_block"] }> {
  return requestJson("/api/claims", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchClaimUploads(
  claimId: string,
  signal?: AbortSignal
): Promise<{ claim_id: string; total: number; uploads: ClaimUpload[] }> {
  return requestJson(`/api/claims/${encodeURIComponent(claimId)}/uploads`, { signal });
}

export function getUploadFileUrl(uploadId: number): string {
  return `${API_BASE}/api/uploads/${uploadId}/file`;
}

export async function uploadClaimFile(
  claimId: string,
  formData: FormData
): Promise<{ status: string; upload: ClaimUpload; ledger_block: WriteActionResponse["ledger_block"] }> {
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}/api/claims/${encodeURIComponent(claimId)}/uploads`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  });
  if (!res.ok) {
    const text = await res.text();
    let msg = text || res.statusText;
    try {
      const parsed = JSON.parse(text) as { detail?: string };
      if (parsed.detail) msg = parsed.detail;
    } catch {
      // keep raw
    }
    throw new Error(`API ${res.status}: ${msg}`);
  }
  return (await res.json()) as {
    status: string;
    upload: ClaimUpload;
    ledger_block: WriteActionResponse["ledger_block"];
  };
}

export function reviewUpload(
  uploadId: number,
  payload: { review_status: Exclude<UploadReviewStatus, "pending_review">; reviewer_note: string }
): Promise<{ status: string; upload: ClaimUpload; ledger_block: WriteActionResponse["ledger_block"] }> {
  return requestJson(`/api/uploads/${uploadId}/review`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchClaims(
  params?: {
    verdict?: Verdict;
    min_priority?: number;
    has_overlap?: boolean;
    mine_only?: boolean;
  },
  signal?: AbortSignal
): Promise<ClaimsListResponse> {
  const query = new URLSearchParams();
  if (params?.verdict) query.set("verdict", params.verdict);
  if (params?.min_priority !== undefined) query.set("min_priority", String(params.min_priority));
  if (params?.has_overlap !== undefined) query.set("has_overlap", String(params.has_overlap));
  if (params?.mine_only) query.set("mine_only", "true");
  const qs = query.toString();
  return requestJson<ClaimsListResponse>(`/api/claims${qs ? `?${qs}` : ""}`, { signal });
}

export function fetchClaimDetail(
  claimId: string,
  signal?: AbortSignal
): Promise<ClaimDetail> {
  return requestJson<ClaimDetail>(`/api/claims/${encodeURIComponent(claimId)}`, { signal });
}

export function fetchGmwLayer(
  bbox?: string,
  signal?: AbortSignal
): Promise<GmwFeatureCollection> {
  const qs = bbox ? `?bbox=${encodeURIComponent(bbox)}` : "";
  return requestJson<GmwFeatureCollection>(`/api/layers/gmw${qs}`, { signal });
}

export function prioritizeAudits(
  payload: AuditPrioritizeRequest,
  signal?: AbortSignal
): Promise<AuditPrioritizeResponse> {
  return requestJson<AuditPrioritizeResponse>("/api/audit/prioritize", {
    method: "POST",
    body: JSON.stringify(payload),
    signal,
  });
}

export function submitCommunityEvidence(
  claimId: string,
  payload: { photo_count: number; sapling_count?: number; survival_notes: string }
): Promise<WriteActionResponse> {
  return requestJson<WriteActionResponse>(
    `/api/claims/${encodeURIComponent(claimId)}/community-evidence`,
    { method: "POST", body: JSON.stringify(payload) }
  );
}

export function signoffReconciliation(
  claimId: string,
  auditNote: string
): Promise<WriteActionResponse> {
  return requestJson<WriteActionResponse>(
    `/api/claims/${encodeURIComponent(claimId)}/reconcile-signoff`,
    { method: "POST", body: JSON.stringify({ audit_note: auditNote }) }
  );
}

export function logFieldInspection(
  claimId: string,
  payload: { inspection_notes: string; observed_survival_pct: number }
): Promise<WriteActionResponse> {
  return requestJson<WriteActionResponse>(
    `/api/claims/${encodeURIComponent(claimId)}/field-inspection`,
    { method: "POST", body: JSON.stringify(payload) }
  );
}

export function fetchLedger(signal?: AbortSignal): Promise<LedgerResponse> {
  return requestJson<LedgerResponse>("/api/ledger", { signal });
}

export function verifyLedger(anchoredHash?: string): Promise<LedgerResponse> {
  return requestJson<LedgerResponse>("/api/ledger/verify", {
    method: "POST",
    body: JSON.stringify(anchoredHash ? { anchored_hash: anchoredHash } : {}),
  });
}

export function simulateLedgerTamper(blockIndex?: number): Promise<LedgerResponse> {
  return requestJson<LedgerResponse>("/api/ledger/simulate-tamper", {
    method: "POST",
    body: JSON.stringify(blockIndex !== undefined ? { block_index: blockIndex } : {}),
  });
}

export function resetLedger(): Promise<LedgerResponse> {
  return requestJson<LedgerResponse>("/api/ledger/reset", { method: "POST" });
}

export function fetchValidationSummary(signal?: AbortSignal): Promise<ValidationResponse> {
  return requestJson<ValidationResponse>("/api/validation/summary", { signal });
}

export function runValidationSuite(): Promise<ValidationResponse> {
  return requestJson<ValidationResponse>("/api/validation/run", { method: "POST" });
}

export function recordVerifierDecision(
  claimId: string,
  payload: {
    decision: "Verified" | "Flagged" | "More Evidence Required" | "Dispute Escalated";
    rationale: string;
  },
): Promise<WriteActionResponse> {
  return requestJson<WriteActionResponse>(`/api/claims/${encodeURIComponent(claimId)}/decisions`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function createEvidenceRequest(
  claimId: string,
  payload: { requested_item: string; details: string },
): Promise<WriteActionResponse> {
  return requestJson<WriteActionResponse>(
    `/api/claims/${encodeURIComponent(claimId)}/evidence-requests`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function updateEvidenceRequest(
  claimId: string,
  requestId: number,
  payload: { status: "open" | "submitted" | "resolved"; resolution_note?: string },
): Promise<WriteActionResponse> {
  return requestJson<WriteActionResponse>(
    `/api/claims/${encodeURIComponent(claimId)}/evidence-requests/${requestId}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

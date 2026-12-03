import type {
  AuditPrioritizeRequest,
  AuditPrioritizeResponse,
  ClaimDetail,
  ClaimsListResponse,
  GmwFeatureCollection,
  LedgerResponse,
  ValidationResponse,
  Verdict,
} from "../types/tideproof";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...init?.headers },
    ...init,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API ${res.status}: ${text || res.statusText}`);
  }
  return (await res.json()) as T;
}

export function fetchClaims(
  params?: {
    verdict?: Verdict;
    min_priority?: number;
    has_overlap?: boolean;
  },
  signal?: AbortSignal
): Promise<ClaimsListResponse> {
  const query = new URLSearchParams();
  if (params?.verdict) query.set("verdict", params.verdict);
  if (params?.min_priority !== undefined) query.set("min_priority", String(params.min_priority));
  if (params?.has_overlap !== undefined) query.set("has_overlap", String(params.has_overlap));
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

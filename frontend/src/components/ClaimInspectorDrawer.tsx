import { AlertTriangle, ArrowRight, MapPin, X } from "lucide-react";
import type { ClaimSummary } from "../types/tideproof";
import { VerdictPill } from "./VerdictPill";

interface ClaimInspectorDrawerProps {
  claim: ClaimSummary | null;
  onClose: () => void;
  onOpenVerification: (claimId: string) => void;
}

export function ClaimInspectorDrawer({
  claim,
  onClose,
  onOpenVerification,
}: ClaimInspectorDrawerProps) {
  if (!claim) return null;

  const sufficiencyPct = Math.round(claim.evidence_sufficiency_score * 100);
  const isSufficient = sufficiencyPct >= 55;
  const verdictEdge =
    claim.verdict === "CONSISTENT"
      ? "gemini-edge-consistent"
      : claim.verdict === "CONTRADICTED"
      ? "gemini-edge-contradicted"
      : claim.verdict === "DISPUTED"
      ? "gemini-edge-disputed"
      : "gemini-edge-nyv";

  return (
    <aside
      aria-label="Claim Inspector"
      className={`absolute top-4 right-4 bottom-4 w-96 max-w-[calc(100vw-2rem)] gemini-card ${verdictEdge} rounded-2xl flex flex-col z-20 overflow-hidden`}
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-[#DDE3EA] flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="font-mono-code text-xs text-[#5F6368] tabular-nums">
              {claim.claim_id}
            </span>
            <VerdictPill verdict={claim.verdict} />
            {claim.data_origin === "real_sentinel2" ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#E8F0FE] border border-[#D3E3FD] text-[#1A73E8]">
                Real Sentinel-2 L2A
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#F0F4F9] border border-[#DDE3EA] text-[#5F6368]">
                Synthetic / Demo
              </span>
            )}
            {(claim.pending_uploads_count ?? 0) > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E]">
                {claim.pending_uploads_count} Pending Evidence
              </span>
            )}
          </div>
          <h2 className="text-base font-semibold text-[#0F172A] leading-snug truncate">
            {claim.project_name}
          </h2>
          <p className="text-xs text-[#475569] mt-0.5 truncate">{claim.proponent}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-md text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors"
          aria-label="Close inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="p-5 space-y-5 overflow-y-auto flex-1">
        {/* Overlap Warning */}
        {claim.overlap_ids.length > 0 && (
          <div className="p-3.5 rounded-md bg-[#F5F3FF] border border-[#DDD6FE] flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-[#5B21B6] shrink-0 mt-0.5" />
            <div className="text-xs text-[#5B21B6] leading-relaxed">
              <p className="font-semibold">Spatial Boundary Overlap Detected</p>
              <p className="mt-0.5">
                Intersects with{" "}
                <span className="font-mono-code font-medium">
                  {claim.overlap_ids.join(", ")}
                </span>
                . Boundary adjudication required before credit issuance.
              </p>
            </div>
          </div>
        )}

        {/* Key Metrics Grid */}
        <div className="grid grid-cols-2 gap-3">
          <div className="p-3 rounded-md bg-[#F8FAFC] border border-[#E2E8F0]">
            <p className="text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
              Claimed Area
            </p>
            <p className="text-lg font-semibold text-[#0F172A] tabular-nums mt-0.5">
              {claim.claimed_area_ha.toFixed(2)}{" "}
              <span className="text-xs font-normal text-[#64748B]">ha</span>
            </p>
          </div>
          <div className="p-3 rounded-md bg-[#F8FAFC] border border-[#E2E8F0]">
            <p className="text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
              Planting Year
            </p>
            <p className="text-lg font-semibold text-[#0F172A] tabular-nums mt-0.5">
              {claim.planting_year}
            </p>
          </div>
          <div className="p-3 rounded-md bg-[#F8FAFC] border border-[#E2E8F0]">
            <p className="text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
              Audit Priority
            </p>
            <p className="text-lg font-semibold text-[#0F172A] tabular-nums mt-0.5">
              {claim.priority_score.toFixed(1)}
              <span className="text-xs font-normal text-[#64748B]"> / 100</span>
            </p>
            <p className="text-[10px] text-[#64748B] mt-0.5">
              Inspection Urgency (Higher = Inspect First)
            </p>
          </div>
          <div className="p-3 rounded-md bg-[#F8FAFC] border border-[#E2E8F0]">
            <p className="text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
              Region
            </p>
            <p className="text-sm font-medium text-[#0F172A] mt-1 truncate">
              {claim.region}
            </p>
          </div>
        </div>

        {/* Evidence Sufficiency Score Bar */}
        <div className="p-3.5 rounded-md bg-[#F8FAFC] border border-[#E2E8F0]">
          <div className="flex items-center justify-between text-xs mb-2">
            <div>
              <span className="font-medium text-[#475569] block">Evidence Sufficiency</span>
              <span className="text-[10px] text-[#64748B] block">Satellite Data Quality</span>
            </div>
            <span className="font-semibold text-[#0F172A] tabular-nums">
              {sufficiencyPct}%
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-[#DDE3EA] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                isSufficient ? "bg-[#1A73E8]" : "bg-[#B06000]"
              }`}
              style={{ width: `${sufficiencyPct}%` }}
            />
          </div>
          <p className="text-[11px] text-[#64748B] mt-2 leading-relaxed">
            {isSufficient
              ? "Meets minimum spatial, temporal, and clear-sky thresholds for counterfactual testing."
              : "Capped below 55: plot age, size, cloud cover, or observation count is below the optical verification gate."}
          </p>
        </div>

        {/* Coordinates */}
        <div className="flex items-center gap-2 text-xs text-[#475569]">
          <MapPin className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
          <span>Centroid:</span>
          <span className="font-mono-code tabular-nums text-[#0F172A]">
            {claim.centroid[0].toFixed(4)}°E, {claim.centroid[1].toFixed(4)}°N
          </span>
        </div>
      </div>

      {/* Footer CTA */}
      <div className="px-5 py-3.5 border-t border-[#DDE3EA] bg-[#F0F4F9]/60">
        <button
          type="button"
          onClick={() => onOpenVerification(claim.claim_id)}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-[#1A73E8] hover:bg-[#1557B0] text-white text-sm font-medium transition-colors cursor-pointer shadow-xs"
        >
          <span>Open Full Verification</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );
}

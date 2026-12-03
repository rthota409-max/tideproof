import { useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  FileDown,
  Info,
  Link2,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import {
  createEvidenceRequest,
  fetchClaimDetail,
  fetchClaims,
  fetchLedger,
  recordVerifierDecision,
  signoffReconciliation,
  updateEvidenceRequest,
} from "../api/client";
import type { ClaimDetail, ClaimSummary, UserRole } from "../types/tideproof";
import { VerdictPill } from "../components/VerdictPill";
import { EvidenceUploadsCard } from "../components/EvidenceUploadsCard";
import { exportClaimDossierPdf } from "../utils/exportDossierPdf";

interface ClaimVerificationPageProps {
  selectedClaimId: string;
  onSelectClaim: (claimId: string) => void;
  userRole: UserRole;
  onLedgerUpdated: () => void;
}

type IndexMode = "NDVI" | "MNDWI";

function DataOriginTag({ kind }: { kind: "Observed" | "Inferred" }) {
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium border ${
        kind === "Observed"
          ? "bg-[#F0F4F9] border-[#CBD5E1] text-[#5F6368]"
          : "bg-[#E8F0FE] border-[#D3E3FD] text-[#1A73E8]"
      }`}
    >
      {kind}
    </span>
  );
}

function nearestQuarterLabel(isoDate: string | undefined, availableDates: string[]): string | undefined {
  if (!isoDate || availableDates.length === 0) return undefined;
  const ym = isoDate.slice(0, 7);
  if (availableDates.includes(ym)) return ym;
  const [y, m] = ym.split("-").map(Number);
  const qMonth = m <= 2 ? 1 : m <= 5 ? 4 : m <= 8 ? 7 : 10;
  const candidate = `${y}-${String(qMonth).padStart(2, "0")}`;
  return availableDates.includes(candidate) ? candidate : availableDates[0];
}

export function ClaimVerificationPage({
  selectedClaimId,
  onSelectClaim,
  userRole,
  onLedgerUpdated,
}: ClaimVerificationPageProps) {
  const [claimsList, setClaimsList] = useState<ClaimSummary[]>([]);
  const [detail, setDetail] = useState<ClaimDetail | null>(null);
  const [indexMode, setIndexMode] = useState<IndexMode>("NDVI");
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState<number>(0);
  const [exportingPdf, setExportingPdf] = useState<boolean>(false);

  // Role-based interactive form state
  const [submittingAction, setSubmittingAction] = useState<boolean>(false);
  const [actionToast, setActionToast] = useState<{ message: string; hash: string } | null>(null);
  const [decisionChoice, setDecisionChoice] = useState<
    "Verified" | "Flagged" | "More Evidence Required" | "Dispute Escalated"
  >("Verified");
  const [decisionRationale, setDecisionRationale] = useState<string>("");
  const [reqItem, setReqItem] = useState<string>("");
  const [reqDetails, setReqDetails] = useState<string>("");
  const [pendingOnlyFilter, setPendingOnlyFilter] = useState<boolean>(false);

  const canSubmitEvidence = userRole === "community_user";
  const isAuditor = userRole === "verifier_buyer";
  const isCommunity = userRole === "community_user";

  const detailCacheRef = useRef<Record<string, ClaimDetail>>({});
  const chartSectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchClaims(isCommunity ? { mine_only: true } : undefined, controller.signal)
      .then((res) => setClaimsList(res.claims))
      .catch((err) => {
        if (err instanceof Error && err.name === "AbortError") return;
      });
    return () => controller.abort();
  }, [isCommunity]);

  useEffect(() => {
    const cached = detailCacheRef.current[selectedClaimId];
    if (cached) {
      setDetail(cached);
      setLoading(false);
      setError(null);
      return;
    }

    // Immediately clear stale dossier so previous claim info is never shown
    setDetail(null);
    setLoading(true);
    setError(null);

    const controller = new AbortController();
    fetchClaimDetail(selectedClaimId, controller.signal)
      .then((data) => {
        detailCacheRef.current[selectedClaimId] = data;
        setDetail(data);
        setError(null);
      })
      .catch((err) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Failed to load claim verification");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [selectedClaimId, retryCount]);

  const chartData = useMemo(() => {
    if (!detail) return [];
    return detail.time_series.map((pt) => ({
      date: pt.date,
      claimValue: indexMode === "NDVI" ? pt.claim_ndvi : pt.claim_mndwi,
      controlMean: indexMode === "NDVI" ? pt.control_ndvi_mean : pt.control_mndwi_mean,
      controlIqrRange: indexMode === "NDVI" ? pt.control_ndvi_iqr : undefined,
    }));
  }, [detail, indexMode]);

  const plantingMarker = useMemo(() => {
    if (!detail) return undefined;
    const dates = detail.time_series.map((p) => p.date);
    return nearestQuarterLabel(
      detail.claimed_planting_date ?? `${detail.planting_year}-01-01`,
      dates
    );
  }, [detail]);

  if (loading && !detail) {
    return (
      <div className="max-w-7xl mx-auto px-6 py-8">
        <div className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-8 flex items-center gap-3 text-sm text-[#5F6368]">
          <RefreshCw className="w-4 h-4 animate-spin text-[#1A73E8]" />
          <span>
            Loading verification dossier for{" "}
            <span className="font-mono-code font-medium text-[#1F1F1F]">{selectedClaimId}</span>...
          </span>
        </div>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="max-w-7xl mx-auto px-6 py-8">
        <div className="bg-[#FCE8E6] border border-[#FAD2CF] rounded-lg p-6 flex items-center justify-between gap-4">
          <div className="text-sm text-[#C5221F]">
            {error ?? `Claim dossier unavailable for ${selectedClaimId}.`}
          </div>
          <button
            type="button"
            onClick={() => setRetryCount((c) => c + 1)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white border border-[#FAD2CF] text-xs font-medium text-[#C5221F] hover:bg-[#FFE4E6] cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      </div>
    );
  }

  const stats = detail.statistical_comparison;
  const suff = detail.sufficiency_breakdown;
  const suffScore100 = Math.round(
    suff.score_0_100 ?? detail.evidence_sufficiency_score * 100
  );
  const supportsList =
    detail.verdict_explanation.evidence_supports ?? detail.verdict_explanation.key_signals;
  const cannotEstablishList =
    detail.verdict_explanation.evidence_cannot_establish ?? detail.verdict_explanation.caveats;

  const sufficiencyFactors = [
    { label: "Plot Size (vs. 10m pixels)", value: Math.round(suff.spatial_boundary_clarity * 100) },
    { label: "Restoration Age (months)", value: Math.round(suff.temporal_coverage * 100) },
    { label: "Clear-Sky Coverage", value: Math.round(suff.cloud_free_observation_ratio * 100) },
    { label: "Valid Observations", value: Math.round(suff.control_twin_match_quality * 100) },
  ];

  const deltaClaim = stats.delta_claim ?? stats.post_planting_ndvi_delta;
  const deltaControls = stats.delta_controls_mean ?? 0;

  const selectableClaims = (claimsList.length > 0 ? claimsList : [detail]).filter((c) =>
    pendingOnlyFilter ? (c.pending_uploads_count ?? 0) > 0 : true
  );

  // Simplified, jargon-free view for Community User
  if (isCommunity) {
    return (
      <div className="max-w-5xl mx-auto px-6 py-6 space-y-6">
        <section className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor="community-claim-selector"
                className="text-xs font-medium text-[#5F6368] uppercase tracking-wider"
              >
                My Plot
              </label>
              <select
                id="community-claim-selector"
                value={selectedClaimId}
                onChange={(e) => onSelectClaim(e.target.value)}
                className="px-3 py-1.5 rounded-md border border-[#CBD5E1] bg-white text-sm font-medium text-[#1F1F1F] focus:outline-none focus:border-[#1A73E8] cursor-pointer"
              >
                {(claimsList.length > 0 ? claimsList : [detail]).map((c) => (
                  <option key={c.claim_id} value={c.claim_id}>
                    {c.claim_id} — {c.project_name}
                  </option>
                ))}
              </select>
              <VerdictPill verdict={detail.verdict} />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-3 border-t border-[#DDE3EA] text-xs">
            <div>
              <span className="text-[#5F6368] block">Community / Organization</span>
              <span className="font-medium text-[#1F1F1F] mt-0.5 block">
                {detail.community_name ?? detail.proponent}
              </span>
            </div>
            <div>
              <span className="text-[#5F6368] block">Registered Area</span>
              <span className="font-semibold text-[#1F1F1F] tabular-nums mt-0.5 block">
                {detail.claimed_area_ha.toFixed(2)} ha
              </span>
            </div>
            <div>
              <span className="text-[#5F6368] block">Claimed Planting Date</span>
              <span className="font-semibold text-[#1F1F1F] tabular-nums mt-0.5 block">
                {detail.claimed_planting_date ?? detail.planting_year}
              </span>
            </div>
          </div>

          <p className="text-sm text-[#5F6368] pt-3 border-t border-[#DDE3EA] leading-relaxed">
            {detail.verdict_explanation.summary}
          </p>
        </section>

        {detail.verdict === "NOT YET VERIFIABLE" && (
          <section className="bg-[#FEF7E0] border border-[#FEEFC3] rounded-lg p-5 space-y-2.5">
            <h3 className="text-sm font-semibold text-[#B06000]">
              What Would Make This Verifiable? ({detail.community_name ?? detail.proponent})
            </h3>
            <ul className="space-y-1.5 text-xs text-[#B06000] list-disc pl-4 leading-relaxed">
              {suff.temporal_coverage < 0.6 && (
                <li>
                  Wait until plot reaches 14+ months post-planting so young mangrove canopies emerge above tidal water.
                </li>
              )}
              {suff.cloud_free_observation_ratio < 0.6 && (
                <li>
                  Wait for clearer seasonal skies so satellites can capture cloud-free passes.
                </li>
              )}
              {suff.spatial_boundary_clarity < 0.6 && (
                <li>
                  Plot is smaller than 0.4 ha — upload geotagged ground photos or a boundary walk below to help the auditor verify it.
                </li>
              )}
              {suff.control_twin_match_quality < 0.6 && (
                <li>
                  Attach additional field photos and notebook tallies below to support verification.
                </li>
              )}
            </ul>
          </section>
        )}

        <EvidenceUploadsCard
          claimId={detail.claim_id}
          userRole={userRole}
          allowUpload={true}
          onLedgerUpdated={onLedgerUpdated}
        />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
      {/* Top Selector & Metadata Bar — clean non-overlapping flex/grid */}
      <section className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <label
              htmlFor="claim-selector"
              className="text-xs font-medium text-[#5F6368] uppercase tracking-wider shrink-0"
            >
              Select Claim
            </label>
            <select
              id="claim-selector"
              value={selectedClaimId}
              onChange={(e) => onSelectClaim(e.target.value)}
              className="px-3 py-1.5 rounded-md border border-[#CBD5E1] bg-white text-sm font-medium text-[#1F1F1F] focus:outline-none focus:border-[#1A73E8] cursor-pointer max-w-full sm:max-w-md"
            >
              {(selectableClaims.length > 0 ? selectableClaims : [detail]).map((c) => (
                <option key={c.claim_id} value={c.claim_id}>
                  {c.claim_id} — {c.project_name}
                  {(c.pending_uploads_count ?? 0) > 0 ? ` [${c.pending_uploads_count} pending]` : ""}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 text-xs text-[#5F6368] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={pendingOnlyFilter}
                onChange={(e) => setPendingOnlyFilter(e.target.checked)}
                className="accent-[#1A73E8] w-3.5 h-3.5 cursor-pointer"
              />
              <span>Pending Evidence Only</span>
            </label>
            <div className="flex items-center gap-1.5 shrink-0">
              <VerdictPill verdict={detail.verdict} />
              <DataOriginTag kind="Inferred" />
              {detail.data_origin === "real_sentinel2" ? (
                <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-[#E8F0FE] border border-[#D3E3FD] text-[#1A73E8]">
                  Real Sentinel-2 L2A
                </span>
              ) : detail.stac_metadata ? (
                <span
                  title={`Verified Element84 STAC Scene: ${detail.stac_metadata.scene_id} (${detail.stac_metadata.acquisition_date}) | ${detail.stac_metadata.gmw_citation}`}
                  className="px-2 py-0.5 rounded text-[10px] font-medium bg-[#E6F4EA] border border-[#CEEAD6] text-[#137333]"
                >
                  Real STAC Metadata
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-[#F0F4F9] border border-[#DDE3EA] text-[#5F6368]">
                  Synthetic / Demo
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={exportingPdf}
            onClick={async () => {
              try {
                setExportingPdf(true);
                const ledger = await fetchLedger().catch(() => null);
                await exportClaimDossierPdf(detail, ledger, chartSectionRef.current);
              } finally {
                setExportingPdf(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 shrink-0 self-start lg:self-auto"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>{exportingPdf ? "Exporting..." : "Export Dossier (PDF)"}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-3 border-t border-[#DDE3EA] text-xs">
          <div className="min-w-0">
            <span className="text-[#5F6368] block">Claim ID</span>
            <span className="font-mono-code font-medium text-[#1F1F1F] mt-0.5 block">
              {detail.claim_id}
            </span>
          </div>
          <div className="min-w-0">
            <span className="text-[#5F6368] block">Community / Organization</span>
            <span className="font-medium text-[#1F1F1F] mt-0.5 block truncate">
              {detail.community_name ? `${detail.community_name} · ` : ""}
              {detail.proponent}
            </span>
          </div>
          <div className="min-w-0">
            <span className="text-[#5F6368] flex items-center gap-1.5">
              <span>Area</span>
              <DataOriginTag kind="Observed" />
            </span>
            <span className="font-semibold text-[#1F1F1F] tabular-nums mt-0.5 block">
              {detail.claimed_area_ha.toFixed(2)} ha
            </span>
          </div>
          <div className="min-w-0">
            <span className="text-[#5F6368] block">Claimed Planting Date</span>
            <span className="font-semibold text-[#1F1F1F] tabular-nums mt-0.5 block">
              {detail.claimed_planting_date ?? detail.planting_year}
            </span>
          </div>
        </div>

        <p className="text-sm text-[#5F6368] pt-3 border-t border-[#DDE3EA] leading-relaxed">
          {detail.verdict_explanation.summary}
        </p>
      </section>

      {/* Main Grid: 2/3 Main Column + 1/3 Side Column */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Column */}
        <div className="lg:col-span-2 space-y-6">
          {/* Interactive NDVI & MNDWI Time-Series Chart */}
          <section ref={chartSectionRef} className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-[#1F1F1F]">
                    Sentinel-2 Spectral Trajectory (2018–2025)
                  </h2>
                  <DataOriginTag kind="Observed" />
                </div>
                <p className="text-xs text-[#5F6368] mt-0.5">
                  Claimed plot vs. {stats.matched_control_count} nearest matched coastal control twins
                </p>
              </div>
              <div className="inline-flex rounded-md border border-[#DDE3EA] bg-[#F0F4F9] p-0.5 self-start">
                {(["NDVI", "MNDWI"] as IndexMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setIndexMode(mode)}
                    className={`px-3 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                      indexMode === mode
                        ? "bg-white text-[#1A73E8] border border-[#DDE3EA]"
                        : "text-[#5F6368] hover:text-[#1F1F1F]"
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chartData} margin={{ top: 24, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid stroke="#DDE3EA" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: "#5F6368" }}
                    tickLine={false}
                    axisLine={{ stroke: "#DDE3EA" }}
                    interval={3}
                  />
                  <YAxis
                    domain={indexMode === "NDVI" ? [-0.2, 1.0] : [-1.0, 1.0]}
                    tick={{ fontSize: 11, fill: "#5F6368" }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v: number) => v.toFixed(1)}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#FFFFFF",
                      borderColor: "#DDE3EA",
                      borderRadius: "6px",
                      fontSize: "12px",
                      boxShadow: "none",
                    }}
                  />
                  {plantingMarker && (
                    <ReferenceLine
                      x={plantingMarker}
                      stroke="#1A73E8"
                      strokeDasharray="4 4"
                      label={{
                        value: `Planting: ${detail.planting_year}`,
                        position: "top",
                        fill: "#1A73E8",
                        fontSize: 11,
                      }}
                    />
                  )}
                  {(detail.disturbance_recovery?.events ?? []).map((ev) => (
                    <ReferenceLine
                      key={ev.event_id}
                      x={ev.quarter}
                      stroke="#CBD5E1"
                      strokeDasharray="2 3"
                      label={{
                        value: ev.label.split(" (")[0],
                        position: "insideTopRight",
                        fill: "#94A3B8",
                        fontSize: 10,
                      }}
                    />
                  ))}
                  {indexMode === "NDVI" && (
                    <Area
                      type="monotone"
                      dataKey="controlIqrRange"
                      stroke="none"
                      fill="#94A3B8"
                      fillOpacity={0.18}
                      name="Control Twins IQR"
                      isAnimationActive={false}
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey="controlMean"
                    stroke="#5F6368"
                    strokeWidth={1.5}
                    strokeDasharray="5 4"
                    dot={false}
                    name="Matched Control Mean"
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="claimValue"
                    stroke="#1A73E8"
                    strokeWidth={2.25}
                    dot={false}
                    name="Claimed Plot"
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            <div className="flex flex-wrap items-center gap-5 mt-3 pt-3 border-t border-[#DDE3EA] text-xs text-[#5F6368]">
              <span className="inline-flex items-center gap-2">
                <span className="w-4 h-0.5 bg-[#1A73E8]" />
                <span>Claimed Plot</span>
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="w-4 h-0.5 border-t-2 border-dashed border-[#5F6368]" />
                <span>Matched Control Twins Mean</span>
              </span>
              {indexMode === "NDVI" && (
                <span className="inline-flex items-center gap-2">
                  <span className="w-3 h-2.5 bg-[#94A3B8]/25 border border-[#94A3B8]/40 rounded-xs" />
                  <span>Control Twins IQR</span>
                </span>
              )}
            </div>
          </section>

          {/* Counterfactual Comparison Strip */}
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-4">
              <div className="flex items-center justify-between gap-1">
                <p className="text-[11px] font-medium text-[#5F6368] uppercase tracking-wider">
                  Claim ΔNDVI
                </p>
                <DataOriginTag kind="Observed" />
              </div>
              <p className="text-xl font-semibold text-[#1F1F1F] tabular-nums mt-1.5">
                {deltaClaim > 0 ? "+" : ""}
                {deltaClaim.toFixed(2)}
              </p>
            </div>
            <div className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-4">
              <div className="flex items-center justify-between gap-1">
                <p className="text-[11px] font-medium text-[#5F6368] uppercase tracking-wider">
                  Controls ΔNDVI
                </p>
                <DataOriginTag kind="Inferred" />
              </div>
              <p className="text-xl font-semibold text-[#1F1F1F] tabular-nums mt-1.5">
                {deltaControls > 0 ? "+" : ""}
                {deltaControls.toFixed(2)}
              </p>
            </div>
            <div className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-4">
              <div className="flex items-center justify-between gap-1">
                <p className="text-[11px] font-medium text-[#5F6368] uppercase tracking-wider">
                  Z-Score / Rank
                </p>
                <DataOriginTag kind="Inferred" />
              </div>
              <p className="text-xl font-semibold text-[#1F1F1F] tabular-nums mt-1.5">
                {(stats.z_score ?? 0).toFixed(2)}
                <span className="text-xs font-normal text-[#5F6368]">
                  {" "}
                  ({Math.round(stats.percentile_rank ?? 50)}th)
                </span>
              </p>
            </div>
            <div className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-4">
              <div className="flex items-center justify-between gap-1">
                <p className="text-[11px] font-medium text-[#5F6368] uppercase tracking-wider">
                  Matched Twins
                </p>
                <DataOriginTag kind="Inferred" />
              </div>
              <p className="text-xl font-semibold text-[#1F1F1F] tabular-nums mt-1.5">
                {stats.matched_control_count}{" "}
                <span className="text-xs font-normal text-[#5F6368]">plots</span>
              </p>
            </div>
          </section>

          {/* Two Side-by-Side Evidence Cards */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-5">
              <div className="flex items-center gap-2 mb-3">
                <CheckCircle2 className="w-4 h-4 text-[#1A73E8]" />
                <h3 className="text-sm font-semibold text-[#1F1F1F]">
                  What the evidence supports
                </h3>
              </div>
              <ul className="space-y-2 text-xs text-[#5F6368] leading-relaxed list-disc pl-4">
                {supportsList.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-5">
              <div className="flex items-center gap-2 mb-3">
                <Info className="w-4 h-4 text-[#5F6368]" />
                <h3 className="text-sm font-semibold text-[#1F1F1F]">
                  What the evidence cannot establish
                </h3>
              </div>
              <ul className="space-y-2 text-xs text-[#5F6368] leading-relaxed list-disc pl-4">
                {cannotEstablishList.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          </section>

          {/* Post-Disturbance Canopy Recovery & Survival Estimate */}
          {detail.disturbance_recovery && (
            <section className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-[#1F1F1F]">
                    Cyclone Disturbance &amp; Canopy Survival Estimate
                  </h3>
                  <DataOriginTag kind="Inferred" />
                </div>
                {detail.disturbance_recovery.status === "insufficient_data" ||
                detail.disturbance_recovery.survival_pct_low === null ||
                detail.disturbance_recovery.survival_pct_high === null ? (
                  <span className="text-xs font-medium text-[#5F6368]">
                    Insufficient post-storm observations
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-[#1A73E8] tabular-nums">
                    {detail.disturbance_recovery.survival_pct_low}%–
                    {detail.disturbance_recovery.survival_pct_high}% post-storm retention
                  </span>
                )}
              </div>
              <p className="text-xs text-[#5F6368]">
                Simulated regional storm impact context ({detail.disturbance_recovery.evaluated_event}):
              </p>
              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="p-2.5 rounded-md bg-[#F0F4F9] border border-[#DDE3EA]">
                  <span className="text-[#5F6368] block">Pre-Storm NDVI</span>
                  <span className="font-semibold text-[#1F1F1F] tabular-nums mt-0.5 block">
                    {detail.disturbance_recovery.pre_storm_ndvi !== null
                      ? detail.disturbance_recovery.pre_storm_ndvi.toFixed(2)
                      : "—"}
                  </span>
                </div>
                <div className="p-2.5 rounded-md bg-[#F0F4F9] border border-[#DDE3EA]">
                  <span className="text-[#5F6368] block">Immediate Drop</span>
                  <span className="font-semibold text-[#1F1F1F] tabular-nums mt-0.5 block">
                    {detail.disturbance_recovery.immediate_drop !== null
                      ? `${detail.disturbance_recovery.immediate_drop > 0 ? "+" : ""}${detail.disturbance_recovery.immediate_drop.toFixed(2)}`
                      : "—"}
                  </span>
                </div>
                <div className="p-2.5 rounded-md bg-[#F0F4F9] border border-[#DDE3EA]">
                  <span className="text-[#5F6368] block">Recovery Slope</span>
                  <span className="font-semibold text-[#1F1F1F] tabular-nums mt-0.5 block">
                    {detail.disturbance_recovery.recovery_slope_per_year !== null
                      ? `${detail.disturbance_recovery.recovery_slope_per_year > 0 ? "+" : ""}${detail.disturbance_recovery.recovery_slope_per_year.toFixed(2)} / yr`
                      : "—"}
                  </span>
                </div>
              </div>
            </section>
          )}

          {/* Community Checklist for NOT YET VERIFIABLE claims */}
          {detail.verdict === "NOT YET VERIFIABLE" && (
            <section className="bg-[#FEF7E0] border border-[#FEEFC3] rounded-lg p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#B06000]">
                  What Would Make This Verifiable? ({detail.community_name ?? detail.proponent})
                </h3>
                {canSubmitEvidence && (
                  <a
                    href="#community-evidence-uploads"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-medium cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Upload Field Evidence</span>
                  </a>
                )}
              </div>
              <ul className="space-y-1.5 text-xs text-[#B06000] list-disc pl-4 leading-relaxed">
                {suff.temporal_coverage < 0.6 && (
                  <li>
                    Wait until plot reaches 14+ months post-planting so young mangrove canopies
                    emerge above tidal background noise.
                  </li>
                )}
                {suff.cloud_free_observation_ratio < 0.6 && (
                  <li>
                    Capture at least 6 cloud-free seasonal Sentinel-2 passes (current cloud cover
                    exceeds the 55% observability threshold).
                  </li>
                )}
                {suff.spatial_boundary_clarity < 0.6 && (
                  <li>
                    Plot is below the 0.4 ha 10m-pixel threshold — supplement with geotagged ground
                    photos or a field boundary walk.
                  </li>
                )}
                {suff.control_twin_match_quality < 0.6 && (
                  <li>
                    Collect additional quarterly observations (&ge;16 valid epochs) to stabilize
                    control-twin trend comparison.
                  </li>
                )}
              </ul>
            </section>
          )}

          {actionToast && (
            <div className="p-3 rounded-md bg-[#E6F4EA] border border-[#CEEAD6] text-xs text-[#137333] space-y-0.5">
              <p className="font-semibold">{actionToast.message}</p>
              <p className="font-mono-code text-[11px] break-all">
                SHA-256 Block Hash: {actionToast.hash}
              </p>
            </div>
          )}

          {/* Three-Source Intake Reconciliation */}
          {detail.source_reconciliation && (
            <section className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#1F1F1F]">
                    Three-Source Intake Reconciliation
                  </h3>
                  <p className="text-xs text-[#5F6368] mt-0.5">
                    Cross-checking field logbooks, Forest Dept registry files, and developer spreadsheets.
                  </p>
                </div>
                {detail.source_reconciliation.has_any_discrepancy ? (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-[#FEF7E0] border border-[#FEEFC3] text-[#B06000]">
                    Discrepancies Flagged
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-[#E6F4EA] border border-[#CEEAD6] text-[#137333]">
                    Sources Aligned
                  </span>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#DDE3EA] text-[#5F6368] bg-[#F0F4F9]">
                      <th className="py-2 px-3 font-medium">Source</th>
                      <th className="py-2 px-3 font-medium text-right">Area (ha)</th>
                      <th className="py-2 px-3 font-medium text-right">Sapling Count</th>
                      <th className="py-2 px-3 font-medium text-right">Claimed Planting Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DDE3EA]">
                    {detail.source_reconciliation.sources.map((src) => {
                      const d = detail.source_reconciliation!.discrepancies;
                      return (
                        <tr key={src.source_name}>
                          <td className="py-2.5 px-3 font-medium text-[#1F1F1F]">
                            {src.source_name}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right tabular-nums ${
                              d.area ? "bg-[#FEF7E0] text-[#B06000] font-semibold" : "text-[#5F6368]"
                            }`}
                          >
                            {src.area_hectares.toFixed(2)}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right tabular-nums ${
                              d.sapling_count ? "bg-[#FCE8E6] text-[#C5221F] font-semibold" : "text-[#5F6368]"
                            }`}
                          >
                            {src.sapling_count.toLocaleString()}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right tabular-nums ${
                              d.planting_date ? "bg-[#FEF7E0] text-[#B06000] font-semibold" : "text-[#5F6368]"
                            }`}
                          >
                            {src.claimed_planting_date}
                          </td>
                        </tr>
                      );
                    })}
                    <tr className="bg-[#E8F0FE] font-semibold text-[#1A73E8]">
                      <td className="py-2.5 px-3">Recommended Reconciled</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {detail.source_reconciliation.recommended.area_hectares.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {detail.source_reconciliation.recommended.sapling_count.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {detail.source_reconciliation.recommended.claimed_planting_date}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="p-3 rounded-md bg-[#F0F4F9] border border-[#DDE3EA] space-y-1">
                <p className="text-[11px] font-semibold text-[#1F1F1F] uppercase tracking-wider">
                  Reconciliation Rationale
                </p>
                <ul className="space-y-1 text-xs text-[#5F6368] list-disc pl-4 leading-relaxed">
                  {detail.source_reconciliation.rationale.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>

              {/* Auditor Sign-Off Status & Action */}
              <div className="pt-2 border-t border-[#DDE3EA] flex flex-wrap items-center justify-between gap-3">
                {detail.workflow_state?.reconciliation_signed_off ? (
                  <div className="inline-flex items-center gap-2 text-xs text-[#137333] bg-[#E6F4EA] border border-[#CEEAD6] px-3 py-1.5 rounded-md">
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>
                      Signed Off by {detail.workflow_state.reconciliation_signed_off_by}
                    </span>
                  </div>
                ) : (
                  <span className="text-xs text-[#5F6368]">
                    Pending Field Auditor reconciliation sign-off
                  </span>
                )}

                {isAuditor ? (
                  <button
                    type="button"
                    disabled={submittingAction}
                    onClick={async () => {
                      try {
                        setSubmittingAction(true);
                        const res = await signoffReconciliation(
                          detail.claim_id,
                          "Reconciled area, sapling count, and planting date verified against Forest Dept registry."
                        );
                        detailCacheRef.current[detail.claim_id] = res.claim_detail;
                        setDetail(res.claim_detail);
                        setActionToast({
                          message: `Reconciliation signed off on Block #${res.ledger_block.block_index}`,
                          hash: res.ledger_block.block_hash,
                        });
                        onLedgerUpdated();
                      } finally {
                        setSubmittingAction(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>Sign Off Reconciled Values</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled
                    title="Restricted to Verifier / Buyer role"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#F0F4F9] border border-[#DDE3EA] text-[#94A3B8] text-xs font-medium cursor-not-allowed"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>Sign Off Reconciled Values</span>
                  </button>
                )}
              </div>
            </section>
          )}

          {/* Community Uploaded Evidence & Files (with Verifier Review Controls) */}
          <div id="community-evidence-uploads">
            <EvidenceUploadsCard
              claimId={detail.claim_id}
              userRole={userRole}
              allowUpload={canSubmitEvidence}
              onLedgerUpdated={onLedgerUpdated}
            />
          </div>

          {/* Verifier Decisions & Evidence Requests */}
          <section className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#1F1F1F]">
                  Verifier Decisions &amp; Evidence Requests
                </h3>
                <p className="text-xs text-[#5F6368] mt-0.5">
                  Formal audit determinations and follow-up requests signed to the SHA-256 ledger.
                </p>
              </div>
              <span className="text-xs text-[#5F6368] tabular-nums">
                {(detail.verifier_decisions?.length ?? 0)} decision(s) ·{" "}
                {(detail.evidence_requests?.length ?? 0)} request(s)
              </span>
            </div>

            {isAuditor && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!decisionRationale.trim()) return;
                    try {
                      setSubmittingAction(true);
                      const res = await recordVerifierDecision(detail.claim_id, {
                        decision: decisionChoice,
                        rationale: decisionRationale.trim(),
                      });
                      detailCacheRef.current[detail.claim_id] = res.claim_detail;
                      setDetail(res.claim_detail);
                      setDecisionRationale("");
                      setActionToast({
                        message: `Decision '${decisionChoice}' recorded on Block #${res.ledger_block.block_index}`,
                        hash: res.ledger_block.block_hash,
                      });
                      onLedgerUpdated();
                    } finally {
                      setSubmittingAction(false);
                    }
                  }}
                  className="p-3.5 rounded-md bg-[#F0F4F9] border border-[#DDE3EA] space-y-2.5"
                >
                  <p className="text-xs font-semibold text-[#1F1F1F]">Record Formal Decision</p>
                  <select
                    value={decisionChoice}
                    onChange={(e) =>
                      setDecisionChoice(
                        e.target.value as
                          | "Verified"
                          | "Flagged"
                          | "More Evidence Required"
                          | "Dispute Escalated",
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-[#CBD5E1] bg-white text-xs text-[#1F1F1F]"
                  >
                    <option value="Verified">Verified</option>
                    <option value="Flagged">Flagged</option>
                    <option value="More Evidence Required">More Evidence Required</option>
                    <option value="Dispute Escalated">Dispute Escalated</option>
                  </select>
                  <input
                    type="text"
                    value={decisionRationale}
                    onChange={(e) => setDecisionRationale(e.target.value)}
                    placeholder="Decision rationale for audit dossier..."
                    className="w-full px-2.5 py-1.5 rounded border border-[#CBD5E1] bg-white text-xs"
                    required
                  />
                  <button
                    type="submit"
                    disabled={submittingAction || !decisionRationale.trim()}
                    className="px-3 py-1.5 rounded-md bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    Sign Decision
                  </button>
                </form>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!reqItem.trim() || !reqDetails.trim()) return;
                    try {
                      setSubmittingAction(true);
                      const res = await createEvidenceRequest(detail.claim_id, {
                        requested_item: reqItem.trim(),
                        details: reqDetails.trim(),
                      });
                      detailCacheRef.current[detail.claim_id] = res.claim_detail;
                      setDetail(res.claim_detail);
                      setReqItem("");
                      setReqDetails("");
                      setActionToast({
                        message: `Evidence request issued on Block #${res.ledger_block.block_index}`,
                        hash: res.ledger_block.block_hash,
                      });
                      onLedgerUpdated();
                    } finally {
                      setSubmittingAction(false);
                    }
                  }}
                  className="p-3.5 rounded-md bg-[#F0F4F9] border border-[#DDE3EA] space-y-2.5"
                >
                  <p className="text-xs font-semibold text-[#1F1F1F]">Request Community Evidence</p>
                  <input
                    type="text"
                    value={reqItem}
                    onChange={(e) => setReqItem(e.target.value)}
                    placeholder="Item (e.g. Geotagged boundary walk photo)"
                    className="w-full px-2.5 py-1.5 rounded border border-[#CBD5E1] bg-white text-xs"
                    required
                  />
                  <input
                    type="text"
                    value={reqDetails}
                    onChange={(e) => setReqDetails(e.target.value)}
                    placeholder="Specific instructions for the community..."
                    className="w-full px-2.5 py-1.5 rounded border border-[#CBD5E1] bg-white text-xs"
                    required
                  />
                  <button
                    type="submit"
                    disabled={submittingAction || !reqItem.trim() || !reqDetails.trim()}
                    className="px-3 py-1.5 rounded-md border border-[#1A73E8] text-[#1A73E8] hover:bg-[#E8F0FE] text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    Send Evidence Request
                  </button>
                </form>
              </div>
            )}

            {(detail.verifier_decisions?.length ?? 0) > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-medium text-[#5F6368] uppercase tracking-wider">
                  Recorded Decisions
                </p>
                {detail.verifier_decisions!.map((dec) => (
                  <div
                    key={dec.id}
                    className="p-3 rounded-md bg-[#F0F4F9] border border-[#DDE3EA] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[#1F1F1F]">{dec.decision}</span>
                      <span className="text-[#5F6368]"> — {dec.rationale}</span>
                    </div>
                    <span className="text-[11px] text-[#5F6368] shrink-0">
                      {dec.decided_by_name} · {dec.created_at.slice(0, 10)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {(detail.evidence_requests?.length ?? 0) > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-medium text-[#5F6368] uppercase tracking-wider">
                  Evidence Requests
                </p>
                {detail.evidence_requests!.map((req) => (
                  <div
                    key={req.id}
                    className="p-3 rounded-md bg-[#F0F4F9] border border-[#DDE3EA] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[#1F1F1F]">{req.requested_item}</span>
                      <span className="text-[#5F6368]"> — {req.details}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-white border border-[#CBD5E1] text-[#334155] uppercase">
                        {req.status}
                      </span>
                      {!isAuditor && req.status === "open" && (
                        <button
                          type="button"
                          disabled={submittingAction}
                          onClick={async () => {
                            try {
                              setSubmittingAction(true);
                              const res = await updateEvidenceRequest(detail.claim_id, req.id, {
                                status: "submitted",
                                resolution_note: "Marked submitted by community user.",
                              });
                              detailCacheRef.current[detail.claim_id] = res.claim_detail;
                              setDetail(res.claim_detail);
                              onLedgerUpdated();
                            } finally {
                              setSubmittingAction(false);
                            }
                          }}
                          className="px-2.5 py-1 rounded bg-[#1A73E8] text-white text-[11px] font-medium cursor-pointer"
                        >
                          Mark Submitted
                        </button>
                      )}
                      {isAuditor && req.status !== "resolved" && (
                        <button
                          type="button"
                          disabled={submittingAction}
                          onClick={async () => {
                            try {
                              setSubmittingAction(true);
                              const res = await updateEvidenceRequest(detail.claim_id, req.id, {
                                status: "resolved",
                                resolution_note: "Resolved by verifier.",
                              });
                              detailCacheRef.current[detail.claim_id] = res.claim_detail;
                              setDetail(res.claim_detail);
                              onLedgerUpdated();
                            } finally {
                              setSubmittingAction(false);
                            }
                          }}
                          className="px-2.5 py-1 rounded bg-[#1A73E8] text-white text-[11px] font-medium cursor-pointer"
                        >
                          Resolve
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Side Column */}
        <div className="space-y-6">
          {/* Evidence-Sufficiency Score (0-100) */}
          <section className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-5">
            <div className="flex items-baseline justify-between mb-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-[#1F1F1F]">
                    Evidence-Sufficiency
                  </h2>
                  <DataOriginTag kind="Inferred" />
                </div>
                <span className="text-[10px] text-[#5F6368] block">
                  Satellite Data Quality
                </span>
              </div>
              <span className="text-2xl font-semibold text-[#1F1F1F] tabular-nums">
                {suffScore100}
                <span className="text-xs font-normal text-[#5F6368]"> / 100</span>
              </span>
            </div>

            {suff.cap_reason && (
              <p className="text-[11px] text-[#B06000] bg-[#FEF7E0] border border-[#FEEFC3] rounded px-2.5 py-1.5 mb-3 leading-snug">
                {suff.cap_reason}
              </p>
            )}

            <div className="space-y-3">
              {sufficiencyFactors.map((factor) => (
                <div key={factor.label}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-[#5F6368]">{factor.label}</span>
                    <span className="font-medium text-[#1F1F1F] tabular-nums">
                      {factor.value}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#F0F4F9] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        suffScore100 >= 55 ? "bg-[#1A73E8]" : "bg-[#B06000]"
                      }`}
                      style={{ width: `${factor.value}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Satellite Provenance (Rasterio) — shown for real_sentinel2 claims */}
          {detail.data_origin === "real_sentinel2" && (detail.scene_ids?.length ?? 0) > 0 && (
            <section className="bg-white border border-[#D3E3FD] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#1F1F1F]">
                  Satellite Provenance (Rasterio)
                </h2>
                <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-[#E8F0FE] text-[#1A73E8] border border-[#D3E3FD]">
                  {detail.scene_ids!.length} L2A Scenes
                </span>
              </div>
              <p className="text-[11px] text-[#5F6368]">
                Bands processed: <span className="font-mono-code font-medium">B03, B04, B08, B11, SCL</span> (Element84 EarthSearch STAC).
              </p>
              <div className="max-h-40 overflow-y-auto divide-y divide-[#DDE3EA] border border-[#DDE3EA] rounded text-[11px]">
                {detail.scene_ids!.map((s) => (
                  <div key={s.scene_id} className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <span className="font-mono-code text-[#1F1F1F] truncate">{s.scene_id}</span>
                    <span className="text-[#5F6368] tabular-nums shrink-0">
                      {s.acquisition_date} ({s.cloud_cover_pct.toFixed(1)}%)
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Baseline & Overlap Check */}
          <section className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#1F1F1F]">
                Baseline &amp; Overlap Check
              </h2>
              <DataOriginTag kind="Observed" />
            </div>
            <div className="p-3 rounded-md bg-[#F0F4F9] border border-[#DDE3EA] flex items-center justify-between">
              <span className="text-xs text-[#5F6368]">Pre-Restoration GMW Cover</span>
              <span className="text-sm font-semibold text-[#1F1F1F] tabular-nums">
                {stats.gmw_baseline_overlap_pct.toFixed(1)}%
              </span>
            </div>

            <div className="p-3 rounded-md bg-[#F0F4F9] border border-[#DDE3EA] flex items-center justify-between gap-3">
              <span className="text-xs text-[#5F6368]">Tidal Water Check (MNDWI)</span>
              <span className="text-xs font-medium text-[#1F1F1F] tabular-nums text-right">
                {stats.tidal_water_check_note ??
                  `Matched on baseline MNDWI; ${stats.high_tide_passes_filtered ?? 0} high-tide passes filtered`}
              </span>
            </div>

            {detail.overlap_ids.length > 0 ? (
              <div className="p-3 rounded-md bg-[#F5F3FF] border border-[#DDD6FE] space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#5B21B6]">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Overlapping Claim Detected</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {detail.overlap_ids.map((oid) => (
                    <button
                      key={oid}
                      type="button"
                      onClick={() => onSelectClaim(oid)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-[#DDD6FE] text-xs font-mono-code font-medium text-[#5B21B6] hover:bg-[#EDE9FE] transition-colors cursor-pointer"
                    >
                      <Link2 className="w-3 h-3" />
                      <span>Inspect {oid}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#5F6368]">
                No spatial boundary intersections with other registered claims.
              </p>
            )}
          </section>

          {/* Indicative Carbon Range — Low / Central / High */}
          <section className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#1F1F1F]">
                  Indicative Carbon Range
                </h2>
                <DataOriginTag kind="Inferred" />
              </div>
              <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-[#F0F4F9] text-[#5F6368] border border-[#DDE3EA]">
                Not Certified
              </span>
            </div>

            {detail.indicative_carbon.status === "withheld" ||
            detail.indicative_carbon.estimate_tco2e_low === null ? (
              <div className="p-3 rounded-md bg-[#F0F4F9] border border-[#DDE3EA] space-y-1">
                <p className="text-sm font-semibold text-[#1F1F1F]">Withheld</p>
                <p className="text-xs text-[#5F6368] leading-relaxed">
                  {detail.indicative_carbon.withheld_reason ??
                    "Carbon estimate withheld until verification criteria are met."}
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <div className="p-2.5 rounded-md bg-[#F0F4F9] border border-[#DDE3EA]">
                    <p className="text-[10px] font-medium text-[#5F6368] uppercase">Low</p>
                    <p className="text-sm font-semibold text-[#1F1F1F] tabular-nums mt-0.5">
                      {detail.indicative_carbon.estimate_tco2e_low.toLocaleString()}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-md bg-[#E8F0FE] border border-[#D3E3FD]">
                    <p className="text-[10px] font-medium text-[#1A73E8] uppercase">Central</p>
                    <p className="text-sm font-semibold text-[#1A73E8] tabular-nums mt-0.5">
                      {(detail.indicative_carbon.estimate_tco2e_mid ?? 0).toLocaleString()}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-md bg-[#F0F4F9] border border-[#DDE3EA]">
                    <p className="text-[10px] font-medium text-[#5F6368] uppercase">High</p>
                    <p className="text-sm font-semibold text-[#1F1F1F] tabular-nums mt-0.5">
                      {(detail.indicative_carbon.estimate_tco2e_high ?? 0).toLocaleString()}
                    </p>
                  </div>
                </div>
                <p className="text-[11px] text-[#5F6368]">
                  Allometric biomass + sediment confidence interval in{" "}
                  <span className="font-medium text-[#1F1F1F]">
                    {detail.indicative_carbon.unit}
                  </span>
                  .
                </p>
              </>
            )}

            <ul className="space-y-1.5 text-xs text-[#5F6368] list-disc pl-4 leading-relaxed">
              {detail.indicative_carbon.assumptions.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
            <p className="text-[11px] text-[#5F6368] leading-relaxed border-t border-[#DDE3EA] pt-2.5">
              {detail.indicative_carbon.uncertainty_note}
            </p>
          </section>

          {/* Limitations & Scope */}
          <section className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-5 space-y-2.5">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#5F6368]" />
              <h2 className="text-sm font-semibold text-[#1F1F1F]">
                Limitations &amp; Scope
              </h2>
            </div>
            <ul className="space-y-1.5 text-xs text-[#5F6368] list-disc pl-4 leading-relaxed">
              <li>
                <span className="font-medium text-[#1F1F1F]">Tropical cloud cover:</span> Persistent
                monsoon cloudiness can mask seasonal canopy transitions.
              </li>
              <li>
                <span className="font-medium text-[#1F1F1F]">10m Sentinel-2 resolution:</span> Young
                saplings (&lt;14 months) and narrow strips (&lt;0.4 ha) are subject to mixed-pixel
                tidal water noise.
              </li>
              <li>
                <span className="font-medium text-[#1F1F1F]">Allometric carbon uncertainty:</span>{" "}
                Optical indices cannot directly measure below-ground soil organic carbon.
              </li>
              <li>
                <span className="font-medium text-[#1F1F1F]">Audit intelligence only:</span> TideProof
                prioritizes field verification and is not a legal carbon certification.
              </li>
              <li>
                <span className="font-medium text-[#1F1F1F]">External hash anchoring:</span> A full
                database rebuild by a privileged attacker is only detectable if the head hash was
                previously published/anchored externally.
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

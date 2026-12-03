import { useEffect, useMemo, useState } from "react";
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
import { AlertTriangle, CheckCircle2, Info, Link2 } from "lucide-react";
import { fetchClaimDetail, fetchClaims } from "../api/client";
import type { ClaimDetail, ClaimSummary } from "../types/tideproof";
import { VerdictPill } from "../components/VerdictPill";

interface ClaimVerificationPageProps {
  selectedClaimId: string;
  onSelectClaim: (claimId: string) => void;
}

type IndexMode = "NDVI" | "MNDWI";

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
}: ClaimVerificationPageProps) {
  const [claimsList, setClaimsList] = useState<ClaimSummary[]>([]);
  const [detail, setDetail] = useState<ClaimDetail | null>(null);
  const [indexMode, setIndexMode] = useState<IndexMode>("NDVI");
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchClaims()
      .then((res) => {
        if (!cancelled) setClaimsList(res.claims);
      })
      .catch(() => {
        // Handled by detail fetch if backend is unreachable
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadDetail() {
      try {
        setLoading(true);
        const data = await fetchClaimDetail(selectedClaimId);
        if (!cancelled) {
          setDetail(data);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load claim verification");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadDetail();
    return () => {
      cancelled = true;
    };
  }, [selectedClaimId]);

  const chartData = useMemo(() => {
    if (!detail) return [];
    return detail.time_series.map((pt) => ({
      date: pt.date,
      claimValue: indexMode === "NDVI" ? pt.claim_ndvi : pt.claim_mndwi,
      controlMean: indexMode === "NDVI" ? pt.control_ndvi_mean : pt.control_mndwi_mean,
      controlIqrRange:
        indexMode === "NDVI" ? pt.control_ndvi_iqr : undefined,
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
      <div className="max-w-7xl mx-auto px-6 py-10">
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-8 text-sm text-[#64748B]">
          Loading verification dossier for <span className="font-mono-code">{selectedClaimId}</span>...
        </div>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="max-w-7xl mx-auto px-6 py-10">
        <div className="bg-[#FFF1F2] border border-[#FECDD3] rounded-lg p-6 text-sm text-[#9F1239]">
          {error ?? "Claim dossier unavailable."}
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

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
      {/* Top Selector & Metadata Bar */}
      <section className="bg-white border border-[#E2E8F0] rounded-lg p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <label htmlFor="claim-selector" className="text-xs font-medium text-[#64748B] uppercase tracking-wider shrink-0">
              Select Claim
            </label>
            <select
              id="claim-selector"
              value={selectedClaimId}
              onChange={(e) => onSelectClaim(e.target.value)}
              className="px-3 py-1.5 rounded-md border border-[#CBD5E1] bg-white text-sm font-medium text-[#0F172A] focus:outline-none focus:border-[#0F766E] cursor-pointer"
            >
              {(claimsList.length > 0 ? claimsList : [detail]).map((c) => (
                <option key={c.claim_id} value={c.claim_id}>
                  {c.claim_id} — {c.project_name} ({c.verdict})
                </option>
              ))}
            </select>
            <VerdictPill verdict={detail.verdict} />
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[#475569]">
            <div>
              <span className="text-[#64748B]">Claim ID: </span>
              <span className="font-mono-code font-medium text-[#0F172A]">{detail.claim_id}</span>
            </div>
            <div>
              <span className="text-[#64748B]">Community / Org: </span>
              <span className="font-medium text-[#0F172A]">
                {detail.community_name ? `${detail.community_name} · ` : ""}
                {detail.proponent}
              </span>
            </div>
            <div>
              <span className="text-[#64748B]">Area: </span>
              <span className="font-semibold text-[#0F172A] tabular-nums">
                {detail.claimed_area_ha.toFixed(2)} ha
              </span>
            </div>
            <div>
              <span className="text-[#64748B]">Claimed Planting: </span>
              <span className="font-semibold text-[#0F172A] tabular-nums">
                {detail.claimed_planting_date ?? detail.planting_year}
              </span>
            </div>
          </div>
        </div>
        <p className="text-sm text-[#475569] mt-3 pt-3 border-t border-[#E2E8F0] leading-relaxed">
          {detail.verdict_explanation.summary}
        </p>
      </section>

      {/* Main Grid: 2/3 Main Column + 1/3 Side Column */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Column */}
        <div className="lg:col-span-2 space-y-6">
          {/* Interactive NDVI & MNDWI Time-Series Chart */}
          <section className="bg-white border border-[#E2E8F0] rounded-lg p-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
              <div>
                <h2 className="text-sm font-semibold text-[#0F172A]">
                  Sentinel-2 Spectral Trajectory (2018–2025)
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Claimed plot vs. {stats.matched_control_count} nearest matched coastal control twins
                </p>
              </div>
              <div className="inline-flex rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 self-start">
                {(["NDVI", "MNDWI"] as IndexMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setIndexMode(mode)}
                    className={`px-3 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                      indexMode === mode
                        ? "bg-white text-[#0F766E] border border-[#E2E8F0]"
                        : "text-[#475569] hover:text-[#0F172A]"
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
                  <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: "#64748B" }}
                    tickLine={false}
                    axisLine={{ stroke: "#E2E8F0" }}
                    interval={3}
                  />
                  <YAxis
                    domain={[-0.4, 0.8]}
                    tick={{ fontSize: 11, fill: "#64748B" }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v: number) => v.toFixed(1)}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#FFFFFF",
                      borderColor: "#E2E8F0",
                      borderRadius: "6px",
                      fontSize: "12px",
                      boxShadow: "none",
                    }}
                  />
                  {plantingMarker && (
                    <ReferenceLine
                      x={plantingMarker}
                      stroke="#94A3B8"
                      strokeDasharray="4 4"
                      label={{
                        value: `Planting: ${detail.planting_year}`,
                        position: "top",
                        fill: "#64748B",
                        fontSize: 11,
                      }}
                    />
                  )}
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
                    stroke="#64748B"
                    strokeWidth={1.5}
                    strokeDasharray="5 4"
                    dot={false}
                    name="Matched Control Mean"
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="claimValue"
                    stroke="#0F766E"
                    strokeWidth={2.25}
                    dot={false}
                    name="Claimed Plot"
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            <div className="flex flex-wrap items-center gap-5 mt-3 pt-3 border-t border-[#E2E8F0] text-xs text-[#475569]">
              <span className="inline-flex items-center gap-2">
                <span className="w-4 h-0.5 bg-[#0F766E]" />
                <span>Claimed Plot</span>
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="w-4 h-0.5 border-t-2 border-dashed border-[#64748B]" />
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
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
              <p className="text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
                Claim Change (ΔNDVI)
              </p>
              <p className="text-xl font-semibold text-[#0F172A] tabular-nums mt-1">
                {(stats.delta_claim ?? stats.post_planting_ndvi_delta) >= 0 ? "+" : ""}
                {(stats.delta_claim ?? stats.post_planting_ndvi_delta).toFixed(2)}
              </p>
            </div>
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
              <p className="text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
                Control Twins Change
              </p>
              <p className="text-xl font-semibold text-[#0F172A] tabular-nums mt-1">
                {(stats.delta_controls_mean ?? 0) >= 0 ? "+" : ""}
                {(stats.delta_controls_mean ?? 0).toFixed(2)}
              </p>
            </div>
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
              <p className="text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
                Z-Score / Percentile
              </p>
              <p className="text-xl font-semibold text-[#0F172A] tabular-nums mt-1">
                {(stats.z_score ?? 0).toFixed(2)}
                <span className="text-xs font-normal text-[#64748B]">
                  {" "}
                  ({Math.round(stats.percentile_rank ?? 50)}th)
                </span>
              </p>
            </div>
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
              <p className="text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
                Matched Controls
              </p>
              <p className="text-xl font-semibold text-[#0F172A] tabular-nums mt-1">
                {stats.matched_control_count}{" "}
                <span className="text-xs font-normal text-[#64748B]">twins</span>
              </p>
            </div>
          </section>

          {/* Two Side-by-Side Evidence Cards */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-5">
              <div className="flex items-center gap-2 mb-3">
                <CheckCircle2 className="w-4 h-4 text-[#0F766E]" />
                <h3 className="text-sm font-semibold text-[#0F172A]">
                  What the evidence supports
                </h3>
              </div>
              <ul className="space-y-2 text-xs text-[#475569] leading-relaxed list-disc pl-4">
                {supportsList.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-lg p-5">
              <div className="flex items-center gap-2 mb-3">
                <Info className="w-4 h-4 text-[#64748B]" />
                <h3 className="text-sm font-semibold text-[#0F172A]">
                  What the evidence cannot establish
                </h3>
              </div>
              <ul className="space-y-2 text-xs text-[#475569] leading-relaxed list-disc pl-4">
                {cannotEstablishList.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          </section>
        </div>

        {/* Side Column */}
        <div className="space-y-6">
          {/* Evidence-Sufficiency Score (0-100) */}
          <section className="bg-white border border-[#E2E8F0] rounded-lg p-5">
            <div className="flex items-baseline justify-between mb-4">
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Evidence-Sufficiency Score
              </h2>
              <span className="text-2xl font-semibold text-[#0F172A] tabular-nums">
                {suffScore100}
                <span className="text-xs font-normal text-[#64748B]"> / 100</span>
              </span>
            </div>

            <div className="space-y-3">
              {sufficiencyFactors.map((factor) => (
                <div key={factor.label}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-[#475569]">{factor.label}</span>
                    <span className="font-medium text-[#0F172A] tabular-nums">
                      {factor.value}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#F1F5F9] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        suffScore100 >= 55 ? "bg-[#0F766E]" : "bg-[#D97706]"
                      }`}
                      style={{ width: `${factor.value}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Baseline & Overlap Check */}
          <section className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Baseline &amp; Overlap Check
            </h2>
            <div className="p-3 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-between">
              <span className="text-xs text-[#475569]">Pre-Restoration GMW Cover</span>
              <span className="text-sm font-semibold text-[#0F172A] tabular-nums">
                {stats.gmw_baseline_overlap_pct.toFixed(1)}%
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
              <p className="text-xs text-[#64748B]">
                No spatial boundary intersections with other registered claims.
              </p>
            )}
          </section>

          {/* Indicative Carbon Range */}
          <section className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Indicative Carbon Range
              </h2>
              <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-[#F1F5F9] text-[#475569] border border-[#E2E8F0]">
                Indicative · Not Certified
              </span>
            </div>

            <div className="p-3 rounded-md bg-[#F8FAFC] border border-[#E2E8F0]">
              <p className="text-lg font-semibold text-[#0F172A] tabular-nums">
                {detail.indicative_carbon.estimate_tco2e_low.toLocaleString()} –{" "}
                {detail.indicative_carbon.estimate_tco2e_high.toLocaleString()}{" "}
                <span className="text-xs font-normal text-[#64748B]">
                  {detail.indicative_carbon.unit}
                </span>
              </p>
              <p className="text-xs text-[#64748B] tabular-nums mt-0.5">
                Midpoint: {detail.indicative_carbon.estimate_tco2e_mid.toLocaleString()} tCO2e
              </p>
            </div>

            <ul className="space-y-1.5 text-xs text-[#475569] list-disc pl-4 leading-relaxed">
              {detail.indicative_carbon.assumptions.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
            <p className="text-[11px] text-[#64748B] leading-relaxed border-t border-[#E2E8F0] pt-2.5">
              {detail.indicative_carbon.uncertainty_note}
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

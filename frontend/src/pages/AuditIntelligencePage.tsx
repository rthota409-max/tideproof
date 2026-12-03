import { Fragment, useEffect, useMemo, useState } from "react";
import { ArrowRight, ChevronDown, ChevronRight, ClipboardCheck, SlidersHorizontal } from "lucide-react";
import { fetchClaimDetail, logFieldInspection, prioritizeAudits } from "../api/client";
import type { AuditPrioritizeResponse, ClaimDetail, UserRole, Verdict } from "../types/tideproof";
import { VerdictPill } from "../components/VerdictPill";

interface AuditIntelligencePageProps {
  onOpenVerification: (claimId: string) => void;
  userRole: UserRole;
  onLedgerUpdated: () => void;
}

type QueueFilter =
  | "ALL_PRIORITY"
  | "PENDING_EVIDENCE"
  | "DISPUTED"
  | "NOT YET VERIFIABLE"
  | "CONTRADICTED";

const QUEUE_FILTERS: Array<{ value: QueueFilter; label: string }> = [
  { value: "ALL_PRIORITY", label: "All Priority Queue" },
  { value: "PENDING_EVIDENCE", label: "New Submissions & Pending Evidence" },
  { value: "DISPUTED", label: "Disputed" },
  { value: "NOT YET VERIFIABLE", label: "Not Yet Verifiable" },
  { value: "CONTRADICTED", label: "Contradicted" },
];

export function AuditIntelligencePage({
  onOpenVerification,
  userRole,
  onLedgerUpdated,
}: AuditIntelligencePageProps) {
  const isAuditor = userRole === "verifier_buyer";
  const [inspectTargetId, setInspectTargetId] = useState<string | null>(null);
  const [inspectSurvival, setInspectSurvival] = useState<number>(74);
  const [inspectNotes, setInspectNotes] = useState<string>("");
  const [inspectBusy, setInspectBusy] = useState<boolean>(false);
  const [inspectToast, setInspectToast] = useState<{ message: string; hash: string } | null>(null);
  const [budgetCount, setBudgetCount] = useState<number>(6);
  const [debouncedBudget, setDebouncedBudget] = useState<number>(6);
  const [queueFilter, setQueueFilter] = useState<QueueFilter>("ALL_PRIORITY");
  const [data, setData] = useState<AuditPrioritizeResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detailCache, setDetailCache] = useState<Record<string, ClaimDetail>>({});

  // 150ms debounce on slider changes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedBudget(budgetCount);
    }, 150);
  return () => window.clearTimeout(timer);
  }, [budgetCount]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);

    const verdicts: Verdict[] =
      queueFilter === "ALL_PRIORITY" || queueFilter === "PENDING_EVIDENCE"
        ? ["CONTRADICTED", "DISPUTED", "NOT YET VERIFIABLE", "CONSISTENT"]
        : [queueFilter];

    prioritizeAudits(
      {
        budget_count: debouncedBudget,
        filters: { verdicts },
      },
      controller.signal
    )
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Failed to compute audit queue");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

  return () => controller.abort();
  }, [debouncedBudget, queueFilter]);

  const handleToggleRow = async (claimId: string) => {
    if (expandedId === claimId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(claimId);
    if (!detailCache[claimId]) {
      try {
        const detail = await fetchClaimDetail(claimId);
        setDetailCache((prev) => ({ ...prev, [claimId]: detail }));
      } catch {
        // Keep row expandable even if detail fails
      }
    }
  };

  const disputesPrioritized = useMemo(() => {
    if (!data) return 0;
    return data.ranked_claims.filter((c) => c.verdict === "DISPUTED").length;
  }, [data]);

  const displayedRankedClaims = useMemo(() => {
    const list = data?.ranked_claims ?? [];
    if (queueFilter === "PENDING_EVIDENCE") {
      return [...list].sort(
        (a, b) => (b.pending_uploads_count ?? 0) - (a.pending_uploads_count ?? 0)
      );
    }
    return list;
  }, [data, queueFilter]);

  const summary = data?.verification_value_summary;

  const maxSlider = Math.max(24, data?.total_eligible_claims ?? 24);

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
      {/* Audit Budget Simulator */}
      <section className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-5 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#1A73E8]" />
              <h1 className="text-base font-semibold text-[#1F1F1F]">
                Inspection Planner
              </h1>
            </div>
            <p className="text-xs text-[#5F6368] mt-0.5">
              Optimize finite field inspection capacity across risk, disputed boundaries, and area at stake.
            </p>
          </div>

          <div className="flex items-center gap-4 min-w-[280px]">
            <label htmlFor="budget-slider" className="text-xs font-medium text-[#5F6368] whitespace-nowrap">
              Field Inspection Budget:
            </label>
            <input
              id="budget-slider"
              type="range"
              min={1}
              max={maxSlider}
              value={Math.min(budgetCount, maxSlider)}
              onChange={(e) => setBudgetCount(Number(e.target.value))}
              className="w-full accent-[#1A73E8] cursor-pointer"
            />
            <span className="px-2.5 py-1 rounded-md bg-[#E8F0FE] border border-[#1A73E8]/30 text-xs font-semibold text-[#1A73E8] tabular-nums whitespace-nowrap">
              {budgetCount} {budgetCount === 1 ? "site" : "sites"}
            </span>
          </div>
        </div>

        {/* Compact Live KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-[#DDE3EA]">
          <div className="p-3.5 rounded-md bg-[#F0F4F9] border border-[#DDE3EA]">
            <p className="text-[11px] font-medium text-[#5F6368] uppercase tracking-wider">
              Selected Inspections
            </p>
            <p className="text-xl font-semibold text-[#1F1F1F] tabular-nums mt-1">
              {data?.ranked_claims.length ?? 0}
              <span className="text-xs font-normal text-[#5F6368]">
                {" "}
                / {data?.total_eligible_claims ?? 0} eligible
              </span>
            </p>
          </div>
          <div className="p-3.5 rounded-md bg-[#F0F4F9] border border-[#DDE3EA]">
            <p className="text-[11px] font-medium text-[#5F6368] uppercase tracking-wider">
              Area Covered
            </p>
            <p className="text-xl font-semibold text-[#1F1F1F] tabular-nums mt-1">
              {(summary?.selected_area_ha ?? 0).toFixed(1)}{" "}
              <span className="text-xs font-normal text-[#5F6368]">ha</span>
            </p>
          </div>
          <div className="p-3.5 rounded-md bg-[#F0F4F9] border border-[#DDE3EA]">
            <p className="text-[11px] font-medium text-[#5F6368] uppercase tracking-wider">
              Disputes Prioritized
            </p>
            <p className="text-xl font-semibold text-[#1F1F1F] tabular-nums mt-1">
              {disputesPrioritized}
              <span className="text-xs font-normal text-[#5F6368]">
                {" "}
                ({summary?.high_risk_claims_captured ?? 0} high-risk)
              </span>
            </p>
          </div>
          <div className="p-3.5 rounded-md bg-[#F0F4F9] border border-[#DDE3EA]">
            <p className="text-[11px] font-medium text-[#5F6368] uppercase tracking-wider">
              Verification Value Captured
            </p>
            <p className="text-xl font-semibold text-[#1A73E8] tabular-nums mt-1">
              {(summary?.area_coverage_pct ?? 0).toFixed(1)}%
            </p>
          </div>
        </div>

        {summary?.summary_note && (
          <p className="text-xs text-[#5F6368] leading-relaxed">
            {summary.summary_note}
          </p>
        )}
      </section>

      {/* Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {QUEUE_FILTERS.map((f) => {
            const isActive = queueFilter === f.value;
          return (
              <button
                key={f.value}
                type="button"
                onClick={() => setQueueFilter(f.value)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                  isActive
                    ? "bg-[#E8F0FE] border-[#1A73E8] text-[#1A73E8]"
                    : "bg-white border-[#DDE3EA] text-[#5F6368] hover:bg-[#F0F4F9]"
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
        {loading && <span className="text-xs text-[#5F6368]">Updating queue...</span>}
      </div>

      {error && (
        <div className="p-4 rounded-lg bg-[#FCE8E6] border border-[#FAD2CF] text-xs text-[#C5221F]">
          {error}
        </div>
      )}

      {inspectToast && (
        <div className="p-3.5 rounded-lg bg-[#E6F4EA] border border-[#CEEAD6] text-xs text-[#137333] space-y-0.5">
          <p className="font-semibold">{inspectToast.message}</p>
          <p className="font-mono-code text-[11px] break-all">
            SHA-256 Block Hash: {inspectToast.hash}
          </p>
        </div>
      )}

      {inspectTargetId && isAuditor && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!inspectNotes.trim()) return;
            try {
              setInspectBusy(true);
              const res = await logFieldInspection(inspectTargetId, {
                inspection_notes: inspectNotes.trim(),
                observed_survival_pct: inspectSurvival,
              });
              setDetailCache((prev) => ({ ...prev, [inspectTargetId]: res.claim_detail }));
              setInspectToast({
                message: `Field inspection logged for ${inspectTargetId} on Block #${res.ledger_block.block_index}`,
                hash: res.ledger_block.block_hash,
              });
              setInspectTargetId(null);
              setInspectNotes("");
              onLedgerUpdated();
            } finally {
              setInspectBusy(false);
            }
          }}
          className="bg-white border border-[#1A73E8] rounded-lg p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#1F1F1F]">
              Log Field Inspection — <span className="font-mono-code text-[#1A73E8]">{inspectTargetId}</span>
            </h2>
            <button
              type="button"
              onClick={() => setInspectTargetId(null)}
              className="text-xs text-[#5F6368] hover:text-[#1F1F1F] cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#5F6368] mb-1">
                Observed Survival (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={inspectSurvival}
                onChange={(e) => setInspectSurvival(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded border border-[#CBD5E1] text-xs tabular-nums"
                required
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-[#5F6368] mb-1">
                Ground Inspection Notes
              </label>
              <input
                type="text"
                value={inspectNotes}
                onChange={(e) => setInspectNotes(e.target.value)}
                placeholder="e.g. Verified Rhizophora plots along west creek; boundary markers intact."
                className="w-full px-2.5 py-1.5 rounded border border-[#CBD5E1] text-xs"
                required
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={inspectBusy}
            className="px-3.5 py-1.5 rounded-md bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
          >
            {inspectBusy ? "Signing to Ledger..." : "Save Inspection & Sign SHA-256 Block"}
          </button>
        </form>
      )}

      {/* Ranked Audit Queue Table */}
      <section className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F0F4F9] border-b border-[#DDE3EA] text-[11px] font-medium text-[#5F6368] uppercase tracking-wider">
                <th className="py-3 px-4 w-14">Rank</th>
                <th className="py-3 px-4">Claim &amp; Site</th>
                <th className="py-3 px-4">Verdict</th>
                <th className="py-3 px-4 text-right">Area (ha)</th>
                <th className="py-3 px-4 text-right">Sufficiency</th>
                <th className="py-3 px-4 text-right">Priority</th>
                <th className="py-3 px-4">Why Inspect First</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DDE3EA] text-sm">
              {displayedRankedClaims.map((item) => {
                const isExpanded = expandedId === item.claim_id;
                const detail = detailCache[item.claim_id];
                const suffPct = Math.round(item.evidence_sufficiency_score * 100);

              return (
                  <Fragment key={item.claim_id}>
                    <tr
                      onClick={() => handleToggleRow(item.claim_id)}
                      className="hover:bg-[#F0F4F9] transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-4 font-semibold text-[#1F1F1F] tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5 text-[#5F6368]" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-[#5F6368]" />
                          )}
                          #{item.rank}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-[#1F1F1F]">{item.project_name}</span>
                          {(item.pending_uploads_count ?? 0) > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-[#FEF7E0] border border-[#FEEFC3] text-[#B06000] whitespace-nowrap">
                              {item.pending_uploads_count} pending evidence
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#5F6368] font-mono-code mt-0.5">
                          {item.claim_id} · {item.region}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <VerdictPill verdict={item.verdict} />
                      </td>
                      <td className="py-3.5 px-4 text-right tabular-nums text-[#1F1F1F]">
                        {item.claimed_area_ha.toFixed(2)}
                      </td>
                      <td className="py-3.5 px-4 text-right tabular-nums text-[#5F6368]">
                        {suffPct}%
                      </td>
                      <td className="py-3.5 px-4 text-right tabular-nums font-semibold text-[#1F1F1F]">
                        {item.priority_score.toFixed(1)}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#5F6368] max-w-md">
                        {item.primary_audit_reason}
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="bg-[#F0F4F9]">
                        <td colSpan={7} className="px-6 py-4 border-t border-[#DDE3EA]">
                          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
                            <div className="space-y-2 max-w-3xl">
                              <p className="text-xs font-semibold text-[#1F1F1F] uppercase tracking-wider">
                                Community Restoration Evidence Summary
                              </p>
                              {detail ? (
                                <>
                                  <p className="text-xs text-[#5F6368] leading-relaxed">
                                    <span className="font-medium text-[#1F1F1F]">
                                      {detail.community_name ?? detail.proponent}
                                    </span>{" "}
                                    ({detail.proponent}) — {detail.verdict_explanation.summary}
                                  </p>
                                  <p className="text-xs text-[#5F6368] tabular-nums">
                                    DiD NDVI Effect:{" "}
                                    {detail.statistical_comparison.did_effect_size >= 0 ? "+" : ""}
                                    {detail.statistical_comparison.did_effect_size.toFixed(2)} · GMW
                                    Pre-Restoration Cover:{" "}
                                    {detail.statistical_comparison.gmw_baseline_overlap_pct.toFixed(1)}%
                                  </p>
                                </>
                              ) : (
                                <p className="text-xs text-[#5F6368]">
                                  Loading community evidence summary...
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0 self-start">
                              {isAuditor && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setInspectTargetId(item.claim_id);
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#1A73E8] text-[#1A73E8] hover:bg-[#E8F0FE] text-xs font-medium transition-colors cursor-pointer"
                                >
                                  <ClipboardCheck className="w-3.5 h-3.5" />
                                  <span>Log Field Inspection</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenVerification(item.claim_id);
                                }}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-medium transition-colors cursor-pointer"
                              >
                                <span>Inspect in Claim Verification</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

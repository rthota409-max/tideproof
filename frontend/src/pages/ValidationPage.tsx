import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Play } from "lucide-react";
import { fetchValidationSummary, runValidationSuite } from "../api/client";
import type { ValidationResponse } from "../types/tideproof";
import { VerdictPill } from "../components/VerdictPill";

function formatCi(ci?: [number, number]): string {
  if (!ci) return "";
  return `95% CI: ${(ci[0] * 100).toFixed(1)}%–${(ci[1] * 100).toFixed(1)}%`;
}

export function ValidationPage() {
  const [data, setData] = useState<ValidationResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [running, setRunning] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchValidationSummary(controller.signal)
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Failed to load validation suite");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const handleRerun = async () => {
    try {
      setRunning(true);
      const res = await runValidationSuite();
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Validation run failed");
    } finally {
      setRunning(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="max-w-7xl mx-auto px-6 py-8">
        <div className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-8 text-sm text-[#5F6368]">
          Loading 160-case adversarial stress-test validation suite...
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-7xl mx-auto px-6 py-8">
        <div className="bg-[#FCE8E6] border border-[#FAD2CF] rounded-lg p-6 text-sm text-[#C5221F]">
          {error ?? "Validation suite unavailable."}
        </div>
      </div>
    );
  }

  const m = data.metrics;

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
      {/* Header */}
      <section className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-base font-semibold text-[#1F1F1F]">
            Adversarial Stress Test &amp; Detector Validation
          </h1>
          <p className="text-xs text-[#5F6368] mt-1">
            Evaluates TideProof&apos;s live Python engines against {data.total_cases} adversarial
            synthetic plots (noise, cloud gaps, slivers, partial canopy) and {data.tamper_tests}{" "}
            single-digit SHA-256 ledger edits.
          </p>
        </div>
        <button
          type="button"
          disabled={running}
          onClick={handleRerun}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 self-start"
        >
          <Play className="w-3.5 h-3.5" />
          <span>{running ? "Running Suite..." : "Re-Run Validation Suite"}</span>
        </button>
      </section>

      {/* KPI Strip with 95% Wilson CIs */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-4">
          <p className="text-[11px] font-medium text-[#5F6368] uppercase tracking-wider">
            Macro Precision
          </p>
          <p className="text-2xl font-semibold text-[#1F1F1F] tabular-nums mt-1">
            {(m.precision * 100).toFixed(1)}%
          </p>
          <p className="text-[10px] text-[#5F6368] tabular-nums mt-0.5">
            {formatCi(m.precision_ci_95)}
          </p>
        </div>
        <div className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-4">
          <p className="text-[11px] font-medium text-[#5F6368] uppercase tracking-wider">
            Macro Recall
          </p>
          <p className="text-2xl font-semibold text-[#1F1F1F] tabular-nums mt-1">
            {(m.recall * 100).toFixed(1)}%
          </p>
          <p className="text-[10px] text-[#5F6368] tabular-nums mt-0.5">
            {formatCi(m.recall_ci_95)}
          </p>
        </div>
        <div className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-4">
          <p className="text-[11px] font-medium text-[#5F6368] uppercase tracking-wider">
            Macro F1 Score
          </p>
          <p className="text-2xl font-semibold text-[#1F1F1F] tabular-nums mt-1">
            {((m.f1 ?? 0) * 100).toFixed(1)}%
          </p>
          <p className="text-[10px] text-[#5F6368] tabular-nums mt-0.5">
            {formatCi(m.f1_ci_95)}
          </p>
        </div>
        <div className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-4">
          <p className="text-[11px] font-medium text-[#5F6368] uppercase tracking-wider">
            False Contradiction
          </p>
          <p className="text-2xl font-semibold text-[#1F1F1F] tabular-nums mt-1">
            {((m.false_contradiction_rate ?? m.false_positive_rate) * 100).toFixed(1)}%
          </p>
          <p className="text-[10px] text-[#5F6368] mt-0.5">
            NYV/Consistent → CTD
          </p>
        </div>
        <div className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-4">
          <p className="text-[11px] font-medium text-[#5F6368] uppercase tracking-wider">
            Tamper Detection
          </p>
          <p className="text-2xl font-semibold text-[#1A73E8] tabular-nums mt-1">
            {m.tamper_detection_rate_pct.toFixed(1)}%
          </p>
        </div>
        <div className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-4">
          <p className="text-[11px] font-medium text-[#5F6368] uppercase tracking-wider">
            Overlap Detection
          </p>
          <p className="text-2xl font-semibold text-[#1A73E8] tabular-nums mt-1">
            {m.overlap_detection_rate_pct.toFixed(1)}%
          </p>
        </div>
      </section>

      {/* Confusion Matrix + Per-Detector Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* 4x4 Confusion Matrix */}
        <section className="lg:col-span-2 bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#1F1F1F]">
              Four-Verdict Confusion Matrix ({data.total_cases} cases)
            </h2>
            <span className="text-xs text-[#5F6368] tabular-nums">
              Overall Accuracy: {m.overall_accuracy_pct.toFixed(1)}%
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#DDE3EA] text-[#5F6368]">
                  <th className="py-2.5 px-3 text-left font-medium">Ground Truth \ Predicted</th>
                  {data.verdict_labels.map((lbl) => (
                    <th key={lbl} className="py-2.5 px-3 text-center font-medium">
                      {lbl}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDE3EA]">
                {data.verdict_labels.map((expected) => (
                  <tr key={expected}>
                    <td className="py-3 px-3 font-medium text-[#1F1F1F]">{expected}</td>
                    {data.verdict_labels.map((predicted) => {
                      const val = data.confusion_matrix[expected]?.[predicted] ?? 0;
                      const isDiag = expected === predicted;
                      return (
                        <td
                          key={predicted}
                          className={`py-3 px-3 text-center tabular-nums font-semibold ${
                            isDiag && val > 0
                              ? "bg-[#E6F4EA] text-[#137333]"
                              : !isDiag && val > 0
                              ? "bg-[#FCE8E6] text-[#C5221F]"
                              : "text-[#94A3B8]"
                          }`}
                        >
                          {val}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Per-Detector Breakdown */}
        <section className="space-y-3">
          {data.detectors.map((det) => (
            <div
              key={det.name}
              className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-4 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1F1F1F]">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#1A73E8]" />
                  <span>{det.name}</span>
                </span>
                <span className="text-xs font-semibold text-[#1A73E8] tabular-nums">
                  {det.detection_rate_pct.toFixed(1)}%
                </span>
              </div>
              <p className="text-xs text-[#5F6368] leading-relaxed">{det.summary}</p>
              <p className="text-[11px] text-[#5F6368] tabular-nums">
                Cases tested: {det.cases_tested}
              </p>
            </div>
          ))}
        </section>
      </div>

      {/* Misclassified & Boundary Cases + Known Failure Modes */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DDE3EA] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#1F1F1F]">
              Misclassified &amp; Boundary Cases ({data.misclassified_cases?.length ?? 0})
            </h2>
            <span className="text-xs text-[#5F6368]">
              Honest adversarial edge cases
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F0F4F9] border-b border-[#DDE3EA] text-[#5F6368]">
                  <th className="py-2.5 px-4 font-medium">Test ID</th>
                  <th className="py-2.5 px-4 font-medium">Expected</th>
                  <th className="py-2.5 px-4 font-medium">Predicted</th>
                  <th className="py-2.5 px-4 font-medium">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDE3EA]">
                {(data.misclassified_cases ?? []).map((mc) => (
                  <tr key={mc.test_id}>
                    <td className="py-2.5 px-4 font-mono-code font-medium text-[#1F1F1F]">
                      {mc.test_id}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <VerdictPill verdict={mc.expected} />
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <VerdictPill verdict={mc.predicted} />
                    </td>
                    <td className="py-2.5 px-4 text-[#5F6368]">{mc.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white border border-[#DDE3EA] rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04),0_8px_24px_rgba(26,115,232,0.04)] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#5F6368]" />
            <h2 className="text-sm font-semibold text-[#1F1F1F]">Known Failure Modes</h2>
          </div>
          <ul className="space-y-2 text-xs text-[#5F6368] list-disc pl-4 leading-relaxed">
            {(data.known_failure_modes ?? []).map((mode, idx) => (
              <li key={idx}>{mode}</li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

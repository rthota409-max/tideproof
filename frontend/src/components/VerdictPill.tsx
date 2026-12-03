import type { Verdict } from "../types/tideproof";

export const VERDICT_STYLES: Record<
  Verdict,
  { bg: string; border: string; text: string; mapFill: string; mapStroke: string; label: string }
> = {
  CONSISTENT: {
    bg: "bg-[#E6F4EA]",
    border: "border-[#CEEAD6]",
    text: "text-[#137333]",
    mapFill: "#10B981",
    mapStroke: "#137333",
    label: "Consistent",
  },
  CONTRADICTED: {
    bg: "bg-[#FCE8E6]",
    border: "border-[#FAD2CF]",
    text: "text-[#C5221F]",
    mapFill: "#F43F5E",
    mapStroke: "#C5221F",
    label: "Contradicted",
  },
  "NOT YET VERIFIABLE": {
    bg: "bg-[#FEF7E0]",
    border: "border-[#FEEFC3]",
    text: "text-[#B06000]",
    mapFill: "#F59E0B",
    mapStroke: "#B06000",
    label: "Not Yet Verifiable",
  },
  DISPUTED: {
    bg: "bg-[#F3E8FD]",
    border: "border-[#E9D2FD]",
    text: "text-[#7627BB]",
    mapFill: "#8B5CF6",
    mapStroke: "#7627BB",
    label: "Disputed",
  },
};

export function VerdictPill({ verdict }: { verdict: Verdict }) {
  const style = VERDICT_STYLES[verdict];
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${style.bg} ${style.border} ${style.text}`}
    >
      {verdict}
    </span>
  );
}

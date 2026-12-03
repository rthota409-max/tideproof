import { useState } from "react";
import { Map, FileCheck2, ListChecks } from "lucide-react";
import { IntelligenceMapPage } from "./pages/IntelligenceMapPage";

type NavTab = "map" | "verification" | "audit";

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>("map");
  const [selectedClaimId, setSelectedClaimId] = useState<string>("CLM-2024-001");

  const handleOpenVerification = (claimId: string) => {
    setSelectedClaimId(claimId);
    setActiveTab("verification");
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Understated Top Navigation Bar */}
      <header className="h-14 bg-white border-b border-[#E2E8F0] px-6 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#0F766E]" />
            <span className="text-base font-semibold tracking-tight text-[#0F172A]">
              TideProof
            </span>
            <span className="hidden sm:inline-block text-xs text-[#64748B] border-l border-[#E2E8F0] pl-2.5">
              Mangrove Verification &amp; Audit Intelligence
            </span>
          </div>

          <nav className="flex items-center gap-1" aria-label="Primary Navigation">
            <button
              type="button"
              onClick={() => setActiveTab("map")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-colors cursor-pointer ${
                activeTab === "map"
                  ? "bg-[#F0FDFA] text-[#0F766E]"
                  : "text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9]"
              }`}
            >
              <Map className="w-4 h-4" />
              <span>Intelligence Map</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("verification")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-colors cursor-pointer ${
                activeTab === "verification"
                  ? "bg-[#F0FDFA] text-[#0F766E]"
                  : "text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9]"
              }`}
            >
              <FileCheck2 className="w-4 h-4" />
              <span>Claim Verification</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("audit")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-colors cursor-pointer ${
                activeTab === "audit"
                  ? "bg-[#F0FDFA] text-[#0F766E]"
                  : "text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9]"
              }`}
            >
              <ListChecks className="w-4 h-4" />
              <span>Audit Intelligence</span>
            </button>
          </nav>
        </div>

        <span className="hidden md:inline-block text-xs text-[#64748B]">
          Team EcoVoxels
        </span>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {activeTab === "map" && (
          <IntelligenceMapPage onOpenVerification={handleOpenVerification} />
        )}

        {activeTab === "verification" && (
          <div className="max-w-4xl mx-auto px-6 py-10">
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-6">
              <p className="text-xs font-medium text-[#64748B] uppercase tracking-wider">
                Screen 2 · Claim Verification
              </p>
              <h1 className="text-xl font-semibold text-[#0F172A] mt-1">
                Selected Claim:{" "}
                <span className="font-mono-code text-[#0F766E]">{selectedClaimId}</span>
              </h1>
              <p className="text-sm text-[#475569] mt-2 leading-relaxed">
                Full counterfactual NDVI/MNDWI time-series comparison, sufficiency factor
                breakdown, and indicative carbon bounds will be wired here next.
              </p>
            </div>
          </div>
        )}

        {activeTab === "audit" && (
          <div className="max-w-4xl mx-auto px-6 py-10">
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-6">
              <p className="text-xs font-medium text-[#64748B] uppercase tracking-wider">
                Screen 3 · Audit Intelligence
              </p>
              <h1 className="text-xl font-semibold text-[#0F172A] mt-1">
                Field Audit Prioritizer
              </h1>
              <p className="text-sm text-[#475569] mt-2 leading-relaxed">
                Budget-constrained inspection queue and verification value summary will be
                wired here next.
              </p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;

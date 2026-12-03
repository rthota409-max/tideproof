import { useState } from "react";
import { Map, FileCheck2, ListChecks } from "lucide-react";
import { IntelligenceMapPage } from "./pages/IntelligenceMapPage";
import { ClaimVerificationPage } from "./pages/ClaimVerificationPage";
import { AuditIntelligencePage } from "./pages/AuditIntelligencePage";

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
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === "map"
                  ? "bg-[#F0FDFA] text-[#0F766E]"
                  : "text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9]"
              }`}
            >
              <Map className="w-4 h-4 shrink-0" />
              <span>Intelligence Map</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("verification")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === "verification"
                  ? "bg-[#F0FDFA] text-[#0F766E]"
                  : "text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9]"
              }`}
            >
              <FileCheck2 className="w-4 h-4 shrink-0" />
              <span>Claim Verification</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("audit")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === "audit"
                  ? "bg-[#F0FDFA] text-[#0F766E]"
                  : "text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9]"
              }`}
            >
              <ListChecks className="w-4 h-4 shrink-0" />
              <span>Inspection Planner</span>
            </button>
          </nav>
        </div>

        <span className="hidden lg:inline-block text-[11px] text-[#64748B] bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-1 rounded-md">
          Pre-Cached Synthetic / Demo Data — Pichavaram Coastal Corridor
        </span>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {activeTab === "map" && (
          <IntelligenceMapPage onOpenVerification={handleOpenVerification} />
        )}

        {activeTab === "verification" && (
          <ClaimVerificationPage
            selectedClaimId={selectedClaimId}
            onSelectClaim={setSelectedClaimId}
          />
        )}

        {activeTab === "audit" && (
          <AuditIntelligencePage onOpenVerification={handleOpenVerification} />
        )}
      </main>

      <footer className="bg-white border-t border-[#E2E8F0] px-6 py-2 text-[11px] text-[#64748B] flex items-center justify-between">
        <span>Pre-Cached Synthetic / Demo Data — Pichavaram Coastal Corridor</span>
        <span>TideProof · Team EcoVoxels</span>
      </footer>
    </div>
  );
}

export default App;

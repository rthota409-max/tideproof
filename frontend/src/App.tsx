import { useEffect, useState } from "react";
import {
  ChevronDown,
  FileCheck2,
  FlaskConical,
  ListChecks,
  LogOut,
  Map,
  ShieldCheck,
  User,
} from "lucide-react";
import {
  fetchCurrentUser,
  getStoredToken,
  loginUser,
  setStoredToken,
} from "./api/client";
import type { AuthUser, UserRole } from "./types/tideproof";
import { DEMO_PERSONAS, LoginModal } from "./components/LoginModal";
import { IntelligenceMapPage } from "./pages/IntelligenceMapPage";
import { ClaimVerificationPage } from "./pages/ClaimVerificationPage";
import { AuditTrailPage } from "./pages/AuditTrailPage";
import { ValidationPage } from "./pages/ValidationPage";
import { AuditIntelligencePage } from "./pages/AuditIntelligencePage";

type NavTab = "map" | "verification" | "ledger" | "validation" | "audit";

const ROLE_LABELS: Record<UserRole, string> = {
  community_lead: "Community Lead",
  field_auditor: "Field Auditor",
  carbon_buyer: "Carbon Buyer",
};

export function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [roleMenuOpen, setRoleMenuOpen] = useState<boolean>(false);

  const [activeTab, setActiveTab] = useState<NavTab>("map");
  const [selectedClaimId, setSelectedClaimId] = useState<string>("CLM-2024-001");
  const [ledgerVersion, setLedgerVersion] = useState<number>(0);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }
    fetchCurrentUser()
      .then((res) => setAuthUser(res.user))
      .catch(() => setStoredToken(null))
      .finally(() => setAuthChecking(false));
  }, []);

  const handleOpenVerification = (claimId: string) => {
    setSelectedClaimId(claimId);
    setActiveTab("verification");
  };

  const handleSwitchPersona = async (username: string, password: string) => {
    try {
      const res = await loginUser(username, password);
      setAuthUser(res.user);
      setRoleMenuOpen(false);
    } catch {
      setRoleMenuOpen(false);
    }
  };

  const handleSignOut = () => {
    setStoredToken(null);
    setAuthUser(null);
    setRoleMenuOpen(false);
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center text-sm text-[#64748B]">
        Verifying local session...
      </div>
    );
  }

  if (!authUser) {
    return <LoginModal onSuccess={(user) => setAuthUser(user)} />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Understated Top Navigation Bar */}
      <header className="h-14 bg-white border-b border-[#E2E8F0] px-6 flex items-center justify-between gap-4 shrink-0 relative z-30">
        <div className="flex items-center gap-5 shrink-0 overflow-x-auto">
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#0F766E]" />
            <span className="text-base font-semibold tracking-tight text-[#0F172A]">
              TideProof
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
              onClick={() => setActiveTab("ledger")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === "ledger"
                  ? "bg-[#F0FDFA] text-[#0F766E]"
                  : "text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9]"
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Audit Trail</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("validation")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === "validation"
                  ? "bg-[#F0FDFA] text-[#0F766E]"
                  : "text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9]"
              }`}
            >
              <FlaskConical className="w-4 h-4 shrink-0" />
              <span>Validation</span>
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

        {/* Right Side: Buyer Read-Only Badge + User & 1-Click Role Switcher */}
        <div className="flex items-center gap-2.5 shrink-0 relative">
          {authUser.role === "carbon_buyer" && (
            <span className="hidden lg:inline-block text-[11px] font-medium text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-1 rounded-md whitespace-nowrap">
              Read-Only Due-Diligence View
            </span>
          )}

          <button
            type="button"
            onClick={() => setRoleMenuOpen((o) => !o)}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#E2E8F0] text-xs cursor-pointer"
          >
            <User className="w-3.5 h-3.5 text-[#0F766E]" />
            <span className="font-medium text-[#0F172A] whitespace-nowrap">
              {authUser.display_name}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-white border border-[#E2E8F0] text-[10px] font-medium text-[#475569] whitespace-nowrap">
              {ROLE_LABELS[authUser.role]}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-[#64748B]" />
          </button>

          {roleMenuOpen && (
            <div className="absolute right-0 top-11 w-72 bg-white border border-[#E2E8F0] rounded-lg p-2 z-50 space-y-1">
              <div className="px-2.5 py-1.5 border-b border-[#E2E8F0]">
                <p className="text-[11px] font-semibold text-[#0F172A]">
                  {authUser.display_name}
                </p>
                <p className="text-[11px] text-[#64748B]">{authUser.organization}</p>
              </div>
              <p className="px-2.5 pt-1 text-[10px] font-semibold text-[#64748B] uppercase tracking-wider">
                Switch Role (1-Click Demo)
              </p>
              {DEMO_PERSONAS.map((p) => (
                <button
                  key={p.username}
                  type="button"
                  onClick={() => void handleSwitchPersona(p.username, p.password)}
                  className={`w-full text-left px-2.5 py-1.5 rounded text-xs cursor-pointer flex items-center justify-between ${
                    authUser.role === p.role
                      ? "bg-[#F0FDFA] text-[#0F766E] font-medium"
                      : "text-[#475569] hover:bg-[#F8FAFC]"
                  }`}
                >
                  <span>{p.label}</span>
                  <span className="text-[10px] text-[#64748B]">{p.username}</span>
                </button>
              ))}
              <div className="pt-1 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="w-full text-left px-2.5 py-1.5 rounded text-xs text-[#9F1239] hover:bg-[#FFF1F2] flex items-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}
        </div>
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
            userRole={authUser.role}
            onLedgerUpdated={() => setLedgerVersion((v) => v + 1)}
          />
        )}

        {activeTab === "ledger" && (
          <AuditTrailPage
            userRole={authUser.role}
            ledgerVersion={ledgerVersion}
          />
        )}

        {activeTab === "validation" && <ValidationPage />}

        {activeTab === "audit" && (
          <AuditIntelligencePage
            onOpenVerification={handleOpenVerification}
            userRole={authUser.role}
            onLedgerUpdated={() => setLedgerVersion((v) => v + 1)}
          />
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

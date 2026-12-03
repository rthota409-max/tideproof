import { useEffect, useState } from "react";
import {
  FileCheck2,
  FlaskConical,
  FolderUp,
  ListChecks,
  LogOut,
  Map,
  ShieldCheck,
  User,
} from "lucide-react";
import {
  fetchCurrentUser,
  getStoredToken,
  setStoredToken,
} from "./api/client";
import type { AuthUser, UserRole } from "./types/tideproof";
import { LoginModal } from "./components/LoginModal";
import { IntelligenceMapPage } from "./pages/IntelligenceMapPage";
import { ClaimVerificationPage } from "./pages/ClaimVerificationPage";
import { AuditTrailPage } from "./pages/AuditTrailPage";
import { ValidationPage } from "./pages/ValidationPage";
import { AuditIntelligencePage } from "./pages/AuditIntelligencePage";
import { CommunitySubmissionsPage } from "./pages/CommunitySubmissionsPage";

type NavTab =
  | "submissions"
  | "map"
  | "verification"
  | "ledger"
  | "validation"
  | "audit";

const ROLE_LABELS: Record<UserRole, string> = {
  community_user: "Community User",
  verifier_buyer: "Verifier / Buyer",
};

export function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(true);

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
      .then((res) => {
        setAuthUser(res.user);
        setActiveTab(res.user.role === "community_user" ? "submissions" : "map");
      })
      .catch(() => setStoredToken(null))
      .finally(() => setAuthChecking(false));
  }, []);

  const handleLoginSuccess = (user: AuthUser) => {
    setAuthUser(user);
    setActiveTab(user.role === "community_user" ? "submissions" : "map");
  };

  const handleOpenVerification = (claimId: string) => {
    setSelectedClaimId(claimId);
    setActiveTab("verification");
  };

  const handleSignOut = () => {
    setStoredToken(null);
    setAuthUser(null);
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center text-sm text-[#64748B]">
        Verifying local session...
      </div>
    );
  }

  if (!authUser) {
    return <LoginModal onSuccess={handleLoginSuccess} />;
  }

  const isCommunity = authUser.role === "community_user";

  return (
    <div className="min-h-screen flex flex-col text-[#1F1F1F]">
      {/* Translucent Google Material 3 Top Navigation Bar */}
      <header className="h-14 sticky top-0 z-30 bg-white/85 backdrop-blur-md border-b border-[#DDE3EA] px-4 lg:px-6 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-4 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <span className="w-2.5 h-2.5 rounded-full bg-[#1A73E8]" />
            <span className="text-base font-semibold tracking-tight text-[#1F1F1F]">
              TideProof
            </span>
          </div>

          <nav className="flex items-center gap-1 overflow-x-auto" aria-label="Primary Navigation">
            {isCommunity ? (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab("submissions")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    activeTab === "submissions"
                      ? "bg-[#E8F0FE] text-[#1A73E8]"
                      : "text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F0F4F9]"
                  }`}
                >
                  <FolderUp className="w-3.5 h-3.5 shrink-0" />
                  <span>My Submissions</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("map")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    activeTab === "map"
                      ? "bg-[#E8F0FE] text-[#1A73E8]"
                      : "text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F0F4F9]"
                  }`}
                >
                  <Map className="w-3.5 h-3.5 shrink-0" />
                  <span>Intelligence Map</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("verification")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    activeTab === "verification"
                      ? "bg-[#E8F0FE] text-[#1A73E8]"
                      : "text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F0F4F9]"
                  }`}
                >
                  <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Claim Details &amp; Uploads</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab("map")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    activeTab === "map"
                      ? "bg-[#E8F0FE] text-[#1A73E8]"
                      : "text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F0F4F9]"
                  }`}
                >
                  <Map className="w-3.5 h-3.5 shrink-0" />
                  <span>Intelligence Map</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("verification")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    activeTab === "verification"
                      ? "bg-[#E8F0FE] text-[#1A73E8]"
                      : "text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F0F4F9]"
                  }`}
                >
                  <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Claim Verification</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("ledger")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    activeTab === "ledger"
                      ? "bg-[#E8F0FE] text-[#1A73E8]"
                      : "text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F0F4F9]"
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Audit Trail</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("validation")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    activeTab === "validation"
                      ? "bg-[#E8F0FE] text-[#1A73E8]"
                      : "text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F0F4F9]"
                  }`}
                >
                  <FlaskConical className="w-3.5 h-3.5 shrink-0" />
                  <span>Validation</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("audit")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    activeTab === "audit"
                      ? "bg-[#E8F0FE] text-[#1A73E8]"
                      : "text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F0F4F9]"
                  }`}
                >
                  <ListChecks className="w-3.5 h-3.5 shrink-0" />
                  <span>Inspection Planner</span>
                </button>
              </>
            )}
          </nav>
        </div>

        {/* Minimal Top-Right Account Menu */}
        <div className="flex items-center gap-2 shrink-0">
          {!isCommunity && (
            <span className="hidden xl:inline-block text-[11px] text-[#5F6368] bg-[#F0F4F9] border border-[#DDE3EA] px-3 py-1 rounded-full whitespace-nowrap">
              Verifier / Buyer Workspace — Full Regional Portfolio
            </span>
          )}
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#F0F4F9] border border-[#DDE3EA] text-xs">
            <User className="w-3.5 h-3.5 text-[#1A73E8]" />
            <span className="font-medium text-[#1F1F1F] whitespace-nowrap">
              {authUser.display_name}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-white border border-[#E2E8F0] text-[10px] font-medium text-[#475569] whitespace-nowrap">
              {ROLE_LABELS[authUser.role]}
            </span>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E2E8F0] bg-white hover:bg-[#F1F5F9] text-xs text-[#475569] hover:text-[#0F172A] cursor-pointer whitespace-nowrap"
            title="Sign Out"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {activeTab === "submissions" && isCommunity && (
          <CommunitySubmissionsPage
            user={authUser}
            onSelectClaim={handleOpenVerification}
            onLedgerUpdated={() => setLedgerVersion((v) => v + 1)}
          />
        )}

        {activeTab === "map" && (
          <IntelligenceMapPage
            onOpenVerification={handleOpenVerification}
            user={authUser}
          />
        )}

        {activeTab === "verification" && (
          <ClaimVerificationPage
            selectedClaimId={selectedClaimId}
            onSelectClaim={setSelectedClaimId}
            userRole={authUser.role}
            onLedgerUpdated={() => setLedgerVersion((v) => v + 1)}
          />
        )}

        {activeTab === "ledger" && !isCommunity && (
          <AuditTrailPage
            userRole={authUser.role}
            ledgerVersion={ledgerVersion}
          />
        )}

        {activeTab === "validation" && !isCommunity && <ValidationPage />}

        {activeTab === "audit" && !isCommunity && (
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

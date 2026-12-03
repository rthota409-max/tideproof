import { useState, type FormEvent } from "react";
import { CheckCircle2 } from "lucide-react";
import { loginUser, registerUser } from "../api/client";
import type { AuthUser, UserRole } from "../types/tideproof";

interface LoginModalProps {
  onSuccess: (user: AuthUser) => void;
}

export function LoginModal({ onSuccess }: LoginModalProps) {
  const [role, setRole] = useState<UserRole>("community_user");
  const [mode, setMode] = useState<"signin" | "register">("signin");

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [organization, setOrganization] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      setLoading(true);
      setError(null);
      if (mode === "signin") {
        const res = await loginUser(username, password);
        onSuccess(res.user);
      } else {
        const res = await registerUser({
          username,
          password,
          display_name: displayName,
          organization,
          role,
        });
        onSuccess(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_12%_10%,#E8F0FE_0%,#F4F8FF_45%,#FFFFFF_100%)] grid grid-cols-1 lg:grid-cols-2">
      {/* Left Panel: Google Workspace Editorial Brand Column */}
      <div className="border-b lg:border-b-0 lg:border-r border-[#DDE3EA]/80 px-8 py-12 lg:px-16 flex flex-col justify-between">
        <div className="max-w-md space-y-7 my-auto">
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <span className="w-3 h-3 rounded-full bg-[#1A73E8]" />
              <span className="text-xl font-semibold tracking-tight text-[#1F1F1F]">
                TideProof
              </span>
            </div>
            <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-[#E8F0FE] text-[#1A73E8]">
              Mangrove Verification &amp; Audit Intelligence
            </span>
          </div>

          <div className="space-y-3">
            <h1 className="text-3xl lg:text-[34px] font-semibold tracking-tight text-[#1F1F1F] leading-[1.2]">
              Evidence-driven mangrove restoration verification
            </h1>
            <p className="text-sm text-[#5F6368] leading-relaxed">
              An offline-capable verification workspace built for coastal communities,
              independent auditors, and climate due-diligence teams.
            </p>
          </div>

          <ul className="space-y-4 pt-2">
            <li className="flex items-start gap-3 text-sm text-[#5F6368]">
              <span className="w-6 h-6 rounded-full bg-[#E8F0FE] text-[#1A73E8] inline-flex items-center justify-center shrink-0 mt-0.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
              </span>
              <span>
                <span className="font-medium text-[#1F1F1F]">Counterfactual NDVI:</span>{" "}
                Matches plots against unplanted coastal control twins using Difference-in-Differences.
              </span>
            </li>
            <li className="flex items-start gap-3 text-sm text-[#5F6368]">
              <span className="w-6 h-6 rounded-full bg-[#E8F0FE] text-[#1A73E8] inline-flex items-center justify-center shrink-0 mt-0.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
              </span>
              <span>
                <span className="font-medium text-[#1F1F1F]">Spatial Overlaps:</span>{" "}
                Detects intersecting claim boundaries and pre-existing Global Mangrove Watch canopy.
              </span>
            </li>
            <li className="flex items-start gap-3 text-sm text-[#5F6368]">
              <span className="w-6 h-6 rounded-full bg-[#E8F0FE] text-[#1A73E8] inline-flex items-center justify-center shrink-0 mt-0.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
              </span>
              <span>
                <span className="font-medium text-[#1F1F1F]">Tamper-Evident Ledger:</span>{" "}
                Chains every submission, file checksum, and audit sign-off with SHA-256 hashes.
              </span>
            </li>
          </ul>
        </div>

        <p className="text-xs text-[#5F6368] pt-8">
          Team EcoVoxels · Offline SQLite Verification Platform
        </p>
      </div>

      {/* Right Panel: Clean Material 3 Auth Card */}
      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md gm3-card rounded-3xl p-8 space-y-6">
          {/* 2-Option Segmented Role Selector */}
          <div className="space-y-2">
            <span className="block text-[11px] font-medium text-[#5F6368] uppercase tracking-wider">
              Select Portal Role
            </span>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-[#F0F4F9] border border-[#DDE3EA]">
              <button
                type="button"
                onClick={() => setRole("community_user")}
                className={`py-2 px-3 rounded-full text-xs font-medium transition-all cursor-pointer ${
                  role === "community_user"
                    ? "bg-[#E8F0FE] text-[#1A73E8] shadow-xs"
                    : "text-[#5F6368] hover:text-[#1F1F1F]"
                }`}
              >
                Community User
              </button>
              <button
                type="button"
                onClick={() => setRole("verifier_buyer")}
                className={`py-2 px-3 rounded-full text-xs font-medium transition-all cursor-pointer ${
                  role === "verifier_buyer"
                    ? "bg-[#E8F0FE] text-[#1A73E8] shadow-xs"
                    : "text-[#5F6368] hover:text-[#1F1F1F]"
                }`}
              >
                Verifier / Buyer
              </button>
            </div>
            <p className="text-xs text-[#5F6368]">
              {role === "community_user"
                ? "Submit restoration claims, field photos, and village records."
                : "Audit claims, review uploaded evidence, verify ledger, and export dossiers."}
            </p>
          </div>

          {/* Sign In / Create Account Switch */}
          <div className="flex items-center border-b border-[#DDE3EA]">
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                setError(null);
              }}
              className={`pb-2.5 px-1 mr-6 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
                mode === "signin"
                  ? "border-[#1A73E8] text-[#1A73E8]"
                  : "border-transparent text-[#5F6368] hover:text-[#1F1F1F]"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setError(null);
              }}
              className={`pb-2.5 px-1 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
                mode === "register"
                  ? "border-[#1A73E8] text-[#1A73E8]"
                  : "border-transparent text-[#5F6368] hover:text-[#1F1F1F]"
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "register" && (
              <>
                <div>
                  <label htmlFor="auth-fullname" className="block text-xs font-medium text-[#5F6368] mb-1">
                    Full Name
                  </label>
                  <input
                    id="auth-fullname"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE3EA] bg-[#F0F4F9]/50 text-sm text-[#1F1F1F] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#1A73E8]/30 focus:border-[#1A73E8]"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="auth-org" className="block text-xs font-medium text-[#5F6368] mb-1">
                    Organization / Village
                  </label>
                  <input
                    id="auth-org"
                    type="text"
                    value={organization}
                    onChange={(e) => setOrganization(e.target.value)}
                    placeholder="e.g. Killai Restoration Collective"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE3EA] bg-[#F0F4F9]/50 text-sm text-[#1F1F1F] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#1A73E8]/30 focus:border-[#1A73E8]"
                    required
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="auth-username" className="block text-xs font-medium text-[#5F6368] mb-1">
                Username
              </label>
              <input
                id="auth-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter username"
                autoComplete="username"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE3EA] bg-[#F0F4F9]/50 text-sm text-[#1F1F1F] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#1A73E8]/30 focus:border-[#1A73E8]"
                required
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-[#5F6368] mb-1">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE3EA] bg-[#F0F4F9]/50 text-sm text-[#1F1F1F] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#1A73E8]/30 focus:border-[#1A73E8]"
                required
              />
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-[#FCE8E6] border border-[#FAD2CF] text-xs text-[#C5221F]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-full bg-[#1A73E8] hover:bg-[#1557B0] text-white text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 shadow-xs"
            >
              {loading
                ? mode === "signin"
                  ? "Signing In..."
                  : "Creating Account..."
                : mode === "signin"
                ? "Sign In"
                : "Create Account"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

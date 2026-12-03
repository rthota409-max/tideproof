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
    <div className="min-h-screen bg-[#F8FAFC] grid grid-cols-1 lg:grid-cols-2">
      {/* Left Panel: Editorial Brand Column */}
      <div className="bg-[#F1F5F9] border-b lg:border-b-0 lg:border-r border-[#E2E8F0] px-8 py-12 lg:px-16 flex flex-col justify-between">
        <div className="max-w-md space-y-8 my-auto">
          <div className="flex items-center gap-2.5">
            <span className="w-3 h-3 rounded-full bg-[#0F766E]" />
            <span className="text-xl font-semibold tracking-tight text-[#0F172A]">
              TideProof
            </span>
          </div>

          <div className="space-y-3">
            <h1 className="text-2xl lg:text-3xl font-semibold tracking-tight text-[#0F172A] leading-snug">
              Evidence-driven mangrove restoration verification &amp; audit intelligence
            </h1>
            <p className="text-sm text-[#475569] leading-relaxed">
              An offline-capable verification workspace built for coastal communities,
              independent auditors, and climate due-diligence teams.
            </p>
          </div>

          <ul className="space-y-3.5 pt-2">
            <li className="flex items-start gap-2.5 text-sm text-[#475569]">
              <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
              <span>
                <span className="font-medium text-[#0F172A]">Counterfactual NDVI:</span>{" "}
                Matches plots against unplanted coastal control twins using Difference-in-Differences.
              </span>
            </li>
            <li className="flex items-start gap-2.5 text-sm text-[#475569]">
              <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
              <span>
                <span className="font-medium text-[#0F172A]">Spatial Overlaps:</span>{" "}
                Detects intersecting claim boundaries and pre-existing Global Mangrove Watch canopy.
              </span>
            </li>
            <li className="flex items-start gap-2.5 text-sm text-[#475569]">
              <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
              <span>
                <span className="font-medium text-[#0F172A]">Tamper-Evident Ledger:</span>{" "}
                Chains every submission, file checksum, and audit sign-off with SHA-256 hashes.
              </span>
            </li>
          </ul>
        </div>

        <p className="text-xs text-[#64748B] pt-8">
          Team EcoVoxels · Offline SQLite Verification Platform
        </p>
      </div>

      {/* Right Panel: Clean Auth Card */}
      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md bg-white border border-[#E2E8F0] rounded-lg p-7 space-y-6">
          {/* 2-Option Segmented Role Selector */}
          <div className="space-y-2">
            <span className="block text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
              Select Portal Role
            </span>
            <div className="grid grid-cols-2 gap-2 p-1 rounded-md bg-[#F1F5F9] border border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => setRole("community_user")}
                className={`py-2 px-3 rounded text-xs font-medium transition-colors cursor-pointer ${
                  role === "community_user"
                    ? "bg-white text-[#0F766E] border border-[#E2E8F0]"
                    : "text-[#475569] hover:text-[#0F172A]"
                }`}
              >
                Community User
              </button>
              <button
                type="button"
                onClick={() => setRole("verifier_buyer")}
                className={`py-2 px-3 rounded text-xs font-medium transition-colors cursor-pointer ${
                  role === "verifier_buyer"
                    ? "bg-white text-[#0F766E] border border-[#E2E8F0]"
                    : "text-[#475569] hover:text-[#0F172A]"
                }`}
              >
                Verifier / Buyer
              </button>
            </div>
            <p className="text-xs text-[#64748B]">
              {role === "community_user"
                ? "Submit restoration claims, field photos, and village records."
                : "Audit claims, review uploaded evidence, verify ledger, and export dossiers."}
            </p>
          </div>

          {/* Sign In / Create Account Switch */}
          <div className="flex items-center border-b border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                setError(null);
              }}
              className={`pb-2.5 px-1 mr-6 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
                mode === "signin"
                  ? "border-[#0F766E] text-[#0F172A]"
                  : "border-transparent text-[#64748B] hover:text-[#0F172A]"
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
                  ? "border-[#0F766E] text-[#0F172A]"
                  : "border-transparent text-[#64748B] hover:text-[#0F172A]"
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "register" && (
              <>
                <div>
                  <label htmlFor="auth-fullname" className="block text-xs font-medium text-[#475569] mb-1">
                    Full Name
                  </label>
                  <input
                    id="auth-fullname"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full px-3 py-2 rounded-md border border-[#CBD5E1] text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="auth-org" className="block text-xs font-medium text-[#475569] mb-1">
                    Organization / Village
                  </label>
                  <input
                    id="auth-org"
                    type="text"
                    value={organization}
                    onChange={(e) => setOrganization(e.target.value)}
                    placeholder="e.g. Killai Restoration Collective"
                    className="w-full px-3 py-2 rounded-md border border-[#CBD5E1] text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
                    required
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="auth-username" className="block text-xs font-medium text-[#475569] mb-1">
                Username
              </label>
              <input
                id="auth-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter username"
                autoComplete="username"
                className="w-full px-3 py-2 rounded-md border border-[#CBD5E1] text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
                required
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-[#475569] mb-1">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                className="w-full px-3 py-2 rounded-md border border-[#CBD5E1] text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
                required
              />
            </div>

            {error && (
              <div className="p-2.5 rounded-md bg-[#FFF1F2] border border-[#FECDD3] text-xs text-[#9F1239]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-md bg-[#0F766E] hover:bg-[#115E59] text-white text-sm font-medium transition-colors cursor-pointer disabled:opacity-50"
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

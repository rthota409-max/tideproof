import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Plus, X } from "lucide-react";
import { createClaim, fetchClaims } from "../api/client";
import type { AuthUser, ClaimSummary } from "../types/tideproof";
import { VerdictPill } from "../components/VerdictPill";

interface CommunitySubmissionsPageProps {
  user: AuthUser;
  onSelectClaim: (claimId: string) => void;
  onLedgerUpdated: () => void;
}

export function CommunitySubmissionsPage({
  user,
  onSelectClaim,
  onLedgerUpdated,
}: CommunitySubmissionsPageProps) {
  const [claims, setClaims] = useState<ClaimSummary[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [showModal, setShowModal] = useState<boolean>(false);
  const [siteName, setSiteName] = useState<string>("");
  const [communityName, setCommunityName] = useState<string>(user.organization);
  const [orgName, setOrgName] = useState<string>(user.organization);
  const [plantingDate, setPlantingDate] = useState<string>("2024-11-20");
  const [areaHa, setAreaHa] = useState<string>("8.5");
  const [saplingCount, setSaplingCount] = useState<string>("14000");
  const [centerLat, setCenterLat] = useState<string>("11.4295");
  const [centerLon, setCenterLon] = useState<string>("79.7865");
  const [geojsonText, setGeojsonText] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [toast, setToast] = useState<{ message: string; hash: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchClaims(undefined, controller.signal)
      .then((res) => {
        setClaims(res.claims);
        setError(null);
      })
      .catch((err) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Failed to load claims");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const handleCreateClaim = async (e: FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      setError(null);

      let parsedGeom: Record<string, unknown> | null = null;
      if (geojsonText.trim()) {
        const raw = JSON.parse(geojsonText.trim()) as Record<string, unknown>;
        parsedGeom =
          raw.type === "Feature" && raw.geometry
            ? (raw.geometry as Record<string, unknown>)
            : raw;
      }

      const res = await createClaim({
        site_name: siteName.trim(),
        community_name: communityName.trim(),
        organization_name: orgName.trim(),
        claimed_planting_date: plantingDate,
        area_hectares: Number(areaHa),
        sapling_count: Number(saplingCount),
        community_notes: notes.trim(),
        geometry_geojson: parsedGeom,
        center_lat: parsedGeom ? null : Number(centerLat),
        center_lon: parsedGeom ? null : Number(centerLon),
      });

      const createdSummary: ClaimSummary = {
        claim_id: res.claim.claim_id,
        project_name: res.claim.project_name,
        proponent: res.claim.proponent,
        region: res.claim.region,
        claimed_area_ha: res.claim.claimed_area_ha,
        planting_year: res.claim.planting_year,
        verdict: res.claim.verdict,
        evidence_sufficiency_score: res.claim.evidence_sufficiency_score,
        overlap_ids: res.claim.overlap_ids,
        priority_score: res.claim.priority_score,
        centroid: res.claim.centroid,
        geometry: res.claim.geometry,
        pending_uploads_count: res.claim.pending_uploads_count ?? 0,
        total_uploads_count: res.claim.total_uploads_count ?? 0,
      };
      setClaims((prev) => [createdSummary, ...prev]);
      setShowModal(false);
      setSiteName("");
      setNotes("");
      setGeojsonText("");
      setToast({
        message: `Registered new claim ${res.claim.claim_id} (${res.claim.project_name}) on Block #${res.ledger_block.block_index}`,
        hash: res.ledger_block.block_hash,
      });
      onLedgerUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit new claim");
    } finally {
      setSubmitting(false);
    }
  };

  const unverifiableCount = claims.filter((c) => c.verdict === "NOT YET VERIFIABLE").length;
  const totalUploadsPending = claims.reduce((acc, c) => acc + (c.pending_uploads_count ?? 0), 0);

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
      {/* Header & Summary Strip */}
      <section className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-base font-semibold text-[#0F172A]">
              My Community Submissions
            </h1>
            <p className="text-xs text-[#64748B] mt-0.5">
              Register new mangrove restoration plots, track verification status, and upload field evidence.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-medium transition-colors cursor-pointer self-start"
          >
            <Plus className="w-4 h-4" />
            <span>Submit New Claim</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-[#E2E8F0]">
          <div className="p-3.5 rounded-md bg-[#F8FAFC] border border-[#E2E8F0]">
            <p className="text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
              Registered Plots
            </p>
            <p className="text-xl font-semibold text-[#0F172A] tabular-nums mt-1">
              {claims.length}
            </p>
          </div>
          <div className="p-3.5 rounded-md bg-[#F8FAFC] border border-[#E2E8F0]">
            <p className="text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
              Need Field Evidence
            </p>
            <p className="text-xl font-semibold text-[#92400E] tabular-nums mt-1">
              {unverifiableCount}{" "}
              <span className="text-xs font-normal text-[#64748B]">plots</span>
            </p>
          </div>
          <div className="p-3.5 rounded-md bg-[#F8FAFC] border border-[#E2E8F0]">
            <p className="text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
              Uploads Pending Verifier Review
            </p>
            <p className="text-xl font-semibold text-[#0F766E] tabular-nums mt-1">
              {totalUploadsPending}{" "}
              <span className="text-xs font-normal text-[#64748B]">files</span>
            </p>
          </div>
        </div>
      </section>

      {toast && (
        <div className="p-3.5 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-xs text-[#065F46] space-y-0.5">
          <p className="font-semibold">{toast.message}</p>
          <p className="font-mono-code text-[11px] break-all">
            SHA-256 Block Hash: {toast.hash}
          </p>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-lg bg-[#FFF1F2] border border-[#FECDD3] text-xs text-[#9F1239]">
          {error}
        </div>
      )}

      {/* Claims Table */}
      <section className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
                <th className="py-3 px-4">Claim &amp; Site</th>
                <th className="py-3 px-4">Verdict</th>
                <th className="py-3 px-4 text-right">Area (ha)</th>
                <th className="py-3 px-4 text-right">Sufficiency</th>
                <th className="py-3 px-4 text-right">Uploaded Files</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] text-sm">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-6 px-4 text-xs text-[#64748B]">
                    Loading submissions...
                  </td>
                </tr>
              ) : (
                claims.map((c) => (
                  <tr key={c.claim_id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-[#0F172A]">{c.project_name}</div>
                      <div className="text-xs text-[#64748B] font-mono-code mt-0.5">
                        {c.claim_id} · {c.proponent}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <VerdictPill verdict={c.verdict} />
                    </td>
                    <td className="py-3.5 px-4 text-right tabular-nums text-[#0F172A]">
                      {c.claimed_area_ha.toFixed(2)}
                    </td>
                    <td className="py-3.5 px-4 text-right tabular-nums text-[#475569]">
                      {Math.round(c.evidence_sufficiency_score * 100)}%
                    </td>
                    <td className="py-3.5 px-4 text-right tabular-nums text-xs">
                      <span className="text-[#0F172A] font-medium">
                        {c.total_uploads_count ?? 0}
                      </span>
                      {(c.pending_uploads_count ?? 0) > 0 && (
                        <span className="ml-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E]">
                          {c.pending_uploads_count} pending
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectClaim(c.claim_id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-[#0F766E] text-[#0F766E] hover:bg-[#F0FDFA] text-xs font-medium cursor-pointer"
                      >
                        <span>Details &amp; Uploads</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Submit New Claim Modal */}
      {showModal && (
        <div
          className="fixed inset-0 bg-[#0F172A]/50 z-50 flex items-center justify-center p-4"
          onClick={() => setShowModal(false)}
        >
          <div
            className="bg-white border border-[#E2E8F0] rounded-lg max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
              <h2 className="text-base font-semibold text-[#0F172A]">
                Submit New Restoration Claim
              </h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1 rounded hover:bg-[#F1F5F9] text-[#64748B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateClaim} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Site Name</label>
                  <input
                    type="text"
                    value={siteName}
                    onChange={(e) => setSiteName(e.target.value)}
                    placeholder="e.g. Killai South Creek Plot 4"
                    className="w-full px-3 py-1.5 rounded border border-[#CBD5E1]"
                    required
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Community / SHG</label>
                  <input
                    type="text"
                    value={communityName}
                    onChange={(e) => setCommunityName(e.target.value)}
                    className="w-full px-3 py-1.5 rounded border border-[#CBD5E1]"
                    required
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Organization</label>
                  <input
                    type="text"
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    className="w-full px-3 py-1.5 rounded border border-[#CBD5E1]"
                    required
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">
                    Claimed Planting Date
                  </label>
                  <input
                    type="date"
                    value={plantingDate}
                    onChange={(e) => setPlantingDate(e.target.value)}
                    className="w-full px-3 py-1.5 rounded border border-[#CBD5E1] tabular-nums"
                    required
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Area (hectares)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.1"
                    value={areaHa}
                    onChange={(e) => setAreaHa(e.target.value)}
                    className="w-full px-3 py-1.5 rounded border border-[#CBD5E1] tabular-nums"
                    required
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Sapling Count</label>
                  <input
                    type="number"
                    min="50"
                    value={saplingCount}
                    onChange={(e) => setSaplingCount(e.target.value)}
                    className="w-full px-3 py-1.5 rounded border border-[#CBD5E1] tabular-nums"
                    required
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Center Latitude</label>
                  <input
                    type="number"
                    step="0.0001"
                    value={centerLat}
                    onChange={(e) => setCenterLat(e.target.value)}
                    className="w-full px-3 py-1.5 rounded border border-[#CBD5E1] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Center Longitude</label>
                  <input
                    type="number"
                    step="0.0001"
                    value={centerLon}
                    onChange={(e) => setCenterLon(e.target.value)}
                    className="w-full px-3 py-1.5 rounded border border-[#CBD5E1] tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-[#475569] mb-1">
                  Optional GeoJSON Polygon (overrides Center Lat/Lon)
                </label>
                <textarea
                  rows={2}
                  value={geojsonText}
                  onChange={(e) => setGeojsonText(e.target.value)}
                  placeholder='{"type":"Polygon","coordinates":[[[...]]]}'
                  className="w-full px-3 py-1.5 rounded border border-[#CBD5E1] font-mono-code text-[11px]"
                />
              </div>

              <div>
                <label className="block font-medium text-[#475569] mb-1">Community Notes</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Species planted, tidal channel work, survival observations..."
                  className="w-full px-3 py-1.5 rounded border border-[#CBD5E1]"
                  required
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded border border-[#CBD5E1] text-[#475569] hover:bg-[#F8FAFC] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded bg-[#0F766E] hover:bg-[#115E59] text-white font-medium cursor-pointer disabled:opacity-50"
                >
                  {submitting ? "Registering & Hashing..." : "Submit Claim"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

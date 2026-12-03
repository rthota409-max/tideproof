import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, MapPin, Plus, Upload, X } from "lucide-react";
import { createClaim, fetchClaims, uploadClaimFile } from "../api/client";
import type { AuthUser, ClaimSummary } from "../types/tideproof";
import { VerdictPill } from "../components/VerdictPill";
import { MapAreaPicker } from "../components/MapAreaPicker";

interface CommunitySubmissionsPageProps {
  user: AuthUser;
  onSelectClaim: (claimId: string) => void;
  onLedgerUpdated: () => void;
}

const COASTAL_ZONE_PRESETS = [
  { label: "Killai West Mudflat", lat: "11.4295", lon: "79.7765" },
  { label: "Central Mangrove Fringe", lat: "11.4215", lon: "79.7845" },
  { label: "Pichavaram South Fringe", lat: "11.4145", lon: "79.7825" },
];

export function CommunitySubmissionsPage({
  user,
  onSelectClaim,
  onLedgerUpdated,
}: CommunitySubmissionsPageProps) {
  const [claims, setClaims] = useState<ClaimSummary[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [pageError, setPageError] = useState<string | null>(null);

  const [showModal, setShowModal] = useState<boolean>(false);
  const [siteName, setSiteName] = useState<string>("");
  const [communityName, setCommunityName] = useState<string>(user.organization);
  const [orgName, setOrgName] = useState<string>(user.organization);
  const [plantingDate, setPlantingDate] = useState<string>("2024-11-20");
  const [areaHa, setAreaHa] = useState<string>("8.5");
  const [saplingCount, setSaplingCount] = useState<string>("14000");
  const [centerLat, setCenterLat] = useState<string>("11.4215");
  const [centerLon, setCenterLon] = useState<string>("79.7845");
  const [drawnGeometry, setDrawnGeometry] = useState<Record<string, unknown> | null>(null);
  const [boundaryFile, setBoundaryFile] = useState<File | null>(null);
  const [initialProofFile, setInitialProofFile] = useState<File | null>(null);
  const [notes, setNotes] = useState<string>("");

  const [modalError, setModalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [toast, setToast] = useState<{ message: string; hash: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchClaims({ mine_only: true }, controller.signal)
      .then((res) => {
        setClaims(res.claims);
        setPageError(null);
      })
      .catch((err) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setPageError(err instanceof Error ? err.message : "Failed to load submissions");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const handleCreateClaim = async (e: FormEvent) => {
    e.preventDefault();
    setModalError(null);

    if (siteName.trim().length < 3) {
      setModalError("Site Name must be at least 3 characters.");
      return;
    }
    const parsedArea = Number(areaHa);
    if (!Number.isFinite(parsedArea) || parsedArea <= 0) {
      setModalError("Area (hectares) must be greater than 0.");
      return;
    }
    const parsedSaplings = Number(saplingCount);
    if (!Number.isFinite(parsedSaplings) || parsedSaplings <= 0) {
      setModalError("Sapling Count must be greater than 0.");
      return;
    }
    const parsedLat = Number(centerLat);
    const parsedLon = Number(centerLon);
    if (
      !boundaryFile &&
      (!Number.isFinite(parsedLat) ||
        parsedLat < -90 ||
        parsedLat > 90 ||
        !Number.isFinite(parsedLon) ||
        parsedLon < -180 ||
        parsedLon > 180)
    ) {
      setModalError("Please enter valid Latitude (-90 to 90) and Longitude (-180 to 180).");
      return;
    }

    try {
      setSubmitting(true);

      let parsedGeom: Record<string, unknown> | null = drawnGeometry;
      if (boundaryFile) {
        try {
          const text = await boundaryFile.text();
          const raw = JSON.parse(text) as Record<string, unknown>;
          if (raw.type === "FeatureCollection" && Array.isArray(raw.features) && raw.features[0]) {
            parsedGeom = (raw.features[0] as { geometry: Record<string, unknown> }).geometry;
          } else if (raw.type === "Feature" && raw.geometry) {
            parsedGeom = raw.geometry as Record<string, unknown>;
          } else {
            parsedGeom = raw;
          }
        } catch {
          setModalError("Uploaded boundary file is not valid GeoJSON / JSON.");
          setSubmitting(false);
          return;
        }
      }

      const res = await createClaim({
        site_name: siteName.trim(),
        community_name: communityName.trim(),
        organization_name: orgName.trim(),
        claimed_planting_date: plantingDate,
        area_hectares: parsedArea,
        sapling_count: Math.round(parsedSaplings),
        community_notes: notes.trim(),
        geometry_geojson: parsedGeom,
        center_lat: parsedGeom ? null : parsedLat,
        center_lon: parsedGeom ? null : parsedLon,
      });

      let extraUploads = 0;
      let latestHash = res.ledger_block.block_hash;

      if (initialProofFile) {
        const fd = new FormData();
        fd.append("file", initialProofFile);
        fd.append(
          "category",
          initialProofFile.type.startsWith("image/") ? "field_photo" : "village_notebook"
        );
        fd.append("capture_date", plantingDate);
        fd.append("gps_lat", String(parsedLat));
        fd.append("gps_lon", String(parsedLon));
        fd.append("notes", `Initial evidence attached with ${res.claim.claim_id} registration.`);
        const upRes = await uploadClaimFile(res.claim.claim_id, fd);
        extraUploads = 1;
        latestHash = upRes.ledger_block.block_hash;
      }

      const createdSummary: ClaimSummary = {
        claim_id: res.claim.claim_id,
        owner_username: res.claim.owner_username,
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
        pending_uploads_count: extraUploads,
        total_uploads_count: extraUploads,
      };
      setClaims((prev) => [createdSummary, ...prev]);
      setShowModal(false);
      setSiteName("");
      setNotes("");
      setDrawnGeometry(null);
      setBoundaryFile(null);
      setInitialProofFile(null);
      setModalError(null);
      setToast({
        message: `Registered new claim ${res.claim.claim_id} (${res.claim.project_name}) on Block #${res.ledger_block.block_index}`,
        hash: latestHash,
      });
      onLedgerUpdated();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to submit new claim");
    } finally {
      setSubmitting(false);
    }
  };

  const awaitingEvidenceCount = claims.filter((c) => c.verdict === "NOT YET VERIFIABLE").length;
  const totalUploadedFiles = claims.reduce((acc, c) => acc + (c.total_uploads_count ?? 0), 0);
  const verifiedByAuditorCount = claims.filter((c) => c.verdict === "CONSISTENT").length;

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
      {/* Header & 4 Summary Cards */}
      <section className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold text-[#0F766E] uppercase tracking-wider">
              Community Portal — {user.organization}
            </p>
            <h1 className="text-base font-semibold text-[#0F172A] mt-0.5">
              My Submissions
            </h1>
            <p className="text-xs text-[#64748B] mt-0.5">
              Register your community mangrove plots, upload field photos or notebooks, and track verifier feedback.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setModalError(null);
              setShowModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-medium transition-colors cursor-pointer self-start"
          >
            <Plus className="w-4 h-4" />
            <span>Submit New Claim</span>
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-[#E2E8F0]">
          <div className="p-3.5 rounded-md bg-[#F8FAFC] border border-[#E2E8F0]">
            <p className="text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
              My Registered Plots
            </p>
            <p className="text-xl font-semibold text-[#0F172A] tabular-nums mt-1">
              {claims.length}
            </p>
          </div>
          <div className="p-3.5 rounded-md bg-[#F8FAFC] border border-[#E2E8F0]">
            <p className="text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
              Awaiting More Evidence
            </p>
            <p className="text-xl font-semibold text-[#92400E] tabular-nums mt-1">
              {awaitingEvidenceCount}
            </p>
          </div>
          <div className="p-3.5 rounded-md bg-[#F8FAFC] border border-[#E2E8F0]">
            <p className="text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
              Uploaded Evidence Files
            </p>
            <p className="text-xl font-semibold text-[#0F172A] tabular-nums mt-1">
              {totalUploadedFiles}
            </p>
          </div>
          <div className="p-3.5 rounded-md bg-[#F8FAFC] border border-[#E2E8F0]">
            <p className="text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
              Verified by Auditor
            </p>
            <p className="text-xl font-semibold text-[#0F766E] tabular-nums mt-1">
              {verifiedByAuditorCount}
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

      {pageError && (
        <div className="p-3.5 rounded-lg bg-[#FFF1F2] border border-[#FECDD3] text-xs text-[#9F1239]">
          {pageError}
        </div>
      )}

      {/* My Claims Table */}
      <section className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
                <th className="py-3 px-4">Claim &amp; Site</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Area (ha)</th>
                <th className="py-3 px-4 text-right">Evidence Score</th>
                <th className="py-3 px-4 text-right">Uploaded Files</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] text-sm">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-6 px-4 text-xs text-[#64748B]">
                    Loading your community submissions...
                  </td>
                </tr>
              ) : claims.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 px-4 text-xs text-[#64748B]">
                    No plots registered yet for {user.organization}. Click &ldquo;Submit New Claim&rdquo; above to get started.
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

      {/* Submit New Claim Modal — Zero Raw JSON Trap */}
      {showModal && (
        <div
          className="fixed inset-0 bg-[#0F172A]/50 z-50 flex items-center justify-center p-4"
          onClick={() => setShowModal(false)}
        >
          <div
            className="bg-white border border-[#E2E8F0] rounded-lg max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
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

            <form onSubmit={handleCreateClaim} className="space-y-4 text-xs">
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
                  <p className="text-[10px] text-[#64748B] mt-1">
                    Plots planted &lt; 14 months ago automatically receive Not Yet Verifiable (optical age limit).
                  </p>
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
              </div>

              {/* Interactive Map Area Picker + Coastal Zone Presets + Simple Lat/Lon */}
              <div className="p-3 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-[#0F172A] inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span>Select Plot Area on Map (Pichavaram Estuary)</span>
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {COASTAL_ZONE_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setCenterLat(preset.lat);
                          setCenterLon(preset.lon);
                        }}
                        className="px-2 py-0.5 rounded border border-[#CBD5E1] bg-white hover:border-[#0F766E] hover:text-[#0F766E] text-[11px] cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <MapAreaPicker
                  centerLat={Number(centerLat) || 11.4295}
                  centerLon={Number(centerLon) || 79.7865}
                  areaHa={Number(areaHa) || 8.5}
                  existingClaims={claims}
                  drawnGeometry={drawnGeometry}
                  onCenterChange={(lat, lon) => {
                    setCenterLat(lat.toFixed(5));
                    setCenterLon(lon.toFixed(5));
                  }}
                  onDrawnPolygonChange={(geom, computedAreaHa, centroid) => {
                    setDrawnGeometry(geom);
                    if (computedAreaHa !== undefined) {
                      setAreaHa(String(computedAreaHa));
                    }
                    if (centroid) {
                      setCenterLon(String(centroid[0]));
                      setCenterLat(String(centroid[1]));
                    }
                  }}
                />

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-[#475569] mb-1">Center Latitude</label>
                    <input
                      type="number"
                      step="0.0001"
                      value={centerLat}
                      onChange={(e) => setCenterLat(e.target.value)}
                      className="w-full px-3 py-1.5 rounded border border-[#CBD5E1] bg-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#475569] mb-1">Center Longitude</label>
                    <input
                      type="number"
                      step="0.0001"
                      value={centerLon}
                      onChange={(e) => setCenterLon(e.target.value)}
                      className="w-full px-3 py-1.5 rounded border border-[#CBD5E1] bg-white tabular-nums"
                    />
                  </div>
                </div>
              </div>

              {/* Optional .geojson Boundary Upload + Optional Initial Photo/Notebook */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] space-y-1">
                  <label className="block font-medium text-[#475569]">
                    Optional Boundary (.geojson)
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[#0F766E] font-medium cursor-pointer hover:underline">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{boundaryFile ? boundaryFile.name : "Choose .geojson file"}</span>
                    <input
                      type="file"
                      accept=".geojson,.json"
                      onChange={(e) => setBoundaryFile(e.target.files?.[0] ?? null)}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="p-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] space-y-1">
                  <label className="block font-medium text-[#475569]">
                    Optional Field Photo / Notebook
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[#0F766E] font-medium cursor-pointer hover:underline">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{initialProofFile ? initialProofFile.name : "Attach initial proof"}</span>
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,.pdf,.csv,.xlsx"
                      onChange={(e) => setInitialProofFile(e.target.files?.[0] ?? null)}
                      className="hidden"
                    />
                  </label>
                </div>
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

              {/* In-modal error display (never hidden behind overlay) */}
              {modalError && (
                <div className="p-2.5 rounded-md bg-[#FFF1F2] border border-[#FECDD3] text-xs text-[#9F1239]">
                  {modalError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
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

import { useEffect, useState, type DragEvent, type FormEvent } from "react";
import {
  CheckCircle2,
  Download,
  FileText,
  Image as ImageIcon,
  MessageSquareWarning,
  Upload,
  X,
} from "lucide-react";
import {
  fetchClaimUploads,
  getUploadFileUrl,
  reviewUpload,
  uploadClaimFile,
} from "../api/client";
import type {
  ClaimUpload,
  UploadCategory,
  UploadReviewStatus,
  UserRole,
} from "../types/tideproof";

interface EvidenceUploadsCardProps {
  claimId: string;
  userRole: UserRole;
  allowUpload?: boolean;
  onLedgerUpdated: () => void;
}

const CATEGORY_LABELS: Record<UploadCategory, string> = {
  field_photo: "Field Photo",
  village_notebook: "Village Notebook",
  forest_dept_record: "Forest Dept Record",
  consultant_sheet: "Consultant Sheet",
  boundary_geojson: "Boundary GeoJSON",
};

function ReviewStatusPill({ status }: { status: UploadReviewStatus }) {
  if (status === "verified") {
    return (
      <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46]">
        Verified
      </span>
    );
  }
  if (status === "needs_clarification") {
    return (
      <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#FFF1F2] border border-[#FECDD3] text-[#9F1239]">
        Needs Clarification
      </span>
    );
  }
  return (
    <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E]">
      Pending Review
    </span>
  );
}

export function EvidenceUploadsCard({
  claimId,
  userRole,
  allowUpload = true,
  onLedgerUpdated,
}: EvidenceUploadsCardProps) {
  const isVerifier = userRole === "verifier_buyer";
  const canUpload = allowUpload && userRole === "community_user";

  const [uploads, setUploads] = useState<ClaimUpload[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Upload form state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [category, setCategory] = useState<UploadCategory>("field_photo");
  const [captureDate, setCaptureDate] = useState<string>("2025-02-15");
  const [gpsLat, setGpsLat] = useState<string>("");
  const [gpsLon, setGpsLon] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [uploading, setUploading] = useState<boolean>(false);
  const [uploadToast, setUploadToast] = useState<{ message: string; hash: string } | null>(null);

  // Verifier review state
  const [reviewingId, setReviewingId] = useState<number | null>(null);
  const [reviewNote, setReviewNote] = useState<string>("");
  const [reviewBusy, setReviewBusy] = useState<boolean>(false);

  // Lightbox image preview
  const [lightboxUpload, setLightboxUpload] = useState<ClaimUpload | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetchClaimUploads(claimId, controller.signal)
      .then((res) => {
        setUploads(res.uploads);
        setError(null);
      })
      .catch((err) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Failed to load uploads");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [claimId]);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) setSelectedFile(file);
  };

  const handleUploadSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFile || !notes.trim()) return;

    const fd = new FormData();
    fd.append("file", selectedFile);
    fd.append("category", category);
    fd.append("capture_date", captureDate);
    fd.append("notes", notes.trim());
    if (gpsLat.trim()) fd.append("gps_lat", gpsLat.trim());
    if (gpsLon.trim()) fd.append("gps_lon", gpsLon.trim());

    try {
      setUploading(true);
      setError(null);
      const res = await uploadClaimFile(claimId, fd);
      setUploads((prev) => [res.upload, ...prev]);
      setSelectedFile(null);
      setNotes("");
      setGpsLat("");
      setGpsLon("");
      setUploadToast({
        message: `Uploaded '${res.upload.filename}' and signed Block #${res.ledger_block.block_index}`,
        hash: res.ledger_block.block_hash,
      });
      onLedgerUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleReviewSubmit = async (
    uploadId: number,
    status: "verified" | "needs_clarification"
  ) => {
    const noteToSave =
      reviewNote.trim() ||
      (status === "verified" ? "Verified against claim boundary & date." : "Please provide clearer GPS/date metadata.");
    try {
      setReviewBusy(true);
      const res = await reviewUpload(uploadId, {
        review_status: status,
        reviewer_note: noteToSave,
      });
      setUploads((prev) => prev.map((u) => (u.id === uploadId ? res.upload : u)));
      setReviewingId(null);
      setReviewNote("");
      setUploadToast({
        message: `Review recorded (${status}) on Block #${res.ledger_block.block_index}`,
        hash: res.ledger_block.block_hash,
      });
      onLedgerUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Review failed");
    } finally {
      setReviewBusy(false);
    }
  };

  return (
    <section className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#0F172A]">
            Community Uploaded Evidence &amp; Files
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            Local files hashed with SHA-256 and anchored to the tamper-evident audit ledger.
          </p>
        </div>
        <span className="text-xs font-medium text-[#64748B] tabular-nums">
          {uploads.length} {uploads.length === 1 ? "file" : "files"}
        </span>
      </div>

      {uploadToast && (
        <div className="p-3 rounded-md bg-[#ECFDF5] border border-[#A7F3D0] text-xs text-[#065F46] space-y-0.5">
          <p className="font-semibold">{uploadToast.message}</p>
          <p className="font-mono-code text-[11px] break-all">
            Ledger Block Hash: {uploadToast.hash}
          </p>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-md bg-[#FFF1F2] border border-[#FECDD3] text-xs text-[#9F1239]">
          {error}
        </div>
      )}

      {/* Drag-and-Drop Upload Form (Community User only) */}
      {canUpload && (
        <form
          onSubmit={handleUploadSubmit}
          className="p-4 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] space-y-3"
        >
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`border border-dashed rounded-md p-4 text-center transition-colors ${
              isDragging
                ? "border-[#0F766E] bg-[#F0FDFA]"
                : "border-[#CBD5E1] bg-white"
            }`}
          >
            <Upload className="w-5 h-5 text-[#0F766E] mx-auto mb-1.5" />
            <p className="text-xs text-[#475569]">
              {selectedFile ? (
                <span className="font-medium text-[#0F172A]">
                  Selected: {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
                </span>
              ) : (
                <>
                  Drag &amp; drop photo, notebook, or GeoJSON here, or{" "}
                  <label className="text-[#0F766E] font-medium hover:underline cursor-pointer">
                    browse file
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,.pdf,.csv,.xlsx,.geojson,.json"
                      onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                      className="hidden"
                    />
                  </label>
                </>
              )}
            </p>
            <p className="text-[11px] text-[#64748B] mt-1">
              Allowed: .jpg, .png, .webp, .pdf, .csv, .xlsx, .geojson, .json
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#475569] mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as UploadCategory)}
                className="w-full px-2.5 py-1.5 rounded border border-[#CBD5E1] bg-white text-xs text-[#0F172A]"
              >
                {(Object.keys(CATEGORY_LABELS) as UploadCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#475569] mb-1">
                Capture Date
              </label>
              <input
                type="date"
                value={captureDate}
                onChange={(e) => setCaptureDate(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-[#CBD5E1] bg-white text-xs tabular-nums"
                required
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#475569] mb-1">
                GPS Lat (optional)
              </label>
              <input
                type="number"
                step="0.0001"
                value={gpsLat}
                onChange={(e) => setGpsLat(e.target.value)}
                placeholder="11.4250"
                className="w-full px-2.5 py-1.5 rounded border border-[#CBD5E1] bg-white text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#475569] mb-1">
                GPS Lon (optional)
              </label>
              <input
                type="number"
                step="0.0001"
                value={gpsLon}
                onChange={(e) => setGpsLon(e.target.value)}
                placeholder="79.7850"
                className="w-full px-2.5 py-1.5 rounded border border-[#CBD5E1] bg-white text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Describe what this photo or record shows..."
              className="flex-1 px-3 py-1.5 rounded border border-[#CBD5E1] bg-white text-xs"
              required
            />
            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="px-4 py-1.5 rounded-md bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-medium cursor-pointer disabled:opacity-50 shrink-0"
            >
              {uploading ? "Hashing & Uploading..." : "Upload & Sign SHA-256"}
            </button>
          </div>
        </form>
      )}

      {/* Uploaded Files List */}
      {loading ? (
        <p className="text-xs text-[#64748B]">Loading uploaded evidence files...</p>
      ) : uploads.length === 0 ? (
        <p className="text-xs text-[#64748B]">
          {isVerifier
            ? "No community documents uploaded yet. Only Community Users can submit field files."
            : `No evidence files uploaded yet for ${claimId}.`}
        </p>
      ) : (
        <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-md">
          {uploads.map((u) => {
            const isImage = u.mime_type.startsWith("image/");
            const fileUrl = getUploadFileUrl(u.id);
            const isReviewing = reviewingId === u.id;

            return (
              <div key={u.id} className="p-4 space-y-3 bg-white">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0">
                    {isImage ? (
                      <button
                        type="button"
                        onClick={() => setLightboxUpload(u)}
                        className="w-20 h-14 rounded border border-[#E2E8F0] overflow-hidden shrink-0 cursor-pointer hover:border-[#0F766E]"
                        title="Click to expand photo"
                      >
                        <img
                          src={fileUrl}
                          alt={u.filename}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ) : (
                      <div className="w-12 h-12 rounded border border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-center shrink-0">
                        <FileText className="w-5 h-5 text-[#64748B]" />
                      </div>
                    )}

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-[#0F172A] truncate">
                          {u.filename}
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-[#F1F5F9] text-[#475569] border border-[#E2E8F0]">
                          {CATEGORY_LABELS[u.category] ?? u.category}
                        </span>
                        <ReviewStatusPill status={u.review_status} />
                      </div>

                      <p className="text-xs text-[#475569]">{u.notes}</p>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#64748B] tabular-nums">
                        <span>Uploaded by {u.uploaded_by_name}</span>
                        <span>Captured: {u.capture_date}</span>
                        {u.gps_lat !== null && u.gps_lon !== null && (
                          <span className="font-mono-code">
                            GPS: {u.gps_lat.toFixed(4)}°, {u.gps_lon.toFixed(4)}°
                          </span>
                        )}
                        <span className="font-mono-code">
                          SHA-256: {u.file_sha256.slice(0, 12)}...
                        </span>
                      </div>

                      {u.reviewer_note && (
                        <p className="text-[11px] text-[#0F766E] bg-[#F0FDFA] border border-[#99F6E4] px-2.5 py-1 rounded inline-block mt-1">
                          Verifier Note: {u.reviewer_note}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isImage && (
                      <button
                        type="button"
                        onClick={() => setLightboxUpload(u)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs text-[#475569] cursor-pointer"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>Preview</span>
                      </button>
                    )}
                    <a
                      href={fileUrl}
                      target="_blank"
                      rel="noreferrer"
                      download={u.filename}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs text-[#475569]"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download</span>
                    </a>
                    {isVerifier && (
                      <button
                        type="button"
                        onClick={() => {
                          setReviewingId(isReviewing ? null : u.id);
                          setReviewNote(u.reviewer_note ?? "");
                        }}
                        className="px-2.5 py-1 rounded border border-[#0F766E] text-[#0F766E] hover:bg-[#F0FDFA] text-xs font-medium cursor-pointer"
                      >
                        {isReviewing ? "Cancel" : "Review"}
                      </button>
                    )}
                  </div>
                </div>

                {/* Verifier Inline Review Controls */}
                {isVerifier && isReviewing && (
                  <div className="p-3 rounded bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="text"
                      value={reviewNote}
                      onChange={(e) => setReviewNote(e.target.value)}
                      placeholder="Reviewer note (optional)..."
                      className="flex-1 px-2.5 py-1.5 rounded border border-[#CBD5E1] bg-white text-xs"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={reviewBusy}
                        onClick={() => void handleReviewSubmit(u.id, "verified")}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Verify</span>
                      </button>
                      <button
                        type="button"
                        disabled={reviewBusy}
                        onClick={() => void handleReviewSubmit(u.id, "needs_clarification")}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#FFF1F2] hover:bg-[#FFE4E6] border border-[#FECDD3] text-[#9F1239] text-xs font-medium cursor-pointer disabled:opacity-50"
                      >
                        <MessageSquareWarning className="w-3.5 h-3.5" />
                        <span>Request Clarification</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Lightbox Modal for Field Photos */}
      {lightboxUpload && (
        <div
          className="fixed inset-0 bg-[#0F172A]/60 z-50 flex items-center justify-center p-4"
          onClick={() => setLightboxUpload(null)}
        >
          <div
            className="bg-white border border-[#E2E8F0] rounded-lg max-w-2xl w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between">
              <span className="text-sm font-semibold text-[#0F172A]">
                {lightboxUpload.filename}
              </span>
              <button
                type="button"
                onClick={() => setLightboxUpload(null)}
                className="p-1 rounded hover:bg-[#F1F5F9] text-[#64748B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-[#F8FAFC] flex justify-center">
              <img
                src={getUploadFileUrl(lightboxUpload.id)}
                alt={lightboxUpload.filename}
                className="max-h-[70vh] rounded border border-[#E2E8F0]"
              />
            </div>
            <div className="px-4 py-3 border-t border-[#E2E8F0] text-xs text-[#475569] space-y-1">
              <p>{lightboxUpload.notes}</p>
              <p className="font-mono-code text-[11px] text-[#64748B]">
                SHA-256: {lightboxUpload.file_sha256}
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

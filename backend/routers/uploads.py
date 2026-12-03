"""Multipart offline file upload, serving, and Verifier review endpoints."""

from __future__ import annotations

import hashlib
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from backend.database import get_connection
from backend.services.auth import get_current_user, require_roles
from backend.services.evaluator import get_cached_claim_detail, warm_cache
from backend.services.ledger import append_ledger_block

router = APIRouter(tags=["uploads"])

UPLOADS_DIR = Path(__file__).resolve().parent.parent / "uploads"
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_EXTENSIONS = {
    ".jpg",
    ".jpeg",
    ".png",
    ".webp",
    ".pdf",
    ".csv",
    ".xlsx",
    ".geojson",
    ".json",
}
ALLOWED_CATEGORIES = {
    "field_photo",
    "village_notebook",
    "forest_dept_record",
    "consultant_sheet",
    "boundary_geojson",
}


class UploadReviewRequest(BaseModel):
    review_status: Literal["verified", "needs_clarification"]
    reviewer_note: str = Field(..., min_length=2, max_length=500)


def _safe_filename(name: str) -> str:
    base = Path(name).name
    return re.sub(r"[^A-Za-z0-9._-]", "_", base) or "upload.bin"


@router.get("/api/claims/{claim_id}/uploads")
def list_claim_uploads(claim_id: str) -> dict[str, Any]:
    """List all uploaded evidence files for a claim."""
    with get_connection() as conn:
        rows = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM claim_uploads WHERE claim_id = ? ORDER BY id DESC",
                (claim_id,),
            ).fetchall()
        ]
    return {"claim_id": claim_id, "total": len(rows), "uploads": rows}


@router.post("/api/claims/{claim_id}/uploads")
async def upload_claim_evidence(
    claim_id: str,
    file: UploadFile = File(...),
    category: str = Form(...),
    capture_date: str = Form(...),
    notes: str = Form(...),
    gps_lat: float | None = Form(default=None),
    gps_lon: float | None = Form(default=None),
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Save uploaded file to backend/uploads/, compute SHA-256, and sign audit ledger block."""
    if user.get("role") != "community_user":
        raise HTTPException(
            status_code=403,
            detail="Document uploads are restricted to Community Users. Verifiers/Buyers can only inspect and review submitted evidence.",
        )
    if get_cached_claim_detail(claim_id) is None:
        raise HTTPException(status_code=404, detail=f"Claim '{claim_id}' not found")

    if category not in ALLOWED_CATEGORIES:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid category '{category}'. Allowed: {sorted(ALLOWED_CATEGORIES)}",
        )

    safe_name = _safe_filename(file.filename or "evidence.bin")
    ext = Path(safe_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=422,
            detail=f"File extension '{ext}' not allowed. Allowed: {sorted(ALLOWED_EXTENSIONS)}",
        )

    content = await file.read()
    if not content:
        raise HTTPException(status_code=422, detail="Uploaded file is empty")

    sha256_hex = hashlib.sha256(content).hexdigest()
    stored_name = f"{claim_id}_{int(time.time() * 1000)}_{safe_name}"
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    target_path = UPLOADS_DIR / stored_name
    target_path.write_bytes(content)

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    mime_type = file.content_type or "application/octet-stream"

    with get_connection() as conn:
        cur = conn.execute(
            """
            INSERT INTO claim_uploads (
                claim_id, uploaded_by_user_id, uploaded_by_name, category, filename,
                stored_path, mime_type, file_size_bytes, file_sha256, capture_date,
                gps_lat, gps_lon, notes, review_status, reviewer_note, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', NULL, ?)
            """,
            (
                claim_id,
                user["id"],
                user["display_name"],
                category,
                safe_name,
                stored_name,
                mime_type,
                len(content),
                sha256_hex,
                capture_date,
                gps_lat,
                gps_lon,
                notes.strip(),
                now_iso,
            ),
        )
        conn.commit()
        upload_id = int(cur.lastrowid)
        upload_row = dict(
            conn.execute("SELECT * FROM claim_uploads WHERE id = ?", (upload_id,)).fetchone()
        )

    actor_label = f"{user['display_name']} ({user['role']})"
    block = append_ledger_block(
        claim_id=claim_id,
        editor_role=actor_label,
        action="EVIDENCE_FILE_UPLOADED",
        payload={
            "claim_id": claim_id,
            "upload_id": upload_id,
            "filename": safe_name,
            "category": category,
            "file_sha256": sha256_hex,
            "file_size_bytes": len(content),
            "uploaded_by": user["display_name"],
        },
    )
    warm_cache()
    return {
        "status": "ok",
        "upload": upload_row,
        "ledger_block": block,
    }


@router.get("/api/uploads/{upload_id}/file")
def serve_upload_file(upload_id: int) -> FileResponse:
    """Serve an uploaded file for inline image preview or document download."""
    with get_connection() as conn:
        row = conn.execute("SELECT * FROM claim_uploads WHERE id = ?", (upload_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail=f"Upload '{upload_id}' not found")

    file_path = UPLOADS_DIR / row["stored_path"]
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Stored file missing from disk")

    return FileResponse(
        path=file_path,
        media_type=row["mime_type"],
        filename=row["filename"],
    )


@router.post("/api/uploads/{upload_id}/review")
def review_upload(
    upload_id: int,
    payload: UploadReviewRequest,
    user: dict[str, Any] = Depends(require_roles(["verifier_buyer"])),
) -> dict[str, Any]:
    """Mark an uploaded evidence file as verified or needs_clarification (Verifier / Buyer only)."""
    with get_connection() as conn:
        row = conn.execute("SELECT * FROM claim_uploads WHERE id = ?", (upload_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail=f"Upload '{upload_id}' not found")

        conn.execute(
            """
            UPDATE claim_uploads
            SET review_status = ?, reviewer_note = ?
            WHERE id = ?
            """,
            (payload.review_status, payload.reviewer_note.strip(), upload_id),
        )
        conn.commit()
        updated = dict(conn.execute("SELECT * FROM claim_uploads WHERE id = ?", (upload_id,)).fetchone())

    actor_label = f"{user['display_name']} ({user['role']})"
    block = append_ledger_block(
        claim_id=updated["claim_id"],
        editor_role=actor_label,
        action="EVIDENCE_REVIEWED",
        payload={
            "claim_id": updated["claim_id"],
            "upload_id": upload_id,
            "filename": updated["filename"],
            "file_sha256": updated["file_sha256"],
            "review_status": payload.review_status,
            "reviewer_note": payload.reviewer_note.strip(),
            "reviewed_by": user["display_name"],
        },
    )
    warm_cache()
    return {
        "status": "ok",
        "upload": updated,
        "ledger_block": block,
    }

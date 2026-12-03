"""Claims endpoints: list, inspect dossiers, and RBAC-protected evidence/audit actions."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from backend.database import get_connection
from backend.services.auth import require_roles
from backend.services.evaluator import (
    get_cached_claim_detail,
    get_cached_claims,
    warm_cache,
)
from backend.services.ledger import append_ledger_block

router = APIRouter(prefix="/api/claims", tags=["claims"])

_SUMMARY_FIELDS = (
    "claim_id",
    "project_name",
    "proponent",
    "region",
    "claimed_area_ha",
    "planting_year",
    "verdict",
    "evidence_sufficiency_score",
    "overlap_ids",
    "priority_score",
    "centroid",
    "geometry",
)


class CommunityEvidenceRequest(BaseModel):
    photo_count: int = Field(..., ge=1, le=500)
    sapling_count: int | None = Field(default=None, ge=0)
    survival_notes: str = Field(..., min_length=3, max_length=600)


class ReconcileSignoffRequest(BaseModel):
    audit_note: str = Field(default="Reconciled values verified against field & registry files.", min_length=3, max_length=600)


class FieldInspectionRequest(BaseModel):
    inspection_notes: str = Field(..., min_length=3, max_length=600)
    observed_survival_pct: float = Field(..., ge=0.0, le=100.0)


@router.get("")
def list_claims(
    verdict: str | None = Query(default=None),
    min_priority: float | None = Query(default=None, ge=0.0, le=100.0),
    has_overlap: bool | None = Query(default=None),
) -> dict[str, Any]:
    """Return all restoration claims with verdicts, sufficiency, overlaps, and GeoJSON."""
    evaluated = get_cached_claims()

    filtered = []
    for item in evaluated:
        if verdict is not None and item["verdict"] != verdict:
            continue
        if min_priority is not None and item["priority_score"] < min_priority:
            continue
        if has_overlap is True and not item["overlap_ids"]:
            continue
        if has_overlap is False and item["overlap_ids"]:
            continue
        filtered.append({k: item[k] for k in _SUMMARY_FIELDS})

    return {
        "total": len(filtered),
        "claims": filtered,
    }


@router.get("/{claim_id}")
def get_claim_detail(claim_id: str) -> dict[str, Any]:
    """Return the full evidentiary dossier for a single claim."""
    detail = get_cached_claim_detail(claim_id)
    if detail is not None:
        return detail
    raise HTTPException(status_code=404, detail=f"Claim '{claim_id}' not found")


@router.post("/{claim_id}/community-evidence")
def submit_community_evidence(
    claim_id: str,
    payload: CommunityEvidenceRequest,
    user: dict[str, Any] = Depends(require_roles(["community_lead", "field_auditor"])),
) -> dict[str, Any]:
    """Persist community field evidence & append a signed block to audit_ledger."""
    existing = get_cached_claim_detail(claim_id)
    if existing is None:
        raise HTTPException(status_code=404, detail=f"Claim '{claim_id}' not found")

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    actor_label = f"{user['display_name']} ({user['role']})"

    with get_connection() as conn:
        claim_row = conn.execute(
            "SELECT id FROM claims WHERE claim_code = ?",
            (claim_id,),
        ).fetchone()
        if claim_row is None:
            raise HTTPException(status_code=404, detail=f"Claim '{claim_id}' not found")

        if payload.sapling_count is not None:
            conn.execute(
                """
                UPDATE source_records
                SET sapling_count = ?, notes = ?
                WHERE claim_id = ? AND source_name = 'Village Notebook'
                """,
                (
                    payload.sapling_count,
                    f"Updated by {user['display_name']}: {payload.survival_notes}",
                    claim_row["id"],
                ),
            )

        conn.execute(
            """
            INSERT INTO claim_workflow_state (
                claim_code, community_photo_count, community_survival_notes,
                community_submitted_by, community_submitted_at
            )
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(claim_code) DO UPDATE SET
                community_photo_count = excluded.community_photo_count,
                community_survival_notes = excluded.community_survival_notes,
                community_submitted_by = excluded.community_submitted_by,
                community_submitted_at = excluded.community_submitted_at
            """,
            (
                claim_id,
                payload.photo_count,
                payload.survival_notes,
                actor_label,
                now_iso,
            ),
        )
        conn.commit()

    block = append_ledger_block(
        claim_id=claim_id,
        editor_role=actor_label,
        action="COMMUNITY_EVIDENCE_SUBMITTED",
        payload={
            "claim_id": claim_id,
            "photo_count": payload.photo_count,
            "sapling_count": payload.sapling_count,
            "survival_notes": payload.survival_notes,
            "submitted_by": user["display_name"],
            "role": user["role"],
        },
    )
    warm_cache()
    return {
        "status": "ok",
        "claim_id": claim_id,
        "ledger_block": block,
        "claim_detail": get_cached_claim_detail(claim_id),
    }


@router.post("/{claim_id}/reconcile-signoff")
def signoff_reconciliation(
    claim_id: str,
    payload: ReconcileSignoffRequest,
    user: dict[str, Any] = Depends(require_roles(["field_auditor"])),
) -> dict[str, Any]:
    """Approve Three-Source Reconciliation (Field Auditor only) & sign SHA-256 block."""
    existing = get_cached_claim_detail(claim_id)
    if existing is None:
        raise HTTPException(status_code=404, detail=f"Claim '{claim_id}' not found")

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    actor_label = f"{user['display_name']} ({user['role']})"
    rec = existing.get("source_reconciliation", {}).get("recommended", {})

    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO claim_workflow_state (
                claim_code, reconciliation_signed_off, reconciliation_signed_off_by,
                reconciliation_signed_off_at, reconciliation_signoff_note
            )
            VALUES (?, 1, ?, ?, ?)
            ON CONFLICT(claim_code) DO UPDATE SET
                reconciliation_signed_off = 1,
                reconciliation_signed_off_by = excluded.reconciliation_signed_off_by,
                reconciliation_signed_off_at = excluded.reconciliation_signed_off_at,
                reconciliation_signoff_note = excluded.reconciliation_signoff_note
            """,
            (claim_id, actor_label, now_iso, payload.audit_note),
        )
        conn.commit()

    block = append_ledger_block(
        claim_id=claim_id,
        editor_role=actor_label,
        action="RECONCILIATION_APPROVED",
        payload={
            "claim_id": claim_id,
            "approved_area_ha": rec.get("area_hectares", existing["claimed_area_ha"]),
            "approved_saplings": rec.get("sapling_count", 0),
            "approved_planting_date": rec.get("claimed_planting_date", existing.get("claimed_planting_date")),
            "audit_note": payload.audit_note,
            "signed_off_by": user["display_name"],
        },
    )
    warm_cache()
    return {
        "status": "ok",
        "claim_id": claim_id,
        "ledger_block": block,
        "claim_detail": get_cached_claim_detail(claim_id),
    }


@router.post("/{claim_id}/field-inspection")
def log_field_inspection(
    claim_id: str,
    payload: FieldInspectionRequest,
    user: dict[str, Any] = Depends(require_roles(["field_auditor"])),
) -> dict[str, Any]:
    """Log a completed field inspection (Field Auditor only) & sign SHA-256 block."""
    existing = get_cached_claim_detail(claim_id)
    if existing is None:
        raise HTTPException(status_code=404, detail=f"Claim '{claim_id}' not found")

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    actor_label = f"{user['display_name']} ({user['role']})"

    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO claim_workflow_state (
                claim_code, last_inspection_by, last_inspection_at,
                last_inspection_notes, last_inspection_survival_pct
            )
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(claim_code) DO UPDATE SET
                last_inspection_by = excluded.last_inspection_by,
                last_inspection_at = excluded.last_inspection_at,
                last_inspection_notes = excluded.last_inspection_notes,
                last_inspection_survival_pct = excluded.last_inspection_survival_pct
            """,
            (
                claim_id,
                actor_label,
                now_iso,
                payload.inspection_notes,
                payload.observed_survival_pct,
            ),
        )
        conn.commit()

    block = append_ledger_block(
        claim_id=claim_id,
        editor_role=actor_label,
        action="FIELD_INSPECTION_LOGGED",
        payload={
            "claim_id": claim_id,
            "observed_survival_pct": payload.observed_survival_pct,
            "inspection_notes": payload.inspection_notes,
            "inspector": user["display_name"],
        },
    )
    warm_cache()
    return {
        "status": "ok",
        "claim_id": claim_id,
        "ledger_block": block,
        "claim_detail": get_cached_claim_detail(claim_id),
    }

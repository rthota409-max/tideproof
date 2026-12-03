"""Claims endpoints: list, inspect dossiers, and RBAC-protected evidence/audit actions."""

from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from shapely.geometry import Polygon, mapping, shape

from backend.database import get_connection
from backend.services.auth import get_current_user, get_optional_user, require_roles
from backend.services.evaluator import (
    get_cached_claim_detail,
    get_cached_claims,
    warm_cache,
)
from backend.services.ledger import append_ledger_block
from backend.services.spatial import evaluate_gmw_baseline

router = APIRouter(prefix="/api/claims", tags=["claims"])

_SUMMARY_FIELDS = (
    "claim_id",
    "owner_username",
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
    "pending_uploads_count",
    "total_uploads_count",
    "data_origin",
)


class CreateClaimRequest(BaseModel):
    site_name: str = Field(..., min_length=3, max_length=120)
    community_name: str = Field(..., min_length=2, max_length=120)
    organization_name: str = Field(..., min_length=2, max_length=120)
    claimed_planting_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    area_hectares: float = Field(..., gt=0.05, le=2000.0)
    sapling_count: int = Field(..., ge=50, le=5_000_000)
    community_notes: str = Field(..., min_length=3, max_length=800)
    geometry_geojson: dict[str, Any] | None = None
    center_lat: float | None = Field(default=None, ge=-90.0, le=90.0)
    center_lon: float | None = Field(default=None, ge=-180.0, le=180.0)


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
    mine_only: bool = Query(default=False),
    user: dict[str, Any] | None = Depends(get_optional_user),
) -> dict[str, Any]:
    """Return restoration claims; when mine_only=true for a community_user, return only their own."""
    evaluated = get_cached_claims()

    filtered = []
    for item in evaluated:
        if mine_only and user is not None and user.get("role") == "community_user":
            if (
                item.get("owner_username") != user["username"]
                and item.get("proponent") != user["organization"]
            ):
                continue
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


@router.post("", status_code=status.HTTP_201_CREATED)
def create_claim(
    payload: CreateClaimRequest,
    user: dict[str, Any] = Depends(require_roles(["community_user"])),
) -> dict[str, Any]:
    """Register a new mangrove restoration claim, compute GMW/overlaps, and sign ledger block."""
    if payload.geometry_geojson is not None:
        try:
            poly = shape(payload.geometry_geojson)
            if not poly.is_valid:
                poly = poly.buffer(0)
            geom_dict = mapping(poly)
        except Exception as exc:
            raise HTTPException(status_code=422, detail="Invalid GeoJSON geometry") from exc
    else:
        lat = payload.center_lat if payload.center_lat is not None else 11.4295
        lon = payload.center_lon if payload.center_lon is not None else 79.7865
        # Derive approximate radius in degrees for requested area_hectares
        area_m2 = payload.area_hectares * 10_000.0
        r_m = math.sqrt(area_m2 / math.pi)
        rx = r_m / (111_320.0 * math.cos(math.radians(lat)))
        ry = r_m / 110_574.0
        angles = [i * (2.0 * math.pi / 8.0) for i in range(8)]
        coords = [
            (
                round(lon + rx * (0.9 + 0.15 * (i % 2)) * math.cos(a), 6),
                round(lat + ry * (0.9 + 0.15 * ((i + 1) % 2)) * math.sin(a), 6),
            )
            for i, a in enumerate(angles)
        ]
        coords.append(coords[0])
        geom_dict = mapping(Polygon(coords))

    geom_json = json.dumps(geom_dict)

    with get_connection() as conn:
        count_row = conn.execute("SELECT COUNT(*) FROM claims").fetchone()
        next_num = int(count_row[0]) + 1
        claim_code = f"CLM-2025-{next_num:03d}"

        gmw_rows = [dict(r) for r in conn.execute("SELECT * FROM gmw_baseline").fetchall()]
        gmw_eval = evaluate_gmw_baseline({"geometry_geojson": geom_json}, gmw_rows=gmw_rows)
        gmw_pct = gmw_eval["gmw_baseline_overlap_pct"]

        cur = conn.execute(
            """
            INSERT INTO claims (
                claim_code, organization_name, community_name, site_name, region,
                claimed_planting_date, area_hectares, geometry_geojson,
                gmw_pre_restoration_cover_pct, cloud_cover_pct, observation_count,
                community_notes, owner_username
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                claim_code,
                payload.organization_name.strip(),
                payload.community_name.strip(),
                payload.site_name.strip(),
                "Pichavaram Estuary",
                payload.claimed_planting_date,
                round(float(payload.area_hectares), 2),
                geom_json,
                gmw_pct,
                16.0,
                28,
                payload.community_notes.strip(),
                user["username"],
            ),
        )
        new_id = int(cur.lastrowid)

        # Seed realistic deterministic mudflat/sapling NDVI & MNDWI series (counterfactual matches 150-patch pool)
        import numpy as np

        rng = np.random.default_rng(10_000 + new_id)
        p_year, p_month, _ = map(int, payload.claimed_planting_date.split("-"))
        plant_frac = p_year + (p_month - 1) / 12.0
        dates = [f"{y}-{m:02d}" for y in range(2018, 2026) for m in (1, 4, 7, 10)]
        ts_rows: list[tuple[Any, ...]] = []
        for d in dates:
            y, m = map(int, d.split("-"))
            t = y + (m - 1) / 12.0
            seasonal = 0.026 * math.sin(2.0 * math.pi * t)
            elapsed = max(0.0, t - plant_frac)
            uptick = (0.08 / (1.0 + math.exp(-1.5 * (elapsed - 0.8)))) if elapsed > 0.5 else 0.0
            ndvi_val = round(float(np.clip(0.135 + seasonal + uptick + rng.normal(0.0, 0.018), 0.03, 0.75)), 4)
            mndwi_val = round(float(np.clip(0.08 + 0.09 * math.cos(2.0 * math.pi * t) + rng.normal(0.0, 0.04), -0.35, 0.28)), 4)
            ts_rows.append((new_id, d, "claim", None, ndvi_val, mndwi_val, 0.90))

        conn.executemany(
            """
            INSERT INTO time_series (claim_id, date, plot_type, control_id, ndvi, mndwi, valid_pixel_ratio)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            ts_rows,
        )

        # Seed 3 source intake records anchored on user submission
        sources = [
            (new_id, "Village Notebook", round(payload.area_hectares, 2), payload.sapling_count, payload.claimed_planting_date, f"Submitted by {user['display_name']}: {payload.community_notes.strip()}"),
            (new_id, "Forest Dept File", round(payload.area_hectares, 2), payload.sapling_count, payload.claimed_planting_date, "Pending range office verification."),
            (new_id, "Consultant Spreadsheet", round(payload.area_hectares, 2), payload.sapling_count, payload.claimed_planting_date, "Initial community portal intake."),
        ]
        conn.executemany(
            """
            INSERT INTO source_records (claim_id, source_name, area_hectares, sapling_count, claimed_planting_date, notes)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            sources,
        )
        conn.commit()

    actor_label = f"{user['display_name']} ({user['role']})"
    block = append_ledger_block(
        claim_id=claim_code,
        editor_role=actor_label,
        action="CLAIM_REGISTERED",
        payload={
            "claim_id": claim_code,
            "site_name": payload.site_name.strip(),
            "area_hectares": round(float(payload.area_hectares), 2),
            "sapling_count": payload.sapling_count,
            "claimed_planting_date": payload.claimed_planting_date,
            "registered_by": user["display_name"],
        },
    )
    warm_cache()
    return {
        "status": "ok",
        "claim": get_cached_claim_detail(claim_code),
        "ledger_block": block,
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
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Persist community field evidence & append a signed block to audit_ledger."""
    if user.get("role") != "community_user":
        raise HTTPException(
            status_code=403,
            detail="Document uploads are restricted to Community Users. Verifiers/Buyers can only inspect and review submitted evidence.",
        )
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
    user: dict[str, Any] = Depends(require_roles(["verifier_buyer"])),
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
    user: dict[str, Any] = Depends(require_roles(["verifier_buyer"])),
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


class VerifierDecisionRequest(BaseModel):
    decision: str = Field(..., pattern=r"^(Verified|Flagged|More Evidence Required|Dispute Escalated)$")
    rationale: str = Field(..., min_length=3, max_length=800)


class EvidenceRequestCreate(BaseModel):
    requested_item: str = Field(..., min_length=3, max_length=200)
    details: str = Field(..., min_length=3, max_length=600)


class EvidenceRequestUpdate(BaseModel):
    status: str = Field(..., pattern=r"^(open|submitted|resolved)$")
    resolution_note: str | None = Field(default=None, max_length=500)


@router.post("/{claim_id}/decisions")
def record_verifier_decision(
    claim_id: str,
    payload: VerifierDecisionRequest,
    user: dict[str, Any] = Depends(require_roles(["verifier_buyer"])),
) -> dict[str, Any]:
    """Record a formal verifier decision and append a signed SHA-256 ledger block."""
    if get_cached_claim_detail(claim_id) is None:
        raise HTTPException(status_code=404, detail=f"Claim '{claim_id}' not found")

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    actor_label = f"{user['display_name']} ({user['role']})"

    with get_connection() as conn:
        cur = conn.execute(
            """
            INSERT INTO verifier_decisions (
                claim_code, decision, rationale, decided_by_user_id, decided_by_name, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (claim_id, payload.decision, payload.rationale.strip(), user["id"], user["display_name"], now_iso),
        )
        conn.commit()
        dec_row = dict(conn.execute("SELECT * FROM verifier_decisions WHERE id = ?", (cur.lastrowid,)).fetchone())

    block = append_ledger_block(
        claim_id=claim_id,
        editor_role=actor_label,
        action="VERIFIER_DECISION_RECORDED",
        payload={
            "claim_id": claim_id,
            "decision": payload.decision,
            "rationale": payload.rationale.strip(),
            "decided_by": user["display_name"],
        },
    )
    warm_cache()
    return {
        "status": "ok",
        "decision": dec_row,
        "ledger_block": block,
        "claim_detail": get_cached_claim_detail(claim_id),
    }


@router.post("/{claim_id}/evidence-requests", status_code=status.HTTP_201_CREATED)
def create_evidence_request(
    claim_id: str,
    payload: EvidenceRequestCreate,
    user: dict[str, Any] = Depends(require_roles(["verifier_buyer"])),
) -> dict[str, Any]:
    """Create a structured evidence request for the Community User (Verifier only)."""
    if get_cached_claim_detail(claim_id) is None:
        raise HTTPException(status_code=404, detail=f"Claim '{claim_id}' not found")

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    actor_label = f"{user['display_name']} ({user['role']})"

    with get_connection() as conn:
        cur = conn.execute(
            """
            INSERT INTO evidence_requests (
                claim_code, requested_item, details, status, requested_by_name, created_at
            )
            VALUES (?, ?, ?, 'open', ?, ?)
            """,
            (claim_id, payload.requested_item.strip(), payload.details.strip(), user["display_name"], now_iso),
        )
        conn.commit()
        req_row = dict(conn.execute("SELECT * FROM evidence_requests WHERE id = ?", (cur.lastrowid,)).fetchone())

    block = append_ledger_block(
        claim_id=claim_id,
        editor_role=actor_label,
        action="EVIDENCE_REQUESTED",
        payload={
            "claim_id": claim_id,
            "request_id": req_row["id"],
            "requested_item": req_row["requested_item"],
            "requested_by": user["display_name"],
        },
    )
    warm_cache()
    return {
        "status": "ok",
        "evidence_request": req_row,
        "ledger_block": block,
        "claim_detail": get_cached_claim_detail(claim_id),
    }


@router.patch("/{claim_id}/evidence-requests/{request_id}")
def update_evidence_request(
    claim_id: str,
    request_id: int,
    payload: EvidenceRequestUpdate,
    user: dict[str, Any] = Depends(require_roles(["community_user", "verifier_buyer"])),
) -> dict[str, Any]:
    """Update status on an evidence request (Community marks submitted; Verifier resolves)."""
    if payload.status == "resolved" and user.get("role") != "verifier_buyer":
        raise HTTPException(status_code=403, detail="Only Verifier / Buyer can mark an evidence request resolved.")

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    actor_label = f"{user['display_name']} ({user['role']})"

    with get_connection() as conn:
        existing = conn.execute(
            "SELECT * FROM evidence_requests WHERE id = ? AND claim_code = ?",
            (request_id, claim_id),
        ).fetchone()
        if existing is None:
            raise HTTPException(status_code=404, detail=f"Evidence request {request_id} not found for '{claim_id}'")
        conn.execute(
            """
            UPDATE evidence_requests
            SET status = ?, resolution_note = COALESCE(?, resolution_note), updated_at = ?
            WHERE id = ?
            """,
            (payload.status, payload.resolution_note.strip() if payload.resolution_note else None, now_iso, request_id),
        )
        conn.commit()
        req_row = dict(conn.execute("SELECT * FROM evidence_requests WHERE id = ?", (request_id,)).fetchone())

    block = append_ledger_block(
        claim_id=claim_id,
        editor_role=actor_label,
        action="EVIDENCE_REQUEST_UPDATED",
        payload={
            "claim_id": claim_id,
            "request_id": request_id,
            "new_status": payload.status,
            "updated_by": user["display_name"],
        },
    )
    warm_cache()
    return {
        "status": "ok",
        "evidence_request": req_row,
        "ledger_block": block,
        "claim_detail": get_cached_claim_detail(claim_id),
    }

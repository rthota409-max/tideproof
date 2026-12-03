"""Claims endpoints: list all evaluated claims and inspect individual claim dossiers."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException, Query

from backend.services.evaluator import evaluate_all_claims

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


@router.get("")
def list_claims(
    verdict: str | None = Query(default=None),
    min_priority: float | None = Query(default=None, ge=0.0, le=100.0),
    has_overlap: bool | None = Query(default=None),
) -> dict[str, Any]:
    """Return all restoration claims with verdicts, sufficiency, overlaps, and GeoJSON."""
    evaluated = evaluate_all_claims()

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
    evaluated = evaluate_all_claims()
    for item in evaluated:
        if item["claim_id"] == claim_id:
            return item
    raise HTTPException(status_code=404, detail=f"Claim '{claim_id}' not found")

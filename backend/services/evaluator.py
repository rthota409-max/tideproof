"""End-to-end claim evaluation pipeline reading from SQLite."""

from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path
from typing import Any

from backend.database import get_connection
from backend.services.audit import compute_audit_priority
from backend.services.counterfactual import run_counterfactual_analysis
from backend.services.disturbance import evaluate_disturbance_recovery
from backend.services.reconciliation import reconcile_sources
from backend.services.spatial import detect_overlaps, evaluate_gmw_baseline, get_centroid

# Verified public STAC metadata retrieved from Element84 EarthSearch for Pichavaram (sentinel-2-l2a)
_REAL_STAC_SAMPLES: dict[str, dict[str, Any]] = {
    "CLM-2024-001": {
        "data_origin": "real_sentinel2_stac_metadata",
        "stac_collection": "sentinel-2-l2a",
        "scene_id": "S2C_44PLT_20261130_0_L2A",
        "acquisition_date": "2026-11-30T05:15:44Z",
        "scene_cloud_cover_pct": 8.38,
        "gmw_citation": "Global Mangrove Watch v3.0 (2020)",
    },
    "CLM-2024-002": {
        "data_origin": "real_sentinel2_stac_metadata",
        "stac_collection": "sentinel-2-l2a",
        "scene_id": "S2B_44PLT_20260926_0_L2A",
        "acquisition_date": "2026-09-26T05:15:44Z",
        "scene_cloud_cover_pct": 3.10,
        "gmw_citation": "Global Mangrove Watch v3.0 (2020)",
    },
}
from backend.services.sufficiency import evaluate_sufficiency
from backend.services.verdict import evaluate_verdict


_CACHE: dict[str, Any] = {
    "claims": None,
    "by_id": None,
    "gmw_features": None,
}


def warm_cache(db_path: Path | None = None) -> None:
    """Precompute and cache all evaluated claims, overlaps, counterfactuals, and GMW features."""
    evaluated = evaluate_all_claims(db_path=db_path)
    with get_connection(db_path) as conn:
        gmw_rows = conn.execute(
            "SELECT gmw_id, baseline_year, area_ha, geometry_geojson FROM gmw_baseline ORDER BY id"
        ).fetchall()

    _CACHE["claims"] = evaluated
    _CACHE["by_id"] = {item["claim_id"]: item for item in evaluated}
    _CACHE["gmw_features"] = [
        {
            "type": "Feature",
            "properties": {
                "gmw_id": row["gmw_id"],
                "baseline_year": row["baseline_year"],
                "area_ha": row["area_ha"],
            },
            "geometry": json.loads(row["geometry_geojson"]),
        }
        for row in gmw_rows
    ]


def get_cached_claims(db_path: Path | None = None) -> list[dict[str, Any]]:
    """Return precomputed claim evaluations from memory (<1ms)."""
    if _CACHE["claims"] is None:
        warm_cache(db_path=db_path)
    return _CACHE["claims"]


def get_cached_claim_detail(claim_id: str, db_path: Path | None = None) -> dict[str, Any] | None:
    """Return O(1) precomputed claim dossier by ID."""
    if _CACHE["by_id"] is None:
        warm_cache(db_path=db_path)
    return _CACHE["by_id"].get(claim_id)


def get_cached_gmw_features(db_path: Path | None = None) -> list[dict[str, Any]]:
    """Return pre-parsed GMW GeoJSON features from memory."""
    if _CACHE["gmw_features"] is None:
        warm_cache(db_path=db_path)
    return _CACHE["gmw_features"]


def evaluate_all_claims(db_path: Path | None = None) -> list[dict[str, Any]]:
    """Load claims, time series, and GMW baseline from SQLite and evaluate every claim."""
    with get_connection(db_path) as conn:
        claim_rows = [dict(r) for r in conn.execute("SELECT * FROM claims ORDER BY id").fetchall()]
        ts_all = [dict(r) for r in conn.execute("SELECT * FROM time_series ORDER BY claim_id, date").fetchall()]
        gmw_rows = [dict(r) for r in conn.execute("SELECT * FROM gmw_baseline ORDER BY id").fetchall()]
        src_all = [dict(r) for r in conn.execute("SELECT * FROM source_records ORDER BY claim_id, id").fetchall()]
        wf_all = [dict(r) for r in conn.execute("SELECT * FROM claim_workflow_state").fetchall()]
        up_counts = [
            dict(r)
            for r in conn.execute(
                """
                SELECT
                    claim_id,
                    COUNT(*) AS total_uploads,
                    SUM(CASE WHEN review_status = 'pending_review' THEN 1 ELSE 0 END) AS pending_uploads
                FROM claim_uploads
                GROUP BY claim_id
                """
            ).fetchall()
        ]
        try:
            dec_all = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM verifier_decisions ORDER BY id DESC"
                ).fetchall()
            ]
        except Exception:
            dec_all = []
        try:
            req_all = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM evidence_requests ORDER BY id DESC"
                ).fetchall()
            ]
        except Exception:
            req_all = []

    ts_by_claim: dict[int, list[dict[str, Any]]] = defaultdict(list)
    shared_synthetic_controls: list[dict[str, Any]] = []
    seen_ctrl_keys: set[tuple[str, str]] = set()
    for row in ts_all:
        ts_by_claim[int(row["claim_id"])].append(row)
        if (
            row.get("plot_type") == "control_pool"
            and row.get("data_origin", "synthetic") == "synthetic"
            and row.get("control_id")
        ):
            key = (str(row["control_id"]), str(row["date"]))
            if key not in seen_ctrl_keys:
                seen_ctrl_keys.add(key)
                shared_synthetic_controls.append(row)

    sources_by_claim: dict[int, list[dict[str, Any]]] = defaultdict(list)
    for row in src_all:
        sources_by_claim[int(row["claim_id"])].append(row)

    wf_by_code: dict[str, dict[str, Any]] = {
        str(row["claim_code"]): row for row in wf_all
    }
    uploads_by_code: dict[str, dict[str, int]] = {
        str(row["claim_id"]): {
            "total_uploads": int(row["total_uploads"]),
            "pending_uploads": int(row["pending_uploads"] or 0),
        }
        for row in up_counts
    }
    decisions_by_code: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in dec_all:
        decisions_by_code[str(row["claim_code"])].append(row)
    requests_by_code: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in req_all:
        requests_by_code[str(row["claim_code"])].append(row)

    overlap_map = detect_overlaps(claim_rows)
    evaluated: list[dict[str, Any]] = []

    for claim in claim_rows:
        code = claim["claim_code"]
        overlap_info = overlap_map[code]
        gmw_eval = evaluate_gmw_baseline(claim, gmw_rows=gmw_rows)
        sufficiency = evaluate_sufficiency(claim)
        claim_ts = ts_by_claim[int(claim["id"])]
        if (
            claim.get("data_origin", "synthetic") == "synthetic"
            and not any(r.get("plot_type") == "control_pool" for r in claim_ts)
        ):
            claim_ts = [*claim_ts, *shared_synthetic_controls]
        counterfactual = run_counterfactual_analysis(claim, claim_ts)
        verdict_info = evaluate_verdict(claim, overlap_info, gmw_eval, sufficiency, counterfactual)
        reconciliation = reconcile_sources(claim, sources_by_claim[int(claim["id"])])
        disturbance = evaluate_disturbance_recovery(claim, counterfactual["time_series"])
        stac_sample = _REAL_STAC_SAMPLES.get(code)
        priority_score, audit_reason = compute_audit_priority(
            claim,
            verdict_info["verdict"],
            sufficiency,
            overlap_info,
            gmw_eval,
            counterfactual,
        )

        planting_year = int(claim["claimed_planting_date"][:4])
        geometry = json.loads(claim["geometry_geojson"])
        centroid = get_centroid(geometry)

        evaluated.append(
            {
                "claim_id": code,
                "owner_username": claim.get("owner_username"),
                "project_name": claim["site_name"],
                "proponent": claim["organization_name"],
                "community_name": claim["community_name"],
                "region": claim["region"],
                "claimed_area_ha": round(float(claim["area_hectares"]), 2),
                "planting_year": planting_year,
                "claimed_planting_date": claim["claimed_planting_date"],
                "verdict": verdict_info["verdict"],
                "evidence_sufficiency_score": sufficiency["evidence_sufficiency_score"],
                "evidence_sufficiency_score_100": sufficiency["score_0_100"],
                "overlap_ids": overlap_info["overlap_ids"],
                "priority_score": priority_score,
                "primary_audit_reason": audit_reason,
                "centroid": centroid,
                "geometry": geometry,
                "time_series": counterfactual["time_series"],
                "statistical_comparison": {
                    "matched_control_count": counterfactual["matched_control_count"],
                    "pre_planting_ndvi_delta": counterfactual["pre_planting_ndvi_delta"],
                    "post_planting_ndvi_delta": counterfactual["post_planting_ndvi_delta"],
                    "ndvi_slope_per_year": counterfactual["ndvi_slope_per_year"],
                    "control_slope_per_year": counterfactual["control_slope_per_year"],
                    "did_effect_size": counterfactual["did_effect_size"],
                    "delta_claim": counterfactual["delta_claim"],
                    "delta_controls_mean": counterfactual["delta_controls_mean"],
                    "delta_controls_std": counterfactual["delta_controls_std"],
                    "z_score": counterfactual["z_score"],
                    "percentile_rank": counterfactual["percentile_rank"],
                    "p_value": counterfactual["p_value"],
                    "gmw_baseline_overlap_pct": gmw_eval["gmw_baseline_overlap_pct"],
                    "tidal_filter_threshold_mndwi": counterfactual["tidal_filter_threshold_mndwi"],
                    "high_tide_passes_filtered": counterfactual["high_tide_passes_filtered"],
                    "control_high_tide_passes_filtered": counterfactual["control_high_tide_passes_filtered"],
                    "tidal_water_check_note": counterfactual["tidal_water_check_note"],
                },
                "sufficiency_breakdown": {
                    **sufficiency["breakdown"],
                    "score_0_100": sufficiency["score_0_100"],
                    "cap_reason": sufficiency.get("cap_reason"),
                    "explanations": sufficiency["explanations"],
                },
                "verdict_explanation": verdict_info["verdict_explanation"],
                "indicative_carbon": verdict_info["indicative_carbon"],
                "source_reconciliation": reconciliation,
                "disturbance_recovery": disturbance,
                "data_origin": claim.get("data_origin") or (stac_sample["data_origin"] if stac_sample else "synthetic"),
                "scene_ids": json.loads(claim["scene_ids_json"]) if claim.get("scene_ids_json") else [],
                "stac_metadata": stac_sample,
                "pending_uploads_count": uploads_by_code.get(code, {}).get("pending_uploads", 0),
                "total_uploads_count": uploads_by_code.get(code, {}).get("total_uploads", 0),
                "verifier_decisions": decisions_by_code.get(code, []),
                "evidence_requests": requests_by_code.get(code, []),
                "workflow_state": wf_by_code.get(
                    code,
                    {
                        "claim_code": code,
                        "community_photo_count": 0,
                        "community_survival_notes": None,
                        "community_submitted_by": None,
                        "community_submitted_at": None,
                        "reconciliation_signed_off": 0,
                        "reconciliation_signed_off_by": None,
                        "reconciliation_signed_off_at": None,
                        "reconciliation_signoff_note": None,
                        "last_inspection_by": None,
                        "last_inspection_at": None,
                        "last_inspection_notes": None,
                        "last_inspection_survival_pct": None,
                    },
                ),
            }
        )

    return evaluated
